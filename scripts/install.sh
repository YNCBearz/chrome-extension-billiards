#!/usr/bin/env sh
set -eu

usage() {
  printf '%s\n' 'Usage: sh install.sh OWNER/REPO [TAG]' '       sh install.sh --zip PATH'
  exit 2
}

[ "$#" -ge 1 ] && [ "$#" -le 2 ] || usage
if [ "$1" = '--zip' ]; then
  [ "$#" -eq 2 ] && [ -f "$2" ] || usage
  archive=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
  url=''
else
  repo=$1
  case "$repo" in
    ''|*[!a-zA-Z0-9_./-]*|*/*/*|/*|*/|*[!a-zA-Z0-9_.-]) usage ;;
    */*) ;;
    *) usage ;;
  esac
  case "$repo" in ./*|../*|*/.|*/..) usage ;; esac
  tag=${2:-}
  case "$tag" in *[!a-zA-Z0-9_.-]*|.|..) usage ;; esac
  if [ -n "$tag" ]; then
    url="https://github.com/$repo/releases/download/$tag/billiards-chrome.zip"
  else
    url="https://github.com/$repo/releases/latest/download/billiards-chrome.zip"
  fi
fi

case "$(uname -s)" in
  Darwin) parent="$HOME/Library/Application Support/DoReMiBilliards" ;;
  Linux) parent="${XDG_DATA_HOME:-$HOME/.local/share}/doremi-billiards" ;;
  *) printf '%s\n' 'This installer supports macOS and Linux.' >&2; exit 1 ;;
esac
parent="${BILLIARDS_INSTALL_ROOT:-$parent}"
mkdir -p "$parent"
parent=$(cd "$parent" && pwd)
destination="$parent/extension"
staging=$(mktemp -d "$parent/.install.XXXXXX")

cleanup() {
  if [ ! -e "$destination" ] && [ -d "$staging/previous" ]; then
    mv "$staging/previous" "$destination" || return
  fi
  rm -rf "$staging"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

if [ -n "$url" ]; then
  archive="$staging/billiards-chrome.zip"
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --output "$archive" "$url"
fi

mkdir "$staging/next"
unzip -q "$archive" -d "$staging/next"
if [ ! -f "$staging/next/manifest.json" ] || [ ! -f "$staging/next/index.html" ] || [ ! -f "$staging/next/background.js" ]; then
  printf '%s\n' 'The ZIP does not contain the built extension.' >&2
  exit 1
fi

first_install=1
if [ -d "$destination" ]; then
  first_install=0
  mv "$destination" "$staging/previous"
fi
mv "$staging/next" "$destination"
printf '\n%s\n%s\n\n%s\n%s\n%s\n' 'Install folder:' "$parent" \
  'First install: open chrome://extensions and turn on Developer mode.' \
  'Drag the extension folder onto that page, or select it with Load unpacked.' \
  'Update: open chrome://extensions and click Reload on the extension.'

has() { command -v "$1" >/dev/null 2>&1; }

open_extensions_page() {
  case "$(uname -s)" in
    Darwin)
      for app in 'Google Chrome' 'Google Chrome Beta' 'Chromium'; do
        open -na "$app" --args chrome://extensions >/dev/null 2>&1 && return 0
      done ;;
    Linux)
      for browser in google-chrome google-chrome-stable chromium chromium-browser; do
        if has "$browser"; then
          nohup "$browser" chrome://extensions >/dev/null 2>&1 &
          return 0
        fi
      done ;;
  esac
  return 1
}

copy_path() {
  if has pbcopy; then printf '%s' "$destination" | pbcopy
  elif has wl-copy; then printf '%s' "$destination" | wl-copy
  elif has xclip; then printf '%s' "$destination" | xclip -selection clipboard
  else return 1
  fi
}

[ "${BILLIARDS_NO_OPEN:-}" = 1 ] && exit 0
if open_extensions_page; then
  printf '\n%s\n' 'Opened chrome://extensions in Chrome.'
else
  printf '\n%s\n' 'Could not open Chrome; open chrome://extensions yourself.'
fi
[ "$first_install" -eq 1 ] || exit 0
if copy_path; then
  printf '%s\n' 'The extension folder path is on the clipboard.'
  [ "$(uname -s)" = Darwin ] && printf '%s\n' 'In the Load unpacked dialog, press Cmd+Shift+G, paste, and press Return.'
fi
case "$(uname -s)" in
  Darwin) open "$parent" >/dev/null 2>&1 || true ;;
  Linux) if has xdg-open; then xdg-open "$parent" >/dev/null 2>&1 || true; fi ;;
esac
