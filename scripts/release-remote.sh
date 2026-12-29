#!/usr/bin/env bash
# Runs on the Ubuntu machine. scripts/release.sh pipes this file to bash -s.
set -euo pipefail

TARBALL="$1"
VERSION="$2"
EXPECT_TAR="$3"
EXPECT_ASAR="$4"
EXPECT_META="$5"
EXPECT_HASHES="$6"

OLD="$HOME/.local/opt/llamadrome"
NEW="$HOME/.local/opt/.llamadrome-new-${VERSION}-$$"
BACKUP="$HOME/.local/opt/.llamadrome-old-${VERSION}-$$"
UI_BACKUP=""
SWAPPED=0
UI_CHANGED=0
HAD_DESKTOP=0
HAD_ICON=0
HAD_LAUNCHER=0
ICON_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"
ICON_FILE="$ICON_DIR/llamadrome.png"
LAUNCHER="$HOME/.local/bin/llamadrome"
DESKTOP_FILE="$HOME/.local/share/applications/llamadrome.desktop"

restore_ui() {
  if [[ "$HAD_ICON" -eq 1 ]]; then
    rm -f "$ICON_FILE"
    cp -a "$UI_BACKUP/icon" "$ICON_FILE"
  else
    rm -f "$ICON_FILE"
  fi
  if [[ "$HAD_LAUNCHER" -eq 1 ]]; then
    rm -f "$LAUNCHER"
    cp -a "$UI_BACKUP/launcher" "$LAUNCHER"
  else
    rm -f "$LAUNCHER"
  fi
  if [[ "$HAD_DESKTOP" -eq 1 ]]; then
    rm -f "$DESKTOP_FILE"
    cp -a "$UI_BACKUP/desktop" "$DESKTOP_FILE"
  else
    rm -f "$DESKTOP_FILE"
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
  fi
}

cleanup() {
  local rc=$?
  set +e
  trap - EXIT
  rm -f "$TARBALL"
  if [[ $rc -ne 0 && $SWAPPED -eq 1 ]]; then
    echo "Deploy failed after swap. Restoring the previous install." >&2
    rm -rf "$OLD"
    if [[ -d "$BACKUP" ]]; then
      mv "$BACKUP" "$OLD"
    fi
    if [[ "$UI_CHANGED" -eq 1 && -n "$UI_BACKUP" && -d "$UI_BACKUP" ]]; then
      restore_ui
    fi
  elif [[ $rc -ne 0 && -d "$BACKUP" && ! -e "$OLD" ]]; then
    mv "$BACKUP" "$OLD"
  fi
  rm -rf "$NEW"
  if [[ -n "$UI_BACKUP" ]]; then
    rm -rf "$UI_BACKUP"
  fi
  if [[ $rc -eq 0 ]]; then
    rm -rf "$BACKUP"
  fi
  exit "$rc"
}
trap cleanup EXIT

if pgrep -x llamadrome >/dev/null 2>&1; then
  echo "LlamaDrome is running on this machine. Close it, then run the release again." >&2
  exit 10
fi

ACTUAL_TAR="$(sha256sum "$TARBALL" | awk '{print $1}')"
if [[ "$ACTUAL_TAR" != "$EXPECT_TAR" ]]; then
  echo "Uploaded archive hash does not match the local archive." >&2
  exit 11
fi

mkdir -p "$HOME/.local/opt"
rm -rf "$NEW"
mkdir -p "$NEW"
tar -xzf "$TARBALL" -C "$NEW"

ACTUAL_ASAR="$(sha256sum "$NEW/resources/app.asar" | awk '{print $1}')"
if [[ "$ACTUAL_ASAR" != "$EXPECT_ASAR" ]]; then
  echo "Staged app.asar hash does not match the build." >&2
  exit 12
fi
ACTUAL_META="$(cd "$NEW" && find . -mindepth 1 -printf '%P\t%y\t%m\t%l\n' | LC_ALL=C sort | sha256sum | awk '{print $1}')"
ACTUAL_HASHES="$(cd "$NEW" && find . -type f -printf '%P\0' | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | awk '{print $1}')"
if [[ "$ACTUAL_META" != "$EXPECT_META" || "$ACTUAL_HASHES" != "$EXPECT_HASHES" ]]; then
  echo "Staged file manifest does not match the local build." >&2
  exit 13
fi
if [[ ! -x "$NEW/AppRun" ]]; then
  echo "Staged AppRun is not executable." >&2
  exit 14
fi

if pgrep -x llamadrome >/dev/null 2>&1; then
  echo "LlamaDrome started during deploy. Close it, then run the release again." >&2
  exit 10
fi

if [[ -e "$BACKUP" ]]; then
  echo "A backup folder already exists: $BACKUP" >&2
  exit 15
fi

UI_BACKUP="$(mktemp -d "$HOME/.local/opt/.llamadrome-ui.XXXXXX")"
if [[ -f "$DESKTOP_FILE" ]]; then
  cp -a "$DESKTOP_FILE" "$UI_BACKUP/desktop"
  HAD_DESKTOP=1
fi
if [[ -f "$ICON_FILE" ]]; then
  cp -a "$ICON_FILE" "$UI_BACKUP/icon"
  HAD_ICON=1
fi
if [[ -e "$LAUNCHER" || -L "$LAUNCHER" ]]; then
  cp -a "$LAUNCHER" "$UI_BACKUP/launcher"
  HAD_LAUNCHER=1
fi

chmod 700 "$NEW"
if [[ -d "$OLD" ]]; then
  mv "$OLD" "$BACKUP"
fi
mv "$NEW" "$OLD"
SWAPPED=1

INSTALLED_ASAR="$(sha256sum "$OLD/resources/app.asar" | awk '{print $1}')"
if [[ "$INSTALLED_ASAR" != "$EXPECT_ASAR" ]]; then
  echo "Installed app.asar hash does not match the build." >&2
  exit 16
fi

mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications" "$ICON_DIR"
UI_CHANGED=1
install -m 644 "$OLD/usr/share/icons/hicolor/512x512/apps/llamadrome.png" "$ICON_FILE"
ln -sfn "$OLD/AppRun" "$LAUNCHER"
cat > "$DESKTOP_FILE" <<DESKTOP
[Desktop Entry]
Type=Application
Version=1.0
Name=LlamaDrome
GenericName=Music Player
Comment=Classic desktop music player for Navidrome
Exec=$OLD/AppRun
TryExec=$OLD/AppRun
Icon=$ICON_FILE
Terminal=false
Categories=AudioVideo;Audio;Player;
Keywords=music;player;llamadrome;navidrome;audio;stream;
StartupNotify=true
StartupWMClass=llamadrome
DESKTOP
chmod 644 "$DESKTOP_FILE"
if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$DESKTOP_FILE"
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
fi
test -x "$LAUNCHER"
echo "    Installed: $OLD"
echo "    app.asar SHA-256: $INSTALLED_ASAR"
echo "    Launcher: $LAUNCHER -> $OLD/AppRun"
