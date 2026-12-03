#!/usr/bin/env bash
# Turns on https for Weemuu: a reverse proxy on 443 to crew-server on 127.0.0.1, with a
# certificate that renews by itself. Run once as root (later as `sudo weemuu enable-https`):
#
#   sudo scripts/enable-https.sh team.example.com [alias.example.com ...]
#
# The first domain is the address; any others redirect to it, so sign-in has one origin.
# - nginx if it is installed, else Caddy, else it says how to install Caddy and stops.
# - It writes only its own site file, marked on its first line, and refuses to replace a
#   file without that mark. Other sites are never touched.
# - nginx: an http-only site first (the ACME webroot and a redirect), `nginx -t`, reload;
#   then certbot (webroot), a renew_hook that reloads nginx for this certificate only, and
#   the 443 site, `nginx -t` again, reload. A failed `nginx -t` puts the old file back.
# - Running it again is safe: same file, same certificate (certbot keeps it until it is
#   due), no duplicate hook.
# Weemuu itself needs no change: setup's Address step saves the https address.
# The 443 listen lines carry no http2: nginx 1.24 warns "protocol options redefined" when
# sites on one port disagree, and certbot's own sites leave it out.
#
# Options:
#   --port N       crew-server's port (default: CREW_PORT in the app's .env, else 3290)
#   --app-dir DIR  Weemuu's app folder, for its .env (default: this script's repo)
#   --email ADDR   for Let's Encrypt's expiry mails (default: none)
#   --dry-run      print what it would do, change nothing
#   --root DIR     tests only: treat DIR as /, and allow running without root
set -euo pipefail

MARK="# Managed by Weemuu (enable-https). Run it again to change this file; edits are lost."
DOMAINS=()
PORT=""
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EMAIL=""
DRY_RUN=0
ROOT=""

die() { echo "enable-https: $*" >&2; exit "${2:-1}"; }
say() { echo "enable-https: $*"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="${2:-}"; shift 2 ;;
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --email) EMAIL="${2:-}"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --root) ROOT="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) die "unknown option $1" 2 ;;
    *) DOMAINS+=("$1"); shift ;;
  esac
done

[ ${#DOMAINS[@]} -gt 0 ] || die "give the domain, for example: sudo weemuu enable-https team.example.com" 2
for d in "${DOMAINS[@]}"; do
  # Lower case letters, digits, hyphens and dots, with a dot: nothing that could break out
  # of a config line.
  echo "$d" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$' \
    || die "\"$d\" isn't a domain like team.example.com (lower case, no http://, no port)" 2
done
CANON="${DOMAINS[0]}"
ALIASES=("${DOMAINS[@]:1}")

if [ -n "$ROOT" ]; then
  if [ ! -d "$ROOT" ] || [ "$ROOT" = "/" ]; then die "--root must be an existing folder other than /" 2; fi
  ROOT="$(cd "$ROOT" && pwd)"
elif [ "$DRY_RUN" -eq 0 ] && [ "$(id -u)" -ne 0 ]; then
  die "run it as root: sudo $0 ${DOMAINS[*]}" 2
fi

if [ -z "$PORT" ] && [ -f "$APP_DIR/.env" ]; then
  PORT="$(grep -E '^CREW_PORT=' "$APP_DIR/.env" | tail -n 1 | cut -d= -f2- | tr -d '"'"'"' ' || true)"
fi
PORT="${PORT:-3290}"
if ! { echo "$PORT" | grep -Eq '^[0-9]{1,5}$' && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ]; }; then
  die "the port must be a number, got \"$PORT\"" 2
fi

# Runs a command, or only prints it in a dry run.
run() {
  if [ "$DRY_RUN" -eq 1 ]; then echo "  would run: $*"; return 0; fi
  "$@"
}

# Writes stdin to a file of ours: refuses one that someone else wrote.
write_ours() {
  local file="$1" text
  text="$(cat)"
  if [ -f "$file" ] && [ "$(head -n 1 "$file")" != "$MARK" ]; then
    die "$file exists and isn't Weemuu's. Move it away, or pick another domain. Nothing was changed." 3
  fi
  if [ "$DRY_RUN" -eq 1 ]; then echo "  would write $file"; return 0; fi
  mkdir -p "$(dirname "$file")"
  printf '%s\n%s\n' "$MARK" "$text" > "$file.weemuu-new"
  mv "$file.weemuu-new" "$file"
}

have() { command -v "$1" >/dev/null 2>&1; }

# ---------------------------------------------------------------- nginx
nginx_site() {
  local with_tls="$1" names="$CANON" a tls_lines=""
  for a in ${ALIASES[@]+"${ALIASES[@]}"}; do names="$names $a"; done
  cat <<EOF
# Weemuu: https://$CANON to crew-server on 127.0.0.1:$PORT. Nothing else is exposed.
server {
    listen 80;
    listen [::]:80;
    server_name $names;
    location /.well-known/acme-challenge/ { root $WEBROOT_REAL; }
    location / { return 301 https://$CANON\$request_uri; }
}
EOF
  [ "$with_tls" = 1 ] || return 0
  tls_lines="    ssl_certificate     $LE_REAL/live/$CANON/fullchain.pem;
    ssl_certificate_key $LE_REAL/live/$CANON/privkey.pem;"
  if [ -f "$LE/options-ssl-nginx.conf" ]; then
    tls_lines="$tls_lines
    include $LE_REAL/options-ssl-nginx.conf;"
  else
    tls_lines="$tls_lines
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:WeemuuSSL:10m;
    ssl_session_timeout 1d;"
  fi
  if [ -f "$LE/ssl-dhparams.pem" ]; then
    tls_lines="$tls_lines
    ssl_dhparam $LE_REAL/ssl-dhparams.pem;"
  fi
  if [ ${#ALIASES[@]} -gt 0 ]; then
    cat <<EOF
# The other names redirect to the one address, so sign-in has one origin.
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name ${ALIASES[*]};
$tls_lines
    return 301 https://$CANON\$request_uri;
}
EOF
  fi
  cat <<EOF
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $CANON;
$tls_lines
    # crew-server sends its own CSP, nosniff, frame and referrer headers. HSTS for
    # this name only: other names under this domain may not be Weemuu's.
    add_header Strict-Transport-Security "max-age=63072000" always;
    # Weemuu takes small JSON bodies only (a chat message is at most 32 KB).
    client_max_body_size 64k;
    # A chat reply may take up to 120 s.
    proxy_read_timeout 150s;
    proxy_send_timeout 60s;
    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_buffering off;
        proxy_set_header Host              \$host;
        proxy_set_header X-Real-IP         \$remote_addr;
        proxy_set_header X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
    # A chat's attachments (docs/plans/attachments.md): one file a request, up to 25 MB, only here.
    location ~ ^/api/chats/[0-9a-f-]+/files\$ {
        client_max_body_size 26m;
        proxy_request_buffering off;
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host              \$host;
        proxy_set_header X-Real-IP         \$remote_addr;
        proxy_set_header X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
}

# Writes the site, checks nginx's config and reloads; puts the old file back if the check fails.
nginx_apply() {
  local with_tls="$1" backup=""
  if [ -f "$SITE" ] && [ "$DRY_RUN" -eq 0 ]; then backup="$SITE.weemuu-old"; cp "$SITE" "$backup"; fi
  nginx_site "$with_tls" | write_ours "$SITE"
  if [ "$DRY_RUN" -eq 0 ] && [ ! -L "$ENABLED" ]; then
    [ -e "$ENABLED" ] && die "$ENABLED exists and isn't a link to $SITE_REAL. Nothing else was changed." 3
    ln -s "$SITE_REAL" "$ENABLED"
  elif [ "$DRY_RUN" -eq 1 ]; then echo "  would link $ENABLED -> $SITE_REAL"; fi
  if ! run nginx -t; then
    if [ -n "$backup" ]; then mv "$backup" "$SITE"; else rm -f "$SITE" "$ENABLED"; fi
    die "nginx -t failed with Weemuu's site; it is back as it was. Nothing was reloaded." 4
  fi
  [ -z "$backup" ] || rm -f "$backup"
  run systemctl reload nginx
}

# Adds `renew_hook = systemctl reload nginx` to this certificate's renewal file, once.
renew_hook() {
  local conf="$LE/renewal/$CANON.conf"
  [ -f "$conf" ] || { [ "$DRY_RUN" -eq 1 ] && { echo "  would add a renew_hook to $conf"; return 0; }; die "certbot left no $conf" 4; }
  if grep -Eq '^renew_hook *=' "$conf"; then return 0; fi
  if [ "$DRY_RUN" -eq 1 ]; then echo "  would add a renew_hook to $conf"; return 0; fi
  if grep -q '^\[renewalparams\]' "$conf"; then
    awk '{ print } /^\[renewalparams\]$/ && !done { print "renew_hook = systemctl reload nginx"; done = 1 }' "$conf" > "$conf.weemuu-new"
  else
    { cat "$conf"; printf '\n[renewalparams]\nrenew_hook = systemctl reload nginx\n'; } > "$conf.weemuu-new"
  fi
  mv "$conf.weemuu-new" "$conf"
}

enable_nginx() {
  SITE_REAL="/etc/nginx/sites-available/weemuu-$CANON"
  SITE="$ROOT$SITE_REAL"
  ENABLED="$ROOT/etc/nginx/sites-enabled/weemuu-$CANON"
  WEBROOT_REAL="/var/www/letsencrypt"
  LE_REAL="/etc/letsencrypt"
  LE="$ROOT$LE_REAL"
  have certbot || die "certbot isn't installed. Install it (Debian/Ubuntu: apt install -y certbot), then run this again." 5
  [ "$DRY_RUN" -eq 1 ] || mkdir -p "$ROOT$WEBROOT_REAL"

  if [ -f "$LE/live/$CANON/fullchain.pem" ]; then
    say "a certificate for $CANON is there already"
  else
    say "1/3 http site for the certificate check"
    nginx_apply 0
  fi
  say "2/3 certificate for ${DOMAINS[*]}"
  local args=(certonly --webroot -w "$ROOT$WEBROOT_REAL" --cert-name "$CANON" --non-interactive --agree-tos --keep-until-expiring)
  for d in "${DOMAINS[@]}"; do args+=(-d "$d"); done
  if [ -n "$EMAIL" ]; then args+=(-m "$EMAIL"); else args+=(--register-unsafely-without-email); fi
  if [ -n "$ROOT" ]; then args+=(--config-dir "$LE" --work-dir "$ROOT/var/lib/letsencrypt" --logs-dir "$ROOT/var/log/letsencrypt"); fi
  run certbot "${args[@]}"
  renew_hook
  say "3/3 https site"
  nginx_apply 1
}

# ---------------------------------------------------------------- Caddy
enable_caddy() {
  local file_real="/etc/caddy/weemuu-$CANON.caddy" caddyfile="$ROOT/etc/caddy/Caddyfile" import_line
  import_line="import /etc/caddy/weemuu-*.caddy # Weemuu (enable-https)"
  [ -n "$ROOT" ] && import_line="import $ROOT/etc/caddy/weemuu-*.caddy # Weemuu (enable-https)"
  {
    echo "# Weemuu: https://$CANON to crew-server on 127.0.0.1:$PORT. Caddy gets and renews the certificate."
    if [ ${#ALIASES[@]} -gt 0 ]; then
      local joined
      joined="$(printf '%s, ' "${ALIASES[@]}")"
      echo "${joined%, } {"
      echo "    redir https://$CANON{uri} permanent"
      echo "}"
    fi
    cat <<EOF
$CANON {
    header Strict-Transport-Security "max-age=63072000"
    request_body {
        max_size 64KB
    }
    reverse_proxy 127.0.0.1:$PORT
}
EOF
  } | write_ours "$ROOT$file_real"
  # The Caddyfile gets one marked import line, once; nothing else in it changes.
  if ! grep -qF "$import_line" "$caddyfile" 2>/dev/null; then
    if [ "$DRY_RUN" -eq 1 ]; then echo "  would add to $caddyfile: $import_line"
    else printf '\n%s\n' "$import_line" >> "$caddyfile"; fi
  fi
  run caddy validate --config "$caddyfile" --adapter caddyfile
  run systemctl reload caddy
}

# ---------------------------------------------------------------- main
[ "$DRY_RUN" -eq 1 ] && say "dry run: nothing is changed"
if have nginx && [ -d "$ROOT/etc/nginx/sites-available" ]; then
  say "using nginx"
  enable_nginx
elif have caddy && [ -f "$ROOT/etc/caddy/Caddyfile" ]; then
  say "using Caddy"
  enable_caddy
else
  cat >&2 <<EOF
enable-https: neither nginx (with /etc/nginx/sites-available) nor Caddy is installed.
Caddy is the simplest: it gets and renews the certificate by itself. On Debian or Ubuntu:
  https://caddyserver.com/docs/install#debian-ubuntu-raspbian
Then run this again: sudo weemuu enable-https ${DOMAINS[*]}
EOF
  exit 6
fi
say "done. https://$CANON now reaches Weemuu. In setup, press Check again."
