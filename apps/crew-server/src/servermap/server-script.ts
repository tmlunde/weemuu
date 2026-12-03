// What the owner runs on a server, once, as root, to connect it the easy and safe way (plan
// "Connect a server (easy and safe)"): a dedicated user, weemuu, whose key can only run the
// read-only checks. The key line forces /usr/local/lib/weemuu/check (below) whatever Weemuu
// sends, with `restrict` (no pty, no forwarding of any kind, no ~/.ssh/rc) and, when the owner
// gives one, from="<Weemuu's address>". The script, the key line and their folders are root's,
// so the weemuu user can't change them. No sudo, no password, and no docker group unless the
// owner uncomments that line (the docker group is as good as root).
import { isIP } from "node:net";
import { CHECK_MAX_BYTES, MARKER } from "./checks.ts";

export const CHECK_USER = "weemuu";
export const CHECK_SCRIPT_PATH = "/usr/local/lib/weemuu/check";

/** An address or network Weemuu connects from, for from="…": an IP, or an IP/prefix. */
export function parseFrom(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string") throw new Error("from");
  const t = raw.trim();
  const [ip, len, extra] = t.split("/");
  if (extra !== undefined || !ip || !isIP(ip)) throw new Error("from");
  if (len !== undefined && !(/^\d{1,3}$/.test(len) && Number(len) <= (isIP(ip) === 4 ? 32 : 128))) throw new Error("from");
  return t;
}

/**
 * The forced command: it runs only the lines of the checks list (checks.ts), each exactly, with
 * 20 s and 256 KB, and refuses everything else. Its first line of output is the marker that
 * tells Weemuu the key can run nothing else. POSIX sh, no bashisms: Debian's dash runs it.
 */
export const CHECK_SCRIPT = `#!/bin/sh
# Weemuu's read-only server checks. sshd runs this for Weemuu's key whatever it asks
# (command= in authorized_keys); it runs only these lines, and nothing else.
set -u
PATH=/usr/sbin:/usr/bin:/sbin:/bin
LC_ALL=C
export PATH LC_ALL
cmd=\${SSH_ORIGINAL_COMMAND-}
nl='
'
deny() { printf '%s\\n' 'weemuu-check: not on the list' >&2; exit 64; }
case $cmd in *"$nl"*|*"$(printf '\\r')"*) deny ;; esac
plain() { printf '%s' "$1" | grep -Eq "$2" && ! printf '%s' "$1" | grep -Eq '(^|/)[.][.]?(/|$)|//'; }
name_ok() { printf '%s' "$1" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$'; }
dir_ok() { plain "$1" '^/[A-Za-z0-9._/-]{1,200}$'; }
ref_ok() { plain "$1" '^refs/heads/[A-Za-z0-9._/-]{1,200}$'; }
unit_ok() { printf '%s' "$1" | grep -Eq '^[A-Za-z0-9][A-Za-z0-9@_.:-]{0,120}[.]service$'; }
# The marker, then the command under 20 s and ${CHECK_MAX_BYTES} bytes; its own exit code.
run() {
  printf '%s\\n' '${MARKER}'
  exec 4>&1
  rc=$( { { if command -v timeout >/dev/null 2>&1; then timeout 20 "$@"; else "$@"; fi; printf '%s' $? >&3; } | head -c ${CHECK_MAX_BYTES} >&4; } 3>&1 )
  exit "\${rc:-1}"
}
case $cmd in
  "systemctl list-units --type=service --all --no-pager --plain --no-legend")
    run systemctl list-units --type=service --all --no-pager --plain --no-legend ;;
  "docker ps --all --no-trunc --format '{{json .}}'")
    run docker ps --all --no-trunc --format '{{json .}}' ;;
  "cat /proc/meminfo") run cat /proc/meminfo ;;
  "df -P -B1") run df -P -B1 ;;
  "cat /proc/loadavg") run cat /proc/loadavg ;;
  "systemctl list-timers --all --no-pager --plain --no-legend")
    run systemctl list-timers --all --no-pager --plain --no-legend ;;
  "id -un") run id -un ;;
  "id -Gn") run id -Gn ;;
  "sudo -n true") run sudo -n true ;;
  "/usr/sbin/sshd -T") run /usr/sbin/sshd -T ;;
  "docker inspect --format '{{.Config.Image}} {{.Image}}' -- '"*"'")
    n=\${cmd#"docker inspect --format '{{.Config.Image}} {{.Image}}' -- '"}; n=\${n%"'"}
    name_ok "$n" || deny
    run docker inspect --format '{{.Config.Image}} {{.Image}}' -- "$n" ;;
  "cat -- '"*"/.git/HEAD'")
    d=\${cmd#"cat -- '"}; d=\${d%"/.git/HEAD'"}
    dir_ok "$d" || deny
    run cat -- "$d/.git/HEAD" ;;
  "cat -- '"*"/.git/refs/heads/"*"'")
    p=\${cmd#"cat -- '"}; p=\${p%"'"}; d=\${p%%/.git/*}; r=\${p#"$d/.git/"}
    dir_ok "$d" && ref_ok "$r" || deny
    run cat -- "$d/.git/$r" ;;
  # The survey (Map my servers): folders, remotes and web addresses. Reads only.
  "find /srv /opt /var/www /home -maxdepth 4 -name .git -type d -prune")
    run find /srv /opt /var/www /home -maxdepth 4 -name .git -type d -prune ;;
  "ls -1 -- /etc/nginx/sites-enabled") run ls -1 -- /etc/nginx/sites-enabled ;;
  "cat /etc/caddy/Caddyfile") run cat /etc/caddy/Caddyfile ;;
  "systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- '"*"'")
    u=\${cmd#"systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- '"}; u=\${u%"'"}
    unit_ok "$u" || deny
    run systemctl show --no-pager --property=Id,WorkingDirectory,ExecStart -- "$u" ;;
  "docker inspect --format '{{json .Config.Labels}}' -- '"*"'")
    n=\${cmd#"docker inspect --format '{{json .Config.Labels}}' -- '"}; n=\${n%"'"}
    name_ok "$n" || deny
    run docker inspect --format '{{json .Config.Labels}}' -- "$n" ;;
  "cat -- '"*"/.git/config'")
    d=\${cmd#"cat -- '"}; d=\${d%"/.git/config'"}
    dir_ok "$d" || deny
    run cat -- "$d/.git/config" ;;
  "cat -- '/etc/nginx/sites-enabled/"*"'")
    n=\${cmd#"cat -- '/etc/nginx/sites-enabled/"}; n=\${n%"'"}
    name_ok "$n" || deny
    run cat -- "/etc/nginx/sites-enabled/$n" ;;
  "cat -- '"*"/Caddyfile'")
    d=\${cmd#"cat -- '"}; d=\${d%"/Caddyfile'"}
    dir_ok "$d" || deny
    run cat -- "$d/Caddyfile" ;;
  *) deny ;;
esac
`;

/** The key line: the script forced, restrict (no pty, no forwarding, no rc), and from= when known. */
export function forcedKeyLine(publicLine: string, from: string | null): string {
  return `restrict,command="${CHECK_SCRIPT_PATH}"${from ? `,from="${from}"` : ""} ${publicLine.trim()}`;
}

/**
 * What the owner runs to take Weemuu off the server again. The setup way: the weemuu user, its
 * home with the key line, and the script. A user the owner named: only Weemuu's key line,
 * matched on the key itself, from that user's authorized_keys.
 */
export function cleanupScript(o: { mode: "setup" | "existing"; publicLine: string; user: string; label: string }): string {
  const label = o.label.replace(/[^A-Za-z0-9 ._()-]/g, "").slice(0, 60) || "this server";
  const blob = o.publicLine.trim().split(/\s+/)[1] ?? "";
  if (!/^[A-Za-z0-9+/]+=*$/.test(blob) || !/^[a-z_][a-z0-9_-]{0,31}$/.test(o.user)) throw new Error("key");
  if (o.mode === "setup") {
    return `# Weemuu: take its read-only user off ${label}. Run this as root on the server.
set -eu
userdel -r ${CHECK_USER} 2>/dev/null || rm -f /var/lib/${CHECK_USER}/.ssh/authorized_keys
rm -f ${CHECK_SCRIPT_PATH}
rmdir /usr/local/lib/weemuu 2>/dev/null || true
echo "Weemuu's user and key are gone from this server."
`;
  }
  return `# Weemuu: take its key off ${label}. Run this on the server as ${o.user} (or root).
set -eu
f=~${o.user}/.ssh/authorized_keys
grep -vF '${blob}' "$f" > "$f.weemuu-tmp" || true
cat "$f.weemuu-tmp" > "$f"
rm -f "$f.weemuu-tmp"
echo "Weemuu's key is gone from $f."
`;
}

/** The one block the owner runs as root on the server. */
export function setupScript(o: { publicLine: string; from: string | null; label: string }): string {
  const label = o.label.replace(/[^A-Za-z0-9 ._()-]/g, "").slice(0, 60) || "this server";
  const line = forcedKeyLine(o.publicLine, o.from);
  if (/['\n]/.test(line)) throw new Error("key line");
  return `# Weemuu: a read-only user for ${label}. Run this as root on the server.
set -eu
id -u ${CHECK_USER} >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/${CHECK_USER} --shell /bin/sh ${CHECK_USER}
passwd -l ${CHECK_USER} >/dev/null 2>&1 || true
install -d -m 0755 -o root -g root /usr/local/lib/weemuu
cat > ${CHECK_SCRIPT_PATH} <<'WEEMUU_CHECK'
${CHECK_SCRIPT}WEEMUU_CHECK
chown root:root ${CHECK_SCRIPT_PATH}
chmod 0755 ${CHECK_SCRIPT_PATH}
# The key line is root's, so the ${CHECK_USER} user can't change what its key may do.
install -d -m 0755 -o root -g root /var/lib/${CHECK_USER}/.ssh
printf '%s\\n' '${line}' > /var/lib/${CHECK_USER}/.ssh/authorized_keys
chown root:root /var/lib/${CHECK_USER}/.ssh/authorized_keys
chmod 0644 /var/lib/${CHECK_USER}/.ssh/authorized_keys
# Docker's containers: only if you want them on the map. The docker group is as good as root,
# and Weemuu will flag it on the server's card.
# usermod -aG docker ${CHECK_USER}
echo "Weemuu's read-only user is ready. Go back to Weemuu and press Test."
`;
}
