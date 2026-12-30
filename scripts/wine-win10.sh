#!/usr/bin/env bash
# Run LlamaDrome for Windows in a Wine prefix that reports Windows 10.
# Usage:
#   scripts/wine-win10.sh --setup          Create or update the prefix only.
#   scripts/wine-win10.sh <exe> [args...]  Run a Windows program in the prefix.
set -euo pipefail

export WINEPREFIX="${WINEPREFIX:-$HOME/.local/share/wineprefixes/llamadrome-win10}"
export WINEARCH=win64
export WINEDEBUG="${WINEDEBUG:--all}"

setup() {
  mkdir -p "$WINEPREFIX"
  if [[ ! -f "$WINEPREFIX/system.reg" ]]; then
    wineboot --init
    wineserver -w
  fi
  wine reg add 'HKCU\Software\Wine' /v Version /t REG_SZ /d win10 /f >/dev/null
  wine cmd /c ver
}

setup

if [[ "${1:-}" == "--setup" ]]; then
  exit 0
fi
if [[ $# -eq 0 ]]; then
  echo "Usage: $0 --setup | <exe> [args...]" >&2
  exit 2
fi

exec wine "$@"
