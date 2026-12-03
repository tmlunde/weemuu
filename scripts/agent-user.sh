#!/usr/bin/env bash
# Makes the OS user a Weemuu with its sandbox off runs as. Keys never reach a Weemuu:
# sandboxed runs by the box, unsandboxed runs by their own OS user. Run once as root, on Linux:
#
#   sudo scripts/agent-user.sh --service-user deploy [--agent-user weemuu-agent]
#
# What it does, each step safe to run again:
#   1. Makes the user (useradd --system, its own home, no password, no ssh keys). A key found in
#      its ~/.ssh stops the script: servers go only through Weemuu's ssh broker tool.
#   2. Makes Weemuu's keys unreadable to it: the data folder is the service user's only (go-rwx),
#      the vault's key (secrets.key) and the app's .env are 0600, owned by the service user.
#   3. Lets it reach only its work folders, with ACLs (setfacl; apt install acl):
#        the service user's home, the app folder and the data folder: --x (pass through, no listing)
#        <data>/tasks   rwX, default rwX for both users (task copies it works in; both write there)
#        <data>/runs    r-X, default r-X (a run's private folder: MCP config, settings, skills)
#        <data>/work    r-X, default r-X (the clones a chat reads)
#        <data>/node    r-X (the node that runs Weemuu's agent tools)
#        <data>/kits    r-X, default r-X (the programs Weemuu installs on Tools, run from a Weemuu's PATH;
#                       read and run, never written: only crew-server installs and removes them)
#      crew-server makes a task copy 0770 and a run folder 0750, so the ACL's mask lets these through.
#   4. Writes the one sudoers line, checked with visudo -c:
#        <service> ALL=(<agent>) NOPASSWD:SETENV: <claude>, /usr/bin/test, /bin/bash
#      As that user only, never ALL: claude, test for crew-server's start-up self-check, and
#      /bin/bash for the ssh broker's commands on This server, once the owner lets Weemuus use it
#      (they run as the agent user, never as the service user, which holds every key).
#   5. Installs Claude Code for it, pinned, with the official installer run as that user:
#        sudo -u <agent> -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s <version>'
#      It lands at <agent home>/.local/bin/claude. Skipped when that claude already says <version>
#      or newer (Claude Code updates itself). It never signs in: the owner does that in Setup →
#      Claude ("Sign in for the team"). A failed install doesn't stop the script; Setup shows the line.
#   6. Says what's left: CREW_AGENT_USER in .env, a restart, the team's Claude sign-in in Setup.
#
# Options:
#   --service-user U  the user crew-server runs as (default: $SUDO_USER)
#   --agent-user U    the agent user (default weemuu-agent)
#   --service-home D  the service user's home (default: from getent)
#   --app-dir D       Weemuu's app folder (default <service home>/crew/app)
#   --data-dir D      Weemuu's data folder (default <service home>/.local/share/crew)
#   --claude PATH     the claude the agent user runs (default /home/<agent>/.local/bin/claude)
#   --claude-version V  the Claude Code version to install (default the pin, runs/claude-cli.ts CLAUDE_PIN)
#   --skip-claude     don't install Claude Code (step 5)
#   --dry-run         print what it would do, change nothing (needs no root)
set -euo pipefail

SERVICE_USER="${SUDO_USER:-}"
AGENT_USER="weemuu-agent"
SERVICE_HOME=""
APP_DIR=""
DATA_DIR=""
CLAUDE=""
CLAUDE_VERSION="2.1.334" # apps/crew-server/src/runs/claude-cli.ts CLAUDE_PIN (tests/agent-user.test.ts checks)
SKIP_CLAUDE=0
DRY_RUN=0

die() { echo "agent-user: $*" >&2; exit "${2:-1}"; }
say() { echo "agent-user: $*"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --service-user) SERVICE_USER="${2:-}"; shift 2 ;;
    --agent-user) AGENT_USER="${2:-}"; shift 2 ;;
    --service-home) SERVICE_HOME="${2:-}"; shift 2 ;;
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --claude) CLAUDE="${2:-}"; shift 2 ;;
    --claude-version) CLAUDE_VERSION="${2:-}"; shift 2 ;;
    --skip-claude) SKIP_CLAUDE=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) awk 'NR > 1 && /^set -euo/ { exit } NR > 1' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "unknown option $1" 2 ;;
  esac
done

NAME_RE='^[a-z_][a-z0-9_-]{0,31}$'
echo "$SERVICE_USER" | grep -Eq "$NAME_RE" || die "give the user crew-server runs as: --service-user deploy" 2
echo "$AGENT_USER" | grep -Eq "$NAME_RE" || die "\"$AGENT_USER\" isn't a plain user name" 2
echo "$CLAUDE_VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || die "--claude-version takes a version such as 2.1.334" 2
if [ "$AGENT_USER" = "$SERVICE_USER" ] || [ "$AGENT_USER" = root ]; then
  die "the agent user must be its own user, not root or the service user" 2
fi
if [ "$DRY_RUN" -eq 0 ] && [ "$(id -u)" -ne 0 ]; then
  die "run it as root: sudo $0 --service-user $SERVICE_USER" 2
fi

if [ -z "$SERVICE_HOME" ]; then
  SERVICE_HOME="$(getent passwd "$SERVICE_USER" | cut -d: -f6 || true)"
  [ -n "$SERVICE_HOME" ] || die "no user $SERVICE_USER here" 2
fi
APP_DIR="${APP_DIR:-$SERVICE_HOME/crew/app}"
DATA_DIR="${DATA_DIR:-$SERVICE_HOME/.local/share/crew}"
AGENT_HOME="/home/$AGENT_USER"
CLAUDE="${CLAUDE:-$AGENT_HOME/.local/bin/claude}"
for p in "$SERVICE_HOME" "$APP_DIR" "$DATA_DIR" "$CLAUDE"; do
  case "$p" in /*) ;; *) die "$p must be a full path" 2 ;; esac
  case "$p" in *[[:space:],:=\\]*) die "$p has a character a sudoers or ACL line can't hold" 2 ;; esac
done
# One file per agent user: a second install on the same machine (its own agent user) must never
# replace the first one's line. The names pass NAME_RE, so sudo never skips the file (no dot or ~).
SUDOERS="/etc/sudoers.d/$AGENT_USER"

# Runs a command, or only prints it in a dry run.
run() {
  if [ "$DRY_RUN" -eq 1 ]; then echo "  would run: $*"; return 0; fi
  "$@"
}
have() { command -v "$1" >/dev/null 2>&1; }

# 1. The user, and no ssh key in its home.
if getent passwd "$AGENT_USER" >/dev/null 2>&1; then
  say "$AGENT_USER is there already"
else
  run useradd --system --create-home --home-dir "$AGENT_HOME" --shell /bin/bash --comment "Weemuu agent runs" "$AGENT_USER"
fi
for k in id_rsa id_ecdsa id_ed25519 id_ecdsa_sk id_ed25519_sk id_dsa authorized_keys; do
  if [ -e "$AGENT_HOME/.ssh/$k" ]; then
    die "$AGENT_HOME/.ssh/$k is there: $AGENT_USER must have no ssh key (servers go through Weemuu's ssh tool). Remove it and run this again." 3
  fi
done

# 2. Weemuu's keys: the service user's only.
run chmod -R go-rwx "$DATA_DIR"
for f in "$DATA_DIR/secrets.key" "$APP_DIR/.env"; do
  if [ -e "$f" ] || [ "$DRY_RUN" -eq 1 ]; then
    run chown "$SERVICE_USER" "$f"
    run chmod 600 "$f"
    # No ACL entry may give it back.
    if have setfacl; then run setfacl -b "$f"; fi
  fi
done

# 3. Its work folders, through ACLs.
have setfacl || [ "$DRY_RUN" -eq 1 ] || die "setfacl is missing: apt install acl, then run this again" 4
pass=("$SERVICE_HOME")
for d in "$APP_DIR" "$DATA_DIR"; do
  p="$d"
  while [ "$p" != "/" ] && [ "$p" != "$SERVICE_HOME" ]; do pass+=("$p"); p="$(dirname "$p")"; done
done
for d in "${pass[@]}"; do run setfacl -m "u:$AGENT_USER:--x" "$d"; done
run mkdir -p "$DATA_DIR/tasks" "$DATA_DIR/runs" "$DATA_DIR/work" "$DATA_DIR/kits"
run chown "$SERVICE_USER" "$DATA_DIR/tasks" "$DATA_DIR/runs" "$DATA_DIR/work" "$DATA_DIR/kits"
run setfacl -R -m "u:$AGENT_USER:rwX,u:$SERVICE_USER:rwX" -m "d:u:$AGENT_USER:rwX,d:u:$SERVICE_USER:rwX" "$DATA_DIR/tasks"
run setfacl -R -m "u:$AGENT_USER:rX" -m "d:u:$AGENT_USER:rX,d:u:$SERVICE_USER:rwX" "$DATA_DIR/runs" "$DATA_DIR/work" "$DATA_DIR/kits"
if [ -d "$DATA_DIR/node" ] || [ "$DRY_RUN" -eq 1 ]; then run setfacl -R -m "u:$AGENT_USER:rX" "$DATA_DIR/node"; fi

# 4. The one sudoers line.
LINE="$SERVICE_USER ALL=($AGENT_USER) NOPASSWD:SETENV: $CLAUDE, /usr/bin/test, /bin/bash"
if [ "$DRY_RUN" -eq 1 ]; then
  echo "  would write $SUDOERS (0440, checked with visudo -c):"
  echo "    $LINE"
else
  tmp="$(mktemp)"
  printf '# Weemuu: crew-server runs claude, and This server'"'"'s commands in bash, as its agent user (scripts/agent-user.sh).\n%s\n' "$LINE" > "$tmp"
  visudo -c -f "$tmp" >/dev/null || { rm -f "$tmp"; die "visudo refused the line; nothing was written" 5; }
  install -m 0440 -o root -g root "$tmp" "$SUDOERS"
  rm -f "$tmp"
fi

# 5. Claude Code for the agent user, pinned; never its sign-in.
INSTALL="set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s $CLAUDE_VERSION"
INSTALL_LINE="sudo -u $AGENT_USER -H /bin/bash -c '$INSTALL'"
CLAUDE_LEFT=""
# The version the agent user's claude says, or nothing.
claude_version() { sudo -n -u "$AGENT_USER" -H "$CLAUDE" --version 2>/dev/null | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true; }
# True when version $1 is at least $2.
at_least() { [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -n 1)" = "$2" ]; }
if [ "$SKIP_CLAUDE" -eq 1 ]; then
  say "not installing Claude Code (--skip-claude)"
  CLAUDE_LEFT="$INSTALL_LINE"
elif [ "$DRY_RUN" -eq 1 ]; then
  echo "  would install Claude Code $CLAUDE_VERSION for $AGENT_USER, unless $CLAUDE already says $CLAUDE_VERSION or newer:"
  echo "    $INSTALL_LINE"
else
  now="$(claude_version)"
  if [ -n "$now" ] && at_least "$now" "$CLAUDE_VERSION"; then
    say "Claude Code $now is there for $AGENT_USER already"
  elif ! have curl; then
    say "curl is missing, so Claude Code isn't installed for $AGENT_USER (apt install curl, then run this again)"
    CLAUDE_LEFT="$INSTALL_LINE"
  elif sudo -u "$AGENT_USER" -H /bin/bash -c "$INSTALL" && [ -n "$(claude_version)" ]; then
    say "Claude Code $(claude_version) installed for $AGENT_USER at $CLAUDE"
  else
    say "Claude Code didn't install for $AGENT_USER (check the server can reach claude.ai); nothing else is undone"
    CLAUDE_LEFT="$INSTALL_LINE"
  fi
fi

# 6. What's left.
echo
echo "agent-user: done. Then, as $SERVICE_USER:"
if [ -n "$CLAUDE_LEFT" ]; then
  echo "  First, install Claude Code for $AGENT_USER:"
  echo "       $CLAUDE_LEFT"
fi
cat <<EOF
  1. Add to $APP_DIR/.env:
       CREW_AGENT_USER=$AGENT_USER
       CREW_AGENT_CLAUDE=$CLAUDE
  2. Restart crew-server. Its log says "unsandboxed runs start as $AGENT_USER" once its
     self-check passes, or why it refuses them.
  3. Sign the team in to your Claude plan: Setup → Claude, "Sign in for the team".
EOF
