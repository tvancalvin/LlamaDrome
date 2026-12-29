#!/usr/bin/env bash
# Build, check, install locally, and deploy LlamaDrome to the Ubuntu machine.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

UBUNTU_TARGET="${UBUNTU_TARGET:-kristin@192.168.4.22}"
LOCAL_APPIMAGE_DIR="${LOCAL_APPIMAGE_DIR:-$HOME/AppImages}"
LOCAL_ICON_DIR="$LOCAL_APPIMAGE_DIR/.icons"
LOCAL_DESKTOP_FILE="${LOCAL_DESKTOP_FILE:-${XDG_DATA_HOME:-$HOME/.local/share}/applications/llamadrome.desktop}"
LOCAL_APP="$LOCAL_APPIMAGE_DIR/llamadrome.appimage"
LOCAL_ICON="$LOCAL_ICON_DIR/llamadrome.png"
EXPECTED_SHA256="${EXPECTED_SHA256:-}"
SKIP_BUILD=0

usage() {
  cat <<'EOF'
Usage: bun run release -- [options]

Build the Linux AppImage, check its hash, update the local install, and swap
the unpacked Ubuntu install. Bump the version in package.json before a new
release. The build stops if the git tag v<version> already exists.

Options:
  --skip-build              Use the existing release AppImage for the version in package.json.
                            Also needs release/latest-linux.yml and release/linux-unpacked/.
  --expected-sha256 HASH    Fail if the AppImage SHA-256 differs from HASH.
  -h, --help                Show this help.

Environment:
  UBUNTU_TARGET             SSH user and host. Default: kristin@192.168.4.22
  SSHPASS                   Password for sshpass -e. If it is not set, the script uses an SSH key
                            or asks for the password at the terminal.
  EXPECTED_SHA256           Same as --expected-sha256.
  LOCAL_APPIMAGE_DIR        Local install folder. Default: ~/AppImages
  LOCAL_DESKTOP_FILE        Local desktop entry. Default: ~/.local/share/applications/llamadrome.desktop
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    --expected-sha256)
      [[ $# -ge 2 ]] || { echo "Missing value for --expected-sha256" >&2; exit 2; }
      EXPECTED_SHA256="$2"
      shift 2
      ;;
    --expected-sha256=*)
      EXPECTED_SHA256="${1#*=}"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

need() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required command: $1"
}

for cmd in bun openssl sha256sum tar ssh scp stat cmp install; do
  need "$cmd"
done

WORK=""
LOCAL_TMP_FILES=()
LOCAL_CHANGED=0
LOCAL_BACKUP_DIR=""
LOCAL_HAD_APP=0
LOCAL_HAD_ICON=0
LOCAL_HAD_DESKTOP=0

restore_local() {
  if [[ "$LOCAL_HAD_APP" -eq 1 ]]; then
    cp -p "$LOCAL_BACKUP_DIR/app" "$LOCAL_APP"
  else
    rm -f "$LOCAL_APP"
  fi
  if [[ "$LOCAL_HAD_ICON" -eq 1 ]]; then
    cp -p "$LOCAL_BACKUP_DIR/icon" "$LOCAL_ICON"
  else
    rm -f "$LOCAL_ICON"
  fi
  if [[ "$LOCAL_HAD_DESKTOP" -eq 1 ]]; then
    cp -p "$LOCAL_BACKUP_DIR/desktop" "$LOCAL_DESKTOP_FILE"
  else
    rm -f "$LOCAL_DESKTOP_FILE"
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$(dirname "$LOCAL_DESKTOP_FILE")" >/dev/null 2>&1 || true
  fi
}

cleanup() {
  local rc=$?
  set +e
  trap - EXIT
  if [[ $rc -ne 0 && "$LOCAL_CHANGED" -eq 1 && -n "$LOCAL_BACKUP_DIR" && -d "$LOCAL_BACKUP_DIR" ]]; then
    echo "Deploy failed. Restoring the previous local install." >&2
    restore_local
  fi
  if [[ ${#LOCAL_TMP_FILES[@]} -gt 0 ]]; then
    rm -f "${LOCAL_TMP_FILES[@]}"
  fi
  if [[ -n "$WORK" && -d "$WORK" ]]; then
    rm -rf "$WORK"
  fi
  exit "$rc"
}
trap cleanup EXIT

VERSION="$(sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' package.json | head -n 1)"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][0-9A-Za-z]+)*$ ]] || fail "Could not read a valid version from package.json."
APP_REL="release/LlamaDrome-${VERSION}-x86_64.AppImage"
APP="$ROOT/$APP_REL"

SSH_OPTIONS=(-o StrictHostKeyChecking=accept-new -o ConnectTimeout=15)
SSH_PREFIX=()
SCP_PREFIX=()

setup_ssh() {
  if ssh "${SSH_OPTIONS[@]}" -o BatchMode=yes "$UBUNTU_TARGET" true >/dev/null 2>&1; then
    return 0
  fi
  if [[ -z "${SSHPASS:-}" && -t 0 ]]; then
    read -r -s -p "Ubuntu password for ${UBUNTU_TARGET}: " SSHPASS
    printf '\n' >&2
    export SSHPASS
  fi
  if [[ -z "${SSHPASS:-}" ]]; then
    fail "Cannot log in to ${UBUNTU_TARGET}. Set SSHPASS for sshpass, or use an SSH key."
  fi
  need sshpass
  SSH_PREFIX=(sshpass -e)
  SCP_PREFIX=(sshpass -e)
}

remote_ssh() {
  "${SSH_PREFIX[@]}" ssh "${SSH_OPTIONS[@]}" "$UBUNTU_TARGET" "$@"
}

preflight_remote() {
  local out rc
  set +e
  out="$(remote_ssh bash -s <<'REMOTE'
if pgrep -x llamadrome >/dev/null 2>&1; then
  echo RUNNING
  exit 10
fi
echo OK
REMOTE
)"
  rc=$?
  set -e
  if [[ "$out" == *RUNNING* || $rc -eq 10 ]]; then
    fail "LlamaDrome is running on ${UBUNTU_TARGET}. Close LlamaDrome there, then run the release again."
  fi
  if [[ $rc -ne 0 ]]; then
    [[ -n "$out" ]] && printf '%s\n' "$out" >&2
    fail "SSH preflight to ${UBUNTU_TARGET} failed (exit ${rc}). Check the host, login, and network."
  fi
  [[ "$out" == *OK* ]] || fail "Unexpected preflight result from ${UBUNTU_TARGET}."
}

setup_ssh
preflight_remote

if (( SKIP_BUILD )); then
  echo "==> Skipping build; using ${APP_REL}"
else
  if command -v git >/dev/null 2>&1 && git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
    if git -C "$ROOT" rev-parse -q --verify "refs/tags/v${VERSION}" >/dev/null 2>&1; then
      fail "Git tag v${VERSION} already exists. Bump the version in package.json before building a release."
    fi
  fi
  echo "==> Building LlamaDrome ${VERSION}"
  bun run dist
fi
[[ -f "$APP" ]] || fail "Missing ${APP_REL}. Run without --skip-build to build it."
[[ -x "$APP" ]] || fail "${APP_REL} is not executable."

echo "==> Checking the AppImage hash"
YML="$ROOT/release/latest-linux.yml"
[[ -f "$YML" ]] || fail "Missing release/latest-linux.yml from the build."
yml_value() {
  awk -v key="$1" 'index($0, key ": ") == 1 { value = substr($0, length(key) + 3); gsub(/^["'\'']|["'\'']$/, "", value); print value; exit }' "$YML"
}
YML_VERSION="$(yml_value version)"
YML_PATH="$(yml_value path)"
YML_SHA512="$(yml_value sha512)"
YML_SIZE="$(awk '/^[[:space:]]+size: / { print $2; exit }' "$YML")"
APP_FILE="$(basename "$APP")"
APP_SIZE="$(stat -c '%s' "$APP")"
SHA256="$(sha256sum "$APP" | awk '{print $1}')"
SHA512_B64="$(openssl dgst -sha512 -binary "$APP" | openssl base64 -A)"
[[ "$YML_VERSION" == "$VERSION" ]] || fail "latest-linux.yml version ($YML_VERSION) does not match package.json ($VERSION)."
[[ "$YML_PATH" == "$APP_FILE" ]] || fail "latest-linux.yml path ($YML_PATH) does not match $APP_FILE."
[[ "$YML_SIZE" == "$APP_SIZE" ]] || fail "latest-linux.yml size ($YML_SIZE) does not match the AppImage ($APP_SIZE)."
[[ "$YML_SHA512" == "$SHA512_B64" ]] || fail "latest-linux.yml SHA-512 does not match the AppImage."
if [[ -n "$EXPECTED_SHA256" && "${SHA256,,}" != "${EXPECTED_SHA256,,}" ]]; then
  fail "AppImage SHA-256 is $SHA256, not the expected $EXPECTED_SHA256."
fi
echo "    AppImage: ${APP_REL}"
echo "    Size:     ${APP_SIZE} bytes"
echo "    SHA-256:  ${SHA256}"
echo "    Hash check: matches release/latest-linux.yml"

echo "==> Updating the local install"
SRC_ICON="$ROOT/electron/assets/icon.png"
[[ -f "$SRC_ICON" ]] || fail "Missing electron/assets/icon.png."
mkdir -p "$LOCAL_APPIMAGE_DIR" "$LOCAL_ICON_DIR" "$(dirname "$LOCAL_DESKTOP_FILE")"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/llamadrome-release.XXXXXX")"
LOCAL_BACKUP_DIR="$WORK/local-backup"
mkdir -p "$LOCAL_BACKUP_DIR"
if [[ -f "$LOCAL_APP" ]]; then
  cp -p "$LOCAL_APP" "$LOCAL_BACKUP_DIR/app"
  LOCAL_HAD_APP=1
fi
if [[ -f "$LOCAL_ICON" ]]; then
  cp -p "$LOCAL_ICON" "$LOCAL_BACKUP_DIR/icon"
  LOCAL_HAD_ICON=1
fi
if [[ -f "$LOCAL_DESKTOP_FILE" ]]; then
  cp -p "$LOCAL_DESKTOP_FILE" "$LOCAL_BACKUP_DIR/desktop"
  LOCAL_HAD_DESKTOP=1
fi
TMP_APP="$LOCAL_APPIMAGE_DIR/.llamadrome.appimage.new.$$"
LOCAL_TMP_FILES+=("$TMP_APP")
install -m 755 "$APP" "$TMP_APP"
LOCAL_CHANGED=1
mv -f "$TMP_APP" "$LOCAL_APP"
install -m 644 "$SRC_ICON" "$LOCAL_ICON"
cmp -s "$APP" "$LOCAL_APP" || fail "Local AppImage copy does not match the release file."
cmp -s "$SRC_ICON" "$LOCAL_ICON" || fail "Local icon copy does not match electron/assets/icon.png."

TMP_DESKTOP="$LOCAL_DESKTOP_FILE.tmp.$$"
LOCAL_TMP_FILES+=("$TMP_DESKTOP")
cat > "$TMP_DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=LlamaDrome
GenericName=Music Player
Comment=Classic desktop music player for Navidrome
Exec=$LOCAL_APP
TryExec=$LOCAL_APP
Icon=$LOCAL_ICON
Terminal=false
Categories=AudioVideo;Audio;Player;
Keywords=music;player;llamadrome;navidrome;audio;stream;
StartupNotify=true
StartupWMClass=llamadrome
EOF
chmod 644 "$TMP_DESKTOP"
mv -f "$TMP_DESKTOP" "$LOCAL_DESKTOP_FILE"
if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$LOCAL_DESKTOP_FILE"
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$(dirname "$LOCAL_DESKTOP_FILE")" >/dev/null 2>&1 || true
fi
echo "    AppImage: $LOCAL_APP"
echo "    Icon:     $LOCAL_ICON"
echo "    Desktop:  $LOCAL_DESKTOP_FILE"
echo "    SHA-256:  $(sha256sum "$LOCAL_APP" | awk '{print $1}')"

echo "==> Extracting and checking the AppImage"
mkdir -p "$WORK/extract"
if ! (cd "$WORK/extract" && env -u APPDIR -u APPIMAGE -u ARGV0 -u OWD "$APP" --appimage-extract >/dev/null); then
  fail "Could not extract ${APP_REL}. The AppImage runtime is needed to unpack it."
fi
STAGE="$WORK/extract/squashfs-root"
[[ -x "$STAGE/AppRun" ]] || fail "Extracted AppImage has no executable AppRun."
[[ -f "$STAGE/resources/app.asar" ]] || fail "Extracted AppImage has no resources/app.asar."
LINUX_ASAR="$ROOT/release/linux-unpacked/resources/app.asar"
[[ -f "$LINUX_ASAR" ]] || fail "Missing release/linux-unpacked/resources/app.asar. Run without --skip-build to build it."
ASAR_SHA="$(sha256sum "$STAGE/resources/app.asar" | awk '{print $1}')"
LINUX_ASAR_SHA="$(sha256sum "$LINUX_ASAR" | awk '{print $1}')"
[[ "$ASAR_SHA" == "$LINUX_ASAR_SHA" ]] || fail "Extracted app.asar does not match release/linux-unpacked/resources/app.asar."
STAGE_ICON="$STAGE/usr/share/icons/hicolor/512x512/apps/llamadrome.png"
[[ -f "$STAGE_ICON" ]] || fail "Extracted AppImage has no llamadrome.png icon."
ICON_SHA="$(sha256sum "$STAGE_ICON" | awk '{print $1}')"
SRC_ICON_SHA="$(sha256sum "$SRC_ICON" | awk '{print $1}')"
[[ "$ICON_SHA" == "$SRC_ICON_SHA" ]] || fail "AppImage icon does not match electron/assets/icon.png."
META_SHA="$(cd "$STAGE" && find . -mindepth 1 -printf '%P\t%y\t%m\t%l\n' | LC_ALL=C sort | sha256sum | awk '{print $1}')"
HASHES_SHA="$(cd "$STAGE" && find . -type f -printf '%P\0' | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | awk '{print $1}')"
echo "    app.asar SHA-256: $ASAR_SHA (matches linux-unpacked)"
echo "    Hash check: extraction matches the build"

echo "==> Packing the unpacked app"
TARBALL="$WORK/llamadrome-${VERSION}.tar.gz"
tar -czf "$TARBALL" -C "$STAGE" .
TAR_SHA="$(sha256sum "$TARBALL" | awk '{print $1}')"
REMOTE_TAR="/tmp/llamadrome-release-${VERSION}-$$.tar.gz"

echo "==> Uploading to ${UBUNTU_TARGET}"
"${SCP_PREFIX[@]}" scp "${SSH_OPTIONS[@]}" "$TARBALL" "${UBUNTU_TARGET}:${REMOTE_TAR}"

echo "==> Swapping the Ubuntu install"
remote_ssh bash -s -- "$REMOTE_TAR" "$VERSION" "$TAR_SHA" "$ASAR_SHA" "$META_SHA" "$HASHES_SHA" < "$ROOT/scripts/release-remote.sh"

echo "==> Release ${VERSION} deployed"
echo "    Local app: $LOCAL_APP"
echo "    Ubuntu app: ${UBUNTU_TARGET} (~/.local/opt/llamadrome)"
echo "    app.asar SHA-256: $ASAR_SHA"
echo "    AppImage SHA-256: $SHA256"
