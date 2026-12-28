#!/bin/sh
# Installs Mera News for this user on macOS or Linux: downloads one release, checks it against
# its SHA256SUMS, unpacks it under the app home and runs its setup. No admin rights needed.
#   curl -fsSL https://mera.news/install.sh | sh
set -eu

# Stamped by the release build.
VERSION='__MERA_NEWS_VERSION__'
ISSUES='https://github.com/Mera-News/mera-news-pod-plugins/issues'
AGAIN="Run the install command again. If it fails again, tell Mera News at $ISSUES"

fail() {
  printf 'Mera News could not be installed: %s\n%s\n' "$1" "$2" >&2
  exit 1
}

case "$VERSION" in
  '' | *[!0-9A-Za-z.-]*) fail 'this copy of the installer names no version.' 'Use the command at https://mera.news/install.sh' ;;
esac

os=$(uname -s)
arch=$(uname -m)
# A shell under Rosetta reports x86_64 on Apple silicon.
if [ "$os" = Darwin ] && [ "$arch" = x86_64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then
  arch=arm64
fi
case "$os-$arch" in
  Darwin-arm64) TARGET=darwin-arm64 ;;
  Darwin-x86_64) TARGET=darwin-x64 ;;
  Linux-x86_64 | Linux-amd64) TARGET=linux-x64 ;;
  *) fail "Mera News runs on macOS and on 64-bit Intel or AMD Linux, and this computer is $os $arch." 'On Windows, use the command at https://mera.news/install.ps1' ;;
esac

for tool in curl tar; do
  command -v "$tool" >/dev/null 2>&1 || fail "this computer has no $tool." "Install $tool, then run the install command again."
done
if command -v shasum >/dev/null 2>&1; then
  sha256() { shasum -a 256 "$1" | awk '{print $1}'; }
elif command -v sha256sum >/dev/null 2>&1; then
  sha256() { sha256sum "$1" | awk '{print $1}'; }
else
  fail 'this computer has neither shasum nor sha256sum to check the download.' 'Install one of them (coreutils has sha256sum), then run the install command again.'
fi

APP=${MERA_NEWS_APP_HOME:-"$HOME/.mera-news"}
BASE=${MERA_NEWS_RELEASE_BASE:-"https://github.com/Mera-News/mera-news-pod-plugins/releases/download/v$VERSION"}
ARCHIVE="mera-news-$VERSION-$TARGET.tar.gz"
DIR="$APP/versions/$VERSION"
PROTO='=https'
case "$BASE" in http://127.0.0.1:*) PROTO='=http' ;; esac

# A version folder is only ever moved into place whole and checked, so one that exists is kept.
if [ ! -d "$DIR" ]; then
  TMP=$(mktemp -d "${TMPDIR:-/tmp}/mera-news.XXXXXX") || fail 'no temporary folder could be made.' "$AGAIN"
  trap 'rm -rf "$TMP"' EXIT
  printf 'Downloading Mera News %s for %s\n' "$VERSION" "$TARGET"
  curl -fSL --progress-bar --proto "$PROTO" --proto-redir "$PROTO" -o "$TMP/$ARCHIVE" "$BASE/$ARCHIVE" || fail "the download of $ARCHIVE failed." "Check the internet connection. $AGAIN"
  curl -fsSL --proto "$PROTO" --proto-redir "$PROTO" -o "$TMP/SHA256SUMS" "$BASE/SHA256SUMS" || fail 'the download of SHA256SUMS failed.' "Check the internet connection. $AGAIN"
  expected=$(awk -v f="$ARCHIVE" '$2 == f || $2 == "*" f { print $1; exit }' "$TMP/SHA256SUMS")
  [ -n "$expected" ] || fail "SHA256SUMS does not list $ARCHIVE." "$AGAIN"
  actual=$(sha256 "$TMP/$ARCHIVE")
  [ "$actual" = "$expected" ] || fail "the download does not match its checksum, so it was not installed." "$AGAIN"
  mkdir -p "$APP/versions" || fail "the folder $APP could not be made." "Check that $APP can be written, then run the install command again."
  rm -rf "$DIR.partial"
  mkdir "$DIR.partial" || fail "the folder $DIR.partial could not be made." "Check that $APP can be written, then run the install command again."
  tar -xzf "$TMP/$ARCHIVE" -C "$DIR.partial" || fail "the download could not be unpacked into $APP." "Check that the disk has free space. $AGAIN"
  mv "$DIR.partial" "$DIR" || fail "the new version could not be moved into $DIR." "$AGAIN"
fi

# Plain Node: no loader or option from this shell may change how Mera News runs.
NODE_OPTIONS='' "$DIR/node/bin/node" "$DIR/server/server.cjs" setup "$@" || fail 'its setup step failed (the lines above say why).' "$AGAIN"
printf 'Mera News %s is installed in %s\n' "$VERSION" "$APP"
