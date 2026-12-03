#!/usr/bin/env bash
# Installs Weemuu on a Linux server or a Mac as an ordinary user, starts it, and ends with
# one link: open it to set Weemuu up in the browser. Never uses sudo: anything that needs root
# is printed under "Ask an admin to run" (and the install stops when it can't go on without
# it). Safe to run again; a second run updates to the given ref. Plan doc: "Weemuu first run".
#
#   curl -fsSL https://weemuu.com/install | sh         the one-line install: install-bootstrap.sh
#                                                       downloads a release and runs this with --from-tarball
#   bash scripts/install.sh --ref main                 from a clone
#   bash scripts/install.sh --uninstall [--drop-databases]
#   bash install.sh --repo ~/crew.bundle --ref main     while the repo is private: a git bundle
#                                                       made with `git bundle create crew.bundle HEAD main`
#   bash scripts/install.sh --domain team.example.com  the link is https://team.example.com/…
#
# Everything listens on 127.0.0.1 only. Without --domain, reach a server through a tunnel:
# ssh -N -L 3290:127.0.0.1:3290 <server>. Linux runs systemd user services, a Mac launchd agents.
set -euo pipefail

NODE_VERSION="24.22.0" # the same as .nvmrc (tests/install.test.ts checks)
REPO="https://github.com/example-org/weemuu.git"
REF="main"
APP_DIR="$HOME/crew/app"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/crew"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
LAUNCH_DIR="$HOME/Library/LaunchAgents"
CREW_PORT=3290
CREW_PORT_SET=0
DOMAIN=""
FROM_TARBALL=""
CREW_MEMORY="1G"
DB_HOST=""
DB_NAME=""
UNINSTALL=0
DROP_DATABASES=0
NO_START=0
OWN_NODE=0
UNITS="crew-server.service"
# An earlier install also ran Paperclip. Weemuu no longer uses it: an update stops it and
# removes its service, and keeps its database (the one-time import reads it).
OLD_UNIT="crew-paperclip.service"
OLD_LABEL="com.weemuu.crew-paperclip"

usage() {
  cat <<'EOF'
Usage: install.sh [options]
  --ref REF               tag, branch or commit to install (default main)
  --repo URL              where to clone from (default the Weemuu repo on GitHub)
  --from-tarball FILE     install or update from a release file (pnpm release), not git
  --dir DIR               the app folder (default ~/crew/app)
  --crew-port N           crew-server and the web app (default 3290)
  --domain DOMAIN         the address people will use, for example team.example.com; the
                          link is https://DOMAIN/… once an admin has turned https on
  --crew-memory SIZE      crew-server's memory cap, chats included (default 1G)
  --db-host HOST          Postgres socket folder or host (default /var/run/postgresql on Linux)
  --db-name NAME          Weemuu's database (default crew)
  --no-start              install and build, but don't write or start the services
  --own-node              use Node in Weemuu's data folder even if this machine's Node matches
  --uninstall             stop and remove the services and the app folder
  --drop-databases        with --uninstall: also drop Weemuu's database (an earlier
                          install's Paperclip database is kept)
EOF
}

say() { printf '\n==> %s\n' "$*"; }
die() {
  printf '\nStopped: %s\n' "$*" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --ref) REF="${2:?--ref needs a value}"; shift 2 ;;
    --repo) REPO="${2:?--repo needs a value}"; shift 2 ;;
    --from-tarball) FROM_TARBALL="${2:?--from-tarball needs a file}"; shift 2 ;;
    --dir) APP_DIR="${2:?--dir needs a value}"; shift 2 ;;
    --crew-port) CREW_PORT="${2:?}"; CREW_PORT_SET=1; shift 2 ;;
    --domain) DOMAIN="${2:?--domain needs a value}"; shift 2 ;;
    --crew-memory) CREW_MEMORY="${2:?}"; shift 2 ;;
    --db-host) DB_HOST="${2:?}"; shift 2 ;;
    --db-name) DB_NAME="${2:?}"; shift 2 ;;
    --no-start) NO_START=1; shift ;;
    --own-node) OWN_NODE=1; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    --drop-databases) DROP_DATABASES=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option $1" ;;
  esac
done

[ "$(id -u)" -ne 0 ] || die "run this as the user Weemuu runs as, not as root."
case "$APP_DIR" in /*) ;; *) die "--dir must be a full path" ;; esac
case "$CREW_PORT" in '' | *[!0-9]*) die "ports are numbers, not '$CREW_PORT'" ;; esac
if [ -n "$DOMAIN" ]; then
  DOMAIN="$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]')"
  printf '%s' "$DOMAIN" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$' || die "--domain takes a name such as team.example.com, not '$DOMAIN'"
fi

OS="$(uname -s)"
case "$OS" in
  Linux) PLATFORM=linux ;;
  Darwin) PLATFORM=darwin ;;
  *) die "this install is for Linux (Ubuntu), not $OS" ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) ARCH=x64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  *) die "Node 24 builds exist for x64 and arm64, not $(uname -m)" ;;
esac
# How the services run: systemd user units on Linux, launchd agents on a Mac, or not at all.
SERVICES=none
if [ "$NO_START" -eq 0 ]; then
  if [ "$PLATFORM" = linux ]; then SERVICES=systemd; else SERVICES=launchd; fi
fi
SYSTEMD=0
[ "$SERVICES" != systemd ] || SYSTEMD=1
LAUNCHD_LABELS="com.weemuu.crew-server"
GUI="gui/$(id -u)"

# Is this folder Weemuu's app folder? Only such a folder is updated or removed. Both install
# modes write the marker; a clone from before the marker counts too.
MARKER=".weemuu-app"
is_crew_clone() {
  [ -d "$1/.git" ] && [ -f "$1/package.json" ] && grep -q '"name": "workforce"' "$1/package.json"
}
is_weemuu_app() { [ -f "$1/$MARKER" ] || is_crew_clone "$1"; }
mark_app() {
  printf 'Weemuu'"'"'s app folder, written by scripts/install.sh (%s). install.sh --uninstall removes it.\n' "$1" >"$APP_DIR/$MARKER"
}

unit_active() { [ "$SYSTEMD" -eq 1 ] && systemctl --user is-active --quiet "$1"; }
agent_loaded() { [ "$SERVICES" = launchd ] && launchctl print "$GUI/$1" >/dev/null 2>&1; }
# Is port $1 held by Weemuu's own service (fine: this run updates it)? Only the port the last
# install wrote (OLD_CREW_PORT, read below) counts, with its service running.
OLD_CREW_PORT=""
own_service_on() {
  [ "${1:-$CREW_PORT}" = "$OLD_CREW_PORT" ] && { unit_active crew-server.service || agent_loaded com.weemuu.crew-server; }
}

# Updates and --uninstall replace or remove the app folder, so it must never hold the data
# folder (Node, the key to the connections' secrets).
case "${DATA_DIR%/}/" in "${APP_DIR%/}/"*) die "--dir can't be $DATA_DIR or a folder around it: that is Weemuu's data folder" ;; esac

# ---- uninstall ----------------------------------------------------------------------------

if [ "$UNINSTALL" -eq 1 ]; then
  if [ "$PLATFORM" = linux ]; then
    say "Stopping and removing the services"
    for u in $UNITS $OLD_UNIT; do
      systemctl --user disable --now "$u" 2>/dev/null || true
      rm -f "$UNIT_DIR/$u"
    done
    systemctl --user daemon-reload 2>/dev/null || true
  else
    say "Stopping and removing the launchd agents"
    for l in $LAUNCHD_LABELS $OLD_LABEL; do
      launchctl bootout "$GUI/$l" 2>/dev/null || true
      rm -f "$LAUNCH_DIR/$l.plist"
    done
  fi
  if [ -e "$APP_DIR" ]; then
    is_weemuu_app "$APP_DIR" || die "$APP_DIR isn't Weemuu's app folder, so it is left alone."
    if [ "$DROP_DATABASES" -eq 1 ]; then
      say "Dropping Weemuu's database"
      PATH="$DATA_DIR/bin:$DATA_DIR/node/bin:$PATH"
      (cd "$APP_DIR" && node scripts/install-helper.ts drop-databases)
      # The key to the connections' secrets: with their databases gone it opens nothing.
      rm -f "$DATA_DIR/secrets.key"
    else
      echo "Weemuu's database is kept (add --drop-databases to drop it), and so is the key to its saved connections."
    fi
    say "Removing $APP_DIR"
    rm -rf "$APP_DIR"
  fi
  echo "Kept $DATA_DIR (Node, the read-only repos). Remove it yourself for a clean slate."
  exit 0
fi

# ---- the address, asked once on a fresh install ------------------------------------------------

# Only on a terminal (the question goes to /dev/tty, even under curl | sh); without one, the
# defaults stand: a tunnel on a server, this machine on a Mac.
if [ -z "$DOMAIN" ] && [ ! -e "$APP_DIR" ] && { : </dev/tty; } 2>/dev/null; then
  for _ in 1 2 3; do
    printf '\nWhat address will people use for this Weemuu? (e.g. team.example.com, blank = only this machine) ' >/dev/tty
    answer=""
    read -r answer </dev/tty || answer=""
    answer="$(printf '%s' "$answer" | tr '[:upper:]' '[:lower:]' | sed -e 's#^https\{0,1\}://##' -e 's#/.*$##')"
    [ -n "$answer" ] || break
    if printf '%s' "$answer" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'; then
      DOMAIN="$answer"
      break
    fi
    printf 'That isn'"'"'t a domain name such as team.example.com.\n' >/dev/tty
  done
fi

# ---- 1. tools the install itself needs --------------------------------------------------

say "Checking this machine"
missing=""
tools="curl tar"
[ -n "$FROM_TARBALL" ] || tools="git $tools"
for t in $tools; do command -v "$t" >/dev/null 2>&1 || missing="$missing $t"; done
if command -v sha256sum >/dev/null 2>&1; then SHA="sha256sum"; elif command -v shasum >/dev/null 2>&1; then SHA="shasum -a 256"; else missing="$missing sha256sum"; fi
if [ -n "$missing" ]; then
  printf '\nAsk an admin to run:\n  sudo apt install%s\n' "$missing"
  exit 2
fi

# ---- 2. the app folder: from a release file, or from git at REF -------------------------

FRESH=0
if [ -n "$FROM_TARBALL" ]; then
  [ -f "$FROM_TARBALL" ] || die "there's no release file at $FROM_TARBALL"
  mkdir -p "$(dirname "$APP_DIR")"
  # Unpacked beside the app folder, so the swap below is two renames on one disk.
  stage="$(mktemp -d "$(dirname "$APP_DIR")/.weemuu-new.XXXXXX")"
  tar -xzf "$FROM_TARBALL" -C "$stage"
  NEW="$(find "$stage" -mindepth 1 -maxdepth 1 -type d -name 'weemuu-*' | head -n 1)"
  if [ -z "$NEW" ] || [ ! -f "$NEW/scripts/install.sh" ]; then
    rm -rf "$stage"
    die "$FROM_TARBALL isn't a Weemuu release"
  fi
  RELEASE="$(cat "$NEW/VERSION" 2>/dev/null || echo "?")"
  if [ -e "$APP_DIR" ]; then
    is_weemuu_app "$APP_DIR" || { rm -rf "$stage"; die "$APP_DIR exists and isn't Weemuu's app folder. Move it, or pick another folder with --dir."; }
    say "Updating $APP_DIR to Weemuu $RELEASE"
    # The new code, with what this install made: settings and secrets, and the packages pnpm
    # reuses. An earlier install's vendor/paperclip goes with the old folder.
    for keep in .env node_modules; do
      if [ -e "$APP_DIR/$keep" ]; then mv "$APP_DIR/$keep" "$NEW/$keep"; fi
    done
    mv "$APP_DIR" "$stage/old"
    mv "$NEW" "$APP_DIR"
  else
    say "Installing Weemuu $RELEASE into $APP_DIR"
    mv "$NEW" "$APP_DIR"
    FRESH=1
  fi
  rm -rf "$stage"
  mark_app "release $RELEASE"
  echo "At Weemuu $RELEASE ($(cut -c1-7 "$APP_DIR/COMMIT" 2>/dev/null || echo "?"))"
else
  if [ -e "$APP_DIR" ]; then
    is_weemuu_app "$APP_DIR" || die "$APP_DIR exists and isn't Weemuu's app folder. Move it, or pick another folder with --dir."
    [ -d "$APP_DIR/.git" ] || die "$APP_DIR was installed from a release, not git. Update it with the one-line install (curl -fsSL https://weemuu.com/install | sh)."
    [ -z "$(git -C "$APP_DIR" status --porcelain --untracked-files=no)" ] || die "$APP_DIR has local changes. Weemuu won't overwrite them."
    say "Updating $APP_DIR to $REF"
    git -C "$APP_DIR" fetch --quiet --tags --force origin
  else
    say "Cloning Weemuu into $APP_DIR"
    mkdir -p "$(dirname "$APP_DIR")"
    # No checkout here: the ref is checked out below (a bundle's HEAD may name no branch).
    git clone --quiet --no-checkout "$REPO" "$APP_DIR"
    FRESH=1
  fi
  if git -C "$APP_DIR" rev-parse --verify --quiet "refs/remotes/origin/$REF" >/dev/null; then
    TARGET="origin/$REF"
  else
    TARGET="$REF"
  fi
  if ! git -C "$APP_DIR" -c advice.detachedHead=false checkout --quiet --detach "$TARGET"; then
    # A fresh clone with nothing checked out isn't recognisable as Weemuu next time: take it away.
    [ "$FRESH" -eq 0 ] || rm -rf "$APP_DIR"
    die "there's no $REF in $REPO"
  fi
  mark_app "git $REF"
  echo "At $(git -C "$APP_DIR" log -1 --format='%h %s')"
fi
[ "$(cat "$APP_DIR/.nvmrc")" = "$NODE_VERSION" ] || die "$REF needs Node $(cat "$APP_DIR/.nvmrc"); this install.sh brings $NODE_VERSION. Use the install.sh from $REF."

# ---- an earlier install's Paperclip: stopped and removed, its database kept ---------------

# The new code has no Paperclip to run, so its old service would only fail and restart. Its
# database and data stay: the one-time import reads them, and the owner drops them later.
if [ -f "$UNIT_DIR/$OLD_UNIT" ] || [ -f "$LAUNCH_DIR/$OLD_LABEL.plist" ]; then
  say "Stopping Paperclip: Weemuu no longer uses it"
  if [ "$PLATFORM" = linux ]; then
    systemctl --user disable --now "$OLD_UNIT" 2>/dev/null || true
    rm -f "${UNIT_DIR:?}/${OLD_UNIT:?}"
    systemctl --user daemon-reload 2>/dev/null || true
  else
    launchctl bootout "$GUI/$OLD_LABEL" 2>/dev/null || true
    rm -f "${LAUNCH_DIR:?}/${OLD_LABEL:?}.plist"
  fi
  old_db="$(sed -n 's#^PAPERCLIP_DATABASE_URL=[^?]*/\([a-z0-9_]*\).*$#\1#p' "$APP_DIR/.env" 2>/dev/null | head -n 1)"
  echo "Removed its service. Its database ${old_db:-NAME_paperclip} and its data are kept, for the one-time import; drop it yourself later."
fi

# ---- 3. Node 24 and pnpm, under the home folder -----------------------------------------

node_sha() {
  case "$1" in
    linux-x64) echo 28ea0a438de9a13bd7891fd758eee6c7819ee8af5442dfd8d45bd65e56d4228c ;;
    linux-arm64) echo b7e7991d5407815adfa74a2a9cd4db683552c8ce32ff4a295c22e972849c3f5d ;;
    darwin-arm64) echo 6a9724d9b50a5f22b4816cded441b5a8d9ddae546191a5e5b7efa5a5e2ee26d5 ;;
    darwin-x64) echo 495e3f273c645f3c4677d438304cdfc701729ea5dec5728f5c8e76a2dece4b91 ;;
    *) return 1 ;;
  esac
}

mkdir -p "$DATA_DIR"
if [ "$OWN_NODE" -eq 0 ] && [ "$(node -v 2>/dev/null || true)" = "v$NODE_VERSION" ]; then
  # Node's real folder, not a version manager's per-shell link (fnm's goes away with the shell).
  NODE_BIN="$(dirname "$(node -p process.execPath)")"
  echo "Using this machine's Node $NODE_VERSION ($NODE_BIN)"
elif [ "$("$DATA_DIR/node/bin/node" -v 2>/dev/null || true)" = "v$NODE_VERSION" ]; then
  NODE_BIN="$DATA_DIR/node/bin"
  echo "Node $NODE_VERSION already in $DATA_DIR/node"
else
  say "Installing Node $NODE_VERSION into $DATA_DIR/node"
  name="node-v$NODE_VERSION-$PLATFORM-$ARCH"
  want="$(node_sha "$PLATFORM-$ARCH")"
  tmp="$(mktemp -d "$DATA_DIR/.node-XXXXXX")"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/$name.tar.gz" -o "$tmp/$name.tar.gz"
  got="$($SHA "$tmp/$name.tar.gz" | cut -d' ' -f1)"
  [ "$got" = "$want" ] || die "the Node download's checksum is wrong ($got, expected $want)"
  tar -xzf "$tmp/$name.tar.gz" -C "$tmp"
  rm -rf "$DATA_DIR/node"
  mv "$tmp/$name" "$DATA_DIR/node"
  NODE_BIN="$DATA_DIR/node/bin"
fi
# pnpm through corepack, at package.json's version, with its shim in Crew's own bin folder.
mkdir -p "$DATA_DIR/bin"
# corepack runs through `env node`; ~/.local/bin is where Claude's installer puts claude.
export PATH="$DATA_DIR/bin:$NODE_BIN:$HOME/.local/bin:$PATH"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COREPACK="$NODE_BIN/corepack"
[ -x "$COREPACK" ] || COREPACK="$(command -v corepack)" || die "this Node has no corepack. Use --own-node."
"$COREPACK" enable --install-directory "$DATA_DIR/bin" pnpm
echo "pnpm $(cd "$APP_DIR" && pnpm --version)"

# ---- 4. packages, .env and the checks that need them ------------------------------------

cd "$APP_DIR"
say "Installing packages"
pnpm install --frozen-lockfile

# ---- busy ports: offer the next free one ---------------------------------------------------

# An update keeps the port the last install chose, unless it's given again.
OLD_CREW_PORT="$(node scripts/install-helper.ts env-port --key CREW_PORT)"
[ "$CREW_PORT_SET" -eq 1 ] || CREW_PORT="$OLD_CREW_PORT"
CREW_PORT="${CREW_PORT:-3290}"

# Prints the port to use: this one, or the next free one if the owner says yes. Asks on the
# terminal even under curl | bash; with no terminal it stops and names the flag to use.
pick_port() {
  local port="$1" flag="$2" next answer
  if own_service_on "$port" || [ "$(node scripts/install-helper.ts free-port --from "$port")" = "$port" ]; then
    echo "$port"
    return 0
  fi
  next="$(node scripts/install-helper.ts free-port --from "$((port + 1))")" || die "port $port is in use, and so are the next 50. Pick one with $flag."
  if { : </dev/tty; } 2>/dev/null; then
    printf 'Port %s is already in use. Use port %s instead? [Y/n] ' "$port" "$next" >/dev/tty
    read -r answer </dev/tty || answer=n
    case "$answer" in "" | y | Y | yes | Yes) echo "$next" ;; *) die "port $port is in use. Pick another with $flag." ;; esac
  else
    die "port $port is in use. Run again with $flag $next (it's free)."
  fi
}
CREW_PORT="$(pick_port "$CREW_PORT" --crew-port)"

say "Writing .env"
env_args=(--crew-port "$CREW_PORT" --data-dir "$DATA_DIR")
[ -z "$DB_HOST" ] || env_args+=(--db-host "$DB_HOST")
[ -z "$DB_NAME" ] || env_args+=(--db-name "$DB_NAME")
node scripts/install-helper.ts env "${env_args[@]}"

say "Checking what Weemuu needs"
# A port Weemuu's own service already holds is fine: this run updates it.
ports=""
own_service_on || ports="$CREW_PORT"
set +e
node scripts/prereqs.ts --server --ports "$ports"
rc=$?
set -e
[ "$rc" -ne 2 ] || { echo; echo "Run this install again once that's done."; exit 2; }
[ "$rc" -eq 0 ] || die "see above."

# ---- 5. the database and the build -------------------------------------------------------

say "The database"
pnpm bootstrap --server
say "Building"
pnpm build

# ---- 6. the setup link, before the services start ----------------------------------------

# setup-link also saves https://DOMAIN as the address (while nobody has claimed this Weemuu),
# and crew-server reads that when it starts: so the link comes first, then the services.
if [ -n "$DOMAIN" ]; then BASE="https://$DOMAIN"; else BASE="http://127.0.0.1:$CREW_PORT"; fi
set +e
LINK="$(node scripts/setup-link.ts --base-url "$BASE" 2>/dev/null)"
link_rc=$?
set -e

# ---- 7. the services ----------------------------------------------------------------------

say "The weemuu command"
node scripts/install-helper.ts cli --out "$DATA_DIR/bin/weemuu" --node-bin "$NODE_BIN"

if [ "$SERVICES" = none ]; then
  say "Built. Not starting services (--no-start)."
  echo "To run by hand: pnpm start"
  exit 0
fi

if [ "$SERVICES" = systemd ]; then
  say "Writing the services to $UNIT_DIR"
  node scripts/install-helper.ts units --out "$UNIT_DIR" --node-bin "$NODE_BIN" \
    --crew-port "$CREW_PORT" --crew-memory "$CREW_MEMORY"
  systemctl --user daemon-reload
  systemctl --user enable crew-server.service
  systemctl --user restart crew-server.service
else
  say "Writing the launchd agents to $LAUNCH_DIR"
  node scripts/install-helper.ts launchd --out "$LAUNCH_DIR" --node-bin "$NODE_BIN" --data-dir "$DATA_DIR" \
    --crew-port "$CREW_PORT"
  for l in $LAUNCHD_LABELS; do
    launchctl bootout "$GUI/$l" 2>/dev/null || true
    # bootout returns before the old agent is gone; bootstrap fails (error 5) until it is.
    for _ in $(seq 1 20); do agent_loaded "$l" || break; sleep 0.5; done
    ok=0
    for _ in 1 2 3; do
      if launchctl bootstrap "$GUI" "$LAUNCH_DIR/$l.plist" 2>/dev/null; then ok=1; break; fi
      sleep 1
    done
    [ "$ok" -eq 1 ] || die "launchd wouldn't start $l. Try: launchctl bootstrap $GUI $LAUNCH_DIR/$l.plist"
  done
fi

service_log() {
  if [ "$SERVICES" = systemd ]; then journalctl --user -u "$1" -n 40 --no-pager || true; else tail -n 40 "$DATA_DIR/logs/$1.log" 2>/dev/null || true; fi
}
wait_for() {
  local what="$1" url="$2" unit="$3"
  for _ in $(seq 1 90); do
    if curl -fsS "$url" >/dev/null 2>&1; then echo "$what is up ($url)"; return 0; fi
    sleep 1
  done
  service_log "$unit"
  die "$what didn't answer on $url within 90 seconds. Its log is above."
}
say "Waiting for Weemuu"
if [ "$SERVICES" = systemd ]; then
  wait_for Weemuu "http://127.0.0.1:$CREW_PORT/api/health" crew-server.service
else
  wait_for Weemuu "http://127.0.0.1:$CREW_PORT/api/health" crew-server
fi

# ---- 8. Crew as a project in Crew, once there's a company -------------------------------

if grep -q '^CREW_COMPANY_ID=..*' .env; then
  say "The Weemuu project"
  pnpm crew-project || echo "Couldn't set up the Weemuu project; run pnpm crew-project in $APP_DIR to try again."
fi

# ---- 9. the link -----------------------------------------------------------------------------

WEEMUU="$DATA_DIR/bin/weemuu"

# This server's id in /api/health (a fresh one each start), from $1.
health_instance() { curl -fsS -m 10 --proto '=http,https' "$1" 2>/dev/null | sed -n 's/.*"instance":"\([0-9a-f]*\)".*/\1/p'; }
# https already in front of this Weemuu (an update): https://DOMAIN answers as this very server.
https_works() {
  local mine
  mine="$(health_instance "http://127.0.0.1:$CREW_PORT/api/health")"
  [ -n "$mine" ] && [ "$(health_instance "https://$DOMAIN/api/health")" = "$mine" ]
}

echo
echo "Weemuu is running."
if [ -n "$DOMAIN" ] && https_works; then
  echo "https://$DOMAIN already reaches it."
elif [ -n "$DOMAIN" ]; then
  HTTPS_SHA="$($SHA "$APP_DIR/scripts/enable-https.sh" | cut -d' ' -f1)"
  echo
  echo "Ask an admin to run once, as root (after $DOMAIN points to this server):"
  echo "  sudo $WEEMUU enable-https $DOMAIN"
  echo "  (it runs $APP_DIR/scripts/enable-https.sh, sha256 $HTTPS_SHA)"
elif [ "$PLATFORM" = linux ]; then
  echo
  echo "From your own computer, open a tunnel first:"
  echo "  ssh -N -L $CREW_PORT:127.0.0.1:$CREW_PORT <this server's ssh alias>"
fi
# The agent user, unsandboxed Weemuus' own OS user, with its own Claude Code (pinned): agent-user.sh
# makes both, as root, once. Not yet made here: say so. Its sign-in is then Setup's.
if [ "$PLATFORM" = linux ] && ! grep -q '^CREW_AGENT_USER=..*' .env; then
  echo
  echo "So Weemuus can run as their own user, with Claude Code installed for it, ask an admin to run once, as root:"
  echo "  sudo bash $APP_DIR/scripts/agent-user.sh --service-user $(id -un)"
fi
echo
if [ "$link_rc" -eq 0 ] && [ -n "$LINK" ]; then
  echo "Open this link to finish setting up:"
  echo "  $LINK"
  echo
  echo "The link works once, for 1 hour. Lost it? Run: $WEEMUU setup-link${DOMAIN:+ --base-url $BASE}"
  if [ "$PLATFORM" = darwin ] && [ -z "$DOMAIN" ] && [ -z "${WEEMUU_NO_OPEN:-}" ]; then open "$LINK" 2>/dev/null || true; fi
else
  echo "This Weemuu already has an owner. Open $BASE and sign in."
fi
