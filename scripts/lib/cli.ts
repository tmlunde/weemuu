// The `weemuu` command the install puts in Weemuu's own bin folder (~/.local/share/crew/bin):
//   weemuu setup-link [--base-url URL]   a fresh one-time link to claim this Weemuu
//   weemuu enable-https DOMAIN [...]     https in front of it; an admin runs this once, as root
// sudo doesn't search this folder, so the install and setup print the full path.
// Never add a sudoers rule for it: the folder is the Weemuu user's own, so that would be a
// way to root.
import { isAbsolute } from "node:path";

const safe = (p: string) => {
  if (!isAbsolute(p)) throw new Error(`${p} must be a full path`);
  if (/['\n\\]/.test(p)) throw new Error(`${p} can't contain quotes, line breaks or backslashes`);
  return p;
};

export function cliScript(o: { appDir: string; nodeBin: string }): string {
  return `#!/usr/bin/env bash
# weemuu: Weemuu's command. Written by scripts/install.sh (scripts/lib/cli.ts).
set -euo pipefail
APP_DIR='${safe(o.appDir)}'
NODE_BIN='${safe(o.nodeBin)}'
case "\${1:-help}" in
  setup-link)
    shift
    cd "$APP_DIR"
    exec "$NODE_BIN/node" scripts/setup-link.ts "$@"
    ;;
  enable-https)
    shift
    exec bash "$APP_DIR/scripts/enable-https.sh" --app-dir "$APP_DIR" "$@"
    ;;
  *)
    usage() {
      echo "Usage: weemuu setup-link [--base-url URL]"
      echo "       weemuu enable-https DOMAIN [ALIAS...]   (once, as root)"
    }
    if [ "\${1:-help}" = help ] || [ "\${1:-}" = -h ] || [ "\${1:-}" = --help ]; then
      usage
    else
      printf "weemuu: unknown command '%s'\\n" "$1" >&2
      usage >&2
      exit 1
    fi
    ;;
esac
`;
}
