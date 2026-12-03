#!/bin/sh
# Weemuu's one-line install, served as https://weemuu.com/install:
#
#   curl -fsSL https://weemuu.com/install | sh
#   curl -fsSL https://weemuu.com/install | sh -s -- --domain team.example.com
#
# POSIX sh (it runs under dash, Ubuntu's sh). It checks the machine, downloads the latest
# release (or WEEMUU_VERSION), checks its sha256 and refuses on a mismatch, unpacks it into a
# temporary folder and hands over to the release's own scripts/install.sh, with any
# arguments. It never uses sudo: what needs root is printed for an admin.
#
#   WEEMUU_VERSION=0.1.0   a given release instead of the latest
#   WEEMUU_RELEASES=URL    where releases live (default https://weemuu.com/releases); tests
#                          point it at http://127.0.0.1:<port>, the only place http is allowed
set -eu

# Everything is inside main, called on the last line: under `curl | sh` the shell reads this
# script from the pipe as it goes, so nothing runs until all of it has arrived.
main() {

  RELEASES="${WEEMUU_RELEASES:-https://weemuu.com/releases}"
  VERSION="${WEEMUU_VERSION:-}"

  say() { printf '%s\n' "$*"; }
  die() {
    printf '\nStopped: %s\n' "$*" >&2
    exit 1
  }

  # Only https, or plain http on this machine (tests).
  case "$RELEASES" in
    https://*) ;;
    http://127.0.0.1:* | http://127.0.0.1/* | http://localhost:* | http://localhost/*) ;;
    *) die "WEEMUU_RELEASES must be an https address, not $RELEASES" ;;
  esac
  [ "$(id -u)" -ne 0 ] || die "run this as the user Weemuu will run as, not as root."

  # ---- the machine ------------------------------------------------------------------------

  os="$(uname -s)"
  case "$os" in
    Linux) platform=linux ;;
    Darwin) platform=darwin ;;
    *) die "Weemuu installs on Linux (Ubuntu) or macOS, not $os." ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64 | aarch64 | arm64) ;;
    *) die "Weemuu needs an x64 or arm64 machine, not $(uname -m)." ;;
  esac

  missing=""
  for t in bash curl tar; do command -v "$t" >/dev/null 2>&1 || missing="$missing $t"; done
  if command -v sha256sum >/dev/null 2>&1; then
    sha() { sha256sum "$1" | cut -d' ' -f1; }
  elif command -v shasum >/dev/null 2>&1; then
    sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
  else
    missing="$missing sha256sum"
  fi
  if [ -n "$missing" ]; then
    if [ "$platform" = linux ]; then
      pkgs="$(printf '%s' "$missing" | sed 's/sha256sum/coreutils/')"
      printf '\nAsk an admin to run:\n  sudo apt install -y%s\nthen run this install again.\n' "$pkgs"
    else
      printf '\nInstall what is missing first:\n  brew install%s\nthen run this install again.\n' "$missing"
    fi
    exit 2
  fi

  # ---- the release ---------------------------------------------------------------------------

  tmp="$(mktemp -d "${TMPDIR:-/tmp}/weemuu-install.XXXXXX")"
  trap 'rm -rf "$tmp"' EXIT INT TERM

  fetch() { curl -fsSL --proto '=https,http' --retry 2 "$1" -o "$2"; }

  # A field from latest.json, which `pnpm release` writes, one key per line.
  field() { sed -n "s/^[[:space:]]*\"$1\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$2" | head -n 1; }

  if [ -z "$VERSION" ]; then
    fetch "$RELEASES/latest.json" "$tmp/latest.json" || die "couldn't read $RELEASES/latest.json."
    VERSION="$(field version "$tmp/latest.json")"
    want="$(field sha256 "$tmp/latest.json")"
  else
    fetch "$RELEASES/weemuu-$VERSION.tar.gz.sha256" "$tmp/sha" || die "there's no Weemuu $VERSION at $RELEASES."
    want="$(cut -d' ' -f1 "$tmp/sha")"
  fi
  case "$VERSION" in
    '' | *[!0-9A-Za-z.-]*) die "the release list names no usable version." ;;
  esac
  case "$want" in
    *[!0-9a-f]* | '') die "the release list has no usable sha256 for $VERSION." ;;
  esac
  [ "${#want}" -eq 64 ] || die "the release list has no usable sha256 for $VERSION."

  file="$tmp/weemuu-$VERSION.tar.gz"
  say "Downloading Weemuu $VERSION"
  fetch "$RELEASES/weemuu-$VERSION.tar.gz" "$file" || die "couldn't download weemuu-$VERSION.tar.gz."
  got="$(sha "$file")"
  [ "$got" = "$want" ] || die "the download's sha256 is $got, but the release says $want. Nothing was installed."

  mkdir "$tmp/release"
  tar -xzf "$file" -C "$tmp/release"
  dir="$tmp/release/weemuu-$VERSION"
  [ -f "$dir/scripts/install.sh" ] || die "the release has no scripts/install.sh."

  # install.sh copies what it needs out of the tarball, so the temporary folder can go after.
  trap - EXIT INT TERM
  set +e
  bash "$dir/scripts/install.sh" --from-tarball "$file" "$@" </dev/null
  rc=$?
  rm -rf "$tmp"
  exit "$rc"
}

main "$@"
