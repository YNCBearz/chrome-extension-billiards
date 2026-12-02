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
  Darwin) parent="$HOME/Library/Application Support/NineBallPractice" ;;
  Linux) parent="${XDG_DATA_HOME:-$HOME/.local/share}/nine-ball-practice" ;;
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

if [ -d "$destination" ]; then
  mv "$destination" "$staging/previous"
fi
mv "$staging/next" "$destination"
printf '\n%s\n%s\n\n%s\n%s\n' 'Chrome extension folder:' "$destination" \
  'First install: open chrome://extensions, turn on Developer mode, and choose Load unpacked.' \
  'Update: open chrome://extensions and click Reload on the extension.'
