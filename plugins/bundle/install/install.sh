#!/bin/sh
# Installs Mera News for this user on macOS or Linux: downloads one release, checks it against
# its SHA256SUMS, unpacks it under the app home and runs its setup. No admin rights needed.
# A first install goes in the folder `Mera News` in the home folder.
#   curl -fsSL https://mera.news/install.sh | sh
set -eu

# Stamped by the release build.
VERSION='__MERA_NEWS_VERSION__'
ISSUES='https://github.com/Mera-News/mera-news-pod/issues'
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
DATA=${MERA_POD_HOME:-"$HOME/.mera-news-pod"}
gone() {
  [ ! -L "$1" ] || [ -e "$1" ] || fail "$2 $(readlink "$1"), and that folder is gone." "Put the folder back, then run the install command again. To start over without it, run this first: $3"
}
gone "$APP" 'it was saved in' "rm '$APP' '$DATA'"
gone "$DATA" 'your data was in' "rm '$DATA'"

# A first install goes in a folder the person can see. A Mera News folder with files in it is not ours: only
# `versions` alone is an install that did not finish.
PLACE=''
if [ -z "${MERA_NEWS_APP_HOME:-}${MERA_POD_HOME:-}" ] && [ ! -e "$APP" ] && [ ! -e "$DATA" ]; then
  PLACE="$(cd "$HOME" && env pwd -P)/Mera News"
  if [ -e "$PLACE" ] && { [ ! -d "$PLACE" ] || [ -n "$(ls -A "$PLACE" | grep -v -e '^\.DS_Store$' -e '^versions$' -e '^\._')" ]; }; then
    fail "$PLACE already has files in it." 'Move or rename that folder, then run the install command again.'
  fi
  # For this person only: the program in it runs as them.
  { mkdir -p "$PLACE" && chmod 700 "$PLACE"; } || fail "the folder $PLACE could not be made." "$AGAIN"
  LINK=$APP
  APP=$PLACE
elif [ -L "$APP" ] && [ ! -e "$APP/mera-news" ]; then
  # Installed again in the same folder: the icon comes back too.
  set -- "$@" --desktop-icon
fi
BASE=${MERA_NEWS_RELEASE_BASE:-"https://github.com/Mera-News/mera-news-pod/releases/download/v$VERSION"}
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

# The two usual paths become links into that folder, so everything that knows them keeps working.
# Made after the download, so a failed one starts over.
if [ -n "$PLACE" ]; then
  if ! { mkdir -p -m 700 "$PLACE/my-data" && ln -s "$PLACE" "$LINK" && ln -s "$PLACE/my-data" "$DATA"; }; then
    [ ! -L "$LINK" ] || rm -f "$LINK"
    rmdir "$PLACE/my-data" 2>/dev/null || true
    fail "the links to $PLACE could not be made in $HOME." "Check that $HOME can be written, then run the install command again."
  fi
  APP=$LINK
  DIR="$APP/versions/$VERSION"
  set -- "$@" --desktop-icon
fi

# Plain Node: no loader or option from this shell may change how Mera News runs.
NODE_OPTIONS='' "$DIR/node/bin/node" "$DIR/server/server.cjs" setup "$@" || fail 'its setup step failed (the lines above say why).' "$AGAIN"
printf 'Mera News %s is installed in %s\n' "$VERSION" "$(cd "$APP" && pwd -P)"
