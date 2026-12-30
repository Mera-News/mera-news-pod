#!/bin/sh
# Installs Mera News for this user on macOS or Linux: downloads one release, checks it against
# its SHA256SUMS, unpacks it under the app home and runs its setup. No admin rights needed.
# In a terminal, a first install asks where to save Mera News; with an argument it does not ask.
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

# The folder Mera News gets inside the chosen one, or the chosen one when it already has the name.
place_in() {
  case "$1" in
    */'Mera News') printf '%s' "$1" ;;
    *) printf '%s/Mera News' "${1%/}" ;;
  esac
}

# Prints why Mera News cannot be saved in a folder, and nothing when it can.
refusal() {
  case "$1/" in
    "$home/"*) ;;
    /tmp/* | /private/tmp/* | /var/tmp/* | /private/var/tmp/* | /private/var/folders/*)
      printf 'The system empties this folder by itself, so Mera News cannot be saved there.'
      return
      ;;
  esac
  if [ "$os" = Darwin ]; then
    case "$1/" in
      "$home/Desktop/"* | "$home/Documents/"* | "$home/Downloads/"* | "$home/Library/Mobile Documents/"* | "$home/Library/CloudStorage/"*)
        printf 'Mera News cannot run from Desktop, Documents, Downloads or a cloud folder. macOS can block it there, and syncing can damage its data. Its icon goes on your Desktop.'
        return
        ;;
    esac
  fi
  place=$(place_in "$1")
  # Only `versions` in it is an install that did not finish.
  if [ ! -w "$1" ]; then
    printf '%s cannot be written to.' "$1"
  elif [ -e "$place" ] && { [ ! -d "$place" ] || [ -n "$(ls -A "$place" | grep -v -e '^\.DS_Store$' -e '^versions$' -e '^\._')" ]; }; then
    printf '%s already has files in it.' "$place"
  fi
}

menu_on() {
  # No line wrap: the menu is drawn again by moving up one line per choice.
  stty -icanon -echo min 1 time 0 <&3
  printf '\033[?25l\033[?7l'
}
menu_off() {
  stty "$saved" <&3
  printf '\033[?25h\033[?7h'
}

menu_line() {
  i=$((i + 1))
  if [ "$i" -eq "$pick" ]; then
    printf '\033[1m> %-13s %s\033[0m\033[K\n' "$1" "$2"
  else
    printf '  %-13s %s\033[K\n' "$1" "$2"
  fi
}
menu_draw() {
  i=0
  menu_line 'Home folder' "$(place_in "$home")"
  [ -z "$here" ] || menu_line 'This folder' "$(place_in "$here")"
  menu_line 'Choose another folder...' ''
}

# Moves `pick` with the arrow keys until Return.
menu_pick() {
  menu_on
  menu_draw
  seen=''
  while :; do
    key=$(dd bs=1 count=1 2>/dev/null <&3)
    case "$seen$key" in
      '' | "$esc" | "$esc[" | "$esc"O) [ -n "$key" ] || break ;;
      "$esc[A" | "$esc"OA) [ "$pick" -eq 1 ] || pick=$((pick - 1)) ;;
      "$esc[B" | "$esc"OB) [ "$pick" -eq "$last" ] || pick=$((pick + 1)) ;;
    esac
    case "$seen$key" in
      "$esc" | "$esc[" | "$esc"O) seen=$seen$key ;;
      *) seen='' ;;
    esac
    printf '\033[%dA' "$last"
    menu_draw
  done
  menu_off
}

# Sets `chosen` from the Mac's folder window, or from a typed path where there is none. Empty: back to the menu.
# osascript also logs lines of its own on standard error, so a closed window (-128) is told by an empty answer.
other_folder() {
  chosen=''
  if [ "$os" = Darwin ]; then
    chosen=$(osascript -e 'try' \
      -e 'POSIX path of (choose folder with prompt "Where would you like to save Mera News?" default location (path to home folder))' \
      -e 'on error number -128' -e '""' -e 'end try' 2>/dev/null) && return
  fi
  printf 'Type the folder: '
  IFS= read -r chosen <&3 || chosen=''
  case "$chosen" in
    '~') chosen=$home ;;
    '~/'*) chosen=$home/${chosen#??} ;;
  esac
}

# Asks where to save Mera News and sets PLACE.
ask_place() {
  esc=$(printf '\033')
  pick=1
  last=3
  # The pwd program, not the shell's own: on macOS only that one gives a folder's real name (Desktop for desktop).
  here=$(env pwd -P 2>/dev/null) || here=''
  if [ -z "$here" ] || [ "$here" = "$home" ] || [ -n "$(refusal "$here")" ]; then
    here=''
    last=2
  fi
  trap 'menu_off; printf "\nMera News was not installed.\n"; exit 130' INT QUIT TERM HUP
  # Stopped and resumed, the read of a key fails and the menu is lost.
  trap '' TSTP
  # Keys pressed before the question was on screen do not answer it.
  stty -icanon -echo min 0 time 1 <&3
  dd bs=1024 count=1 >/dev/null 2>&1 <&3
  printf '\nWhere would you like to save Mera News?\nUse the arrow keys, then press Return.\n\n'
  while :; do
    menu_pick
    if [ "$pick" -eq "$last" ]; then other_folder
    elif [ "$pick" -eq 1 ]; then chosen=$home
    else chosen=$here
    fi
    printf '\n'
    [ -n "$chosen" ] || continue
    if ! parent=$(cd "$chosen" >/dev/null 2>&1 && env pwd -P); then
      printf '%s is not a folder that can be opened.\n\n' "$chosen"
      continue
    fi
    why=$(refusal "$parent")
    [ -n "$why" ] || break
    printf '%s\n\n' "$why"
  done
  trap - INT QUIT TERM HUP TSTP
  PLACE=$(place_in "$parent")
}

# Only a first install asks, and only where somebody can answer.
PLACE=''
if [ $# -eq 0 ] && [ -z "${MERA_NEWS_APP_HOME:-}${MERA_POD_HOME:-}" ] && [ ! -e "$APP" ] && [ ! -e "$DATA" ] &&
  [ -t 1 ] && [ -z "${CI:-}" ] && [ "${TERM:-dumb}" != dumb ] && saved=$(stty -g 2>/dev/null </dev/tty); then
  exec 3</dev/tty
  home=$(cd "$HOME" && env pwd -P)
  ask_place
  exec 3<&-
  # For this person only: the program in it runs as them, and the folder can be in a shared place.
  { mkdir -p "$PLACE" && chmod 700 "$PLACE"; } || fail "the folder $PLACE could not be made." "$AGAIN"
  LINK=$APP
  APP=$PLACE
elif [ $# -eq 0 ] && [ -L "$APP" ] && [ ! -e "$APP/mera-news" ]; then
  # Installed again in the chosen folder: the icon comes back too.
  set -- --desktop-icon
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

# The two usual paths become links into the chosen folder, so everything that knows them keeps working.
# Made after the download, so a failed one asks again.
if [ -n "$PLACE" ]; then
  if ! { mkdir -p -m 700 "$PLACE/my-data" && ln -s "$PLACE" "$LINK" && ln -s "$PLACE/my-data" "$DATA"; }; then
    [ ! -L "$LINK" ] || rm -f "$LINK"
    rmdir "$PLACE/my-data" 2>/dev/null || true
    fail "the links to $PLACE could not be made in $HOME." "Check that $HOME can be written, then run the install command again."
  fi
  APP=$LINK
  DIR="$APP/versions/$VERSION"
  set -- --desktop-icon
fi

# Plain Node: no loader or option from this shell may change how Mera News runs.
NODE_OPTIONS='' "$DIR/node/bin/node" "$DIR/server/server.cjs" setup "$@" || fail 'its setup step failed (the lines above say why).' "$AGAIN"
printf 'Mera News %s is installed in %s\n' "$VERSION" "$(cd "$APP" && pwd -P)"
