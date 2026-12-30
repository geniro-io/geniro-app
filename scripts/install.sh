#!/usr/bin/env bash
#
# Geniro installer: the app on a Mac without Homebrew, and Geniro without a
# window on a Linux server.
#
# On a server, as the user your agents should work as:
#
#   curl -fsSL https://raw.githubusercontent.com/geniro-io/geniro-app/main/scripts/install.sh | bash
#
# It installs the service and prints the line to paste into Geniro on your Mac.
#
# On a Mac download it, then run (inspect it first if you like — don't pipe a remote script
# straight into a shell):
#
#   curl -fsSL https://raw.githubusercontent.com/geniro-io/geniro-app/main/scripts/install.sh -o /tmp/geniro-install.sh
#   bash /tmp/geniro-install.sh
#
# Downloads the latest macOS release .zip and installs Geniro.app into
# /Applications. curl does NOT set the com.apple.quarantine attribute, so the
# app launches without a Gatekeeper prompt — it is signed, but not notarized,
# so no Apple Developer ID is needed. Re-run this script to update. Override
# the version with
# GENIRO_VERSION=v1.2.3, or the install dir with GENIRO_DEST=/path.
set -euo pipefail

REPO="geniro-io/geniro-app"
APP_NAME="Geniro.app"
DEST="${GENIRO_DEST:-/Applications}"

# The tag of the newest release in $2 whose archive for $1 is where Geniro publishes it.
linux_tag() {
  local published="https://github\.com/${REPO}/releases/download/"
  curl -fsSL "https://api.github.com/repos/${REPO}/$2" \
    | grep -oE "\"browser_download_url\": *\"${published}v[^/\"]+/geniro-server-[^/\"]+-linux-$1\.tar\.gz\"" \
    | sed -E "s#.*${published}([^/]+)/.*#\1#" \
    | head -n1
}

install_on_linux() {
  local arch tag asset from tmp sum
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *)
      echo "error: Geniro is built for x86-64 and arm64; this machine is $(uname -m)." >&2
      exit 1
      ;;
  esac
  if [[ -n "${GENIRO_VERSION:-}" ]]; then
    tag="$GENIRO_VERSION"
  else
    tag="$(linux_tag "$arch" releases/latest || true)"
    [[ -n "$tag" ]] || tag="$(linux_tag "$arch" 'releases?per_page=20' || true)"
  fi
  if [[ -n "$tag" && ! "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-beta\.[0-9]+)?$ ]]; then
    echo "error: ${tag} is no version of Geniro, so nothing was downloaded." >&2
    exit 1
  fi
  # Built from the version and the processor alone, never taken from an answer.
  asset="geniro-server-${tag#v}-linux-${arch}.tar.gz"
  from="https://github.com/${REPO}/releases/download/${tag}"
  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064 # the folder is known now and local then
  trap "rm -rf '$tmp'" EXIT
  if [[ -z "$tag" ]] || ! curl -fsSL "$from/SHA256SUMS.txt" -o "$tmp/SHA256SUMS.txt" \
    || ! sum="$(awk -v asset="$asset" '$2 == asset { print $1; found++ } END { exit found != 1 }' "$tmp/SHA256SUMS.txt")"; then
    echo "error: no release with Geniro for Linux ${arch} was found${GENIRO_VERSION:+ at ${GENIRO_VERSION}}." >&2
    if [[ -n "${GENIRO_VERSION:-}" ]]; then
      echo "Only the newest betas stay published: update Geniro on your Mac and copy its command again." >&2
    fi
    exit 1
  fi
  echo "Downloading $from/$asset"
  curl -fSL --progress-bar "$from/$asset" -o "$tmp/$asset"
  if ! (cd "$tmp" && echo "$sum  $asset" | sha256sum -c - >/dev/null); then
    echo "error: $asset does not match the checksum published with it, so it was not installed." >&2
    exit 1
  fi
  tar -xzf "$tmp/$asset" -C "$tmp"
  # Its stdin may be this very script on its way from curl.
  "$tmp/${asset%.tar.gz}/install.sh" </dev/null
}

if [[ "$(uname -s)" == "Linux" ]]; then
  install_on_linux
  exit
fi
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "error: Geniro runs on macOS and Linux." >&2
  exit 1
fi
if [[ "$(uname -m)" != "arm64" ]]; then
  echo "error: only Apple Silicon (arm64) builds are published." >&2
  exit 1
fi

if [[ -n "${GENIRO_VERSION:-}" ]]; then
  api="https://api.github.com/repos/${REPO}/releases/tags/${GENIRO_VERSION}"
else
  api="https://api.github.com/repos/${REPO}/releases/latest"
fi

echo "Resolving the latest Geniro release…"
release_json="$(curl -fsSL "$api")"
# Pick the macOS zip asset (electron-updater/Squirrel names it *-mac.zip).
url="$(printf '%s' "$release_json" \
  | grep -oE '"browser_download_url"[[:space:]]*:[[:space:]]*"[^"]*-mac\.zip"' \
  | head -n1 \
  | sed -E 's/.*"(https:[^"]+)"/\1/')"
sums_url="$(printf '%s' "$release_json" \
  | grep -oE '"browser_download_url"[[:space:]]*:[[:space:]]*"[^"]*SHA256SUMS\.txt"' \
  | head -n1 \
  | sed -E 's/.*"(https:[^"]+)"/\1/')"

if [[ -z "$url" ]]; then
  echo "error: no macOS .zip asset found on the release (has CI published it yet?)." >&2
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

asset="${url##*/}"
echo "Downloading $url"
curl -fSL "$url" -o "$tmp/$asset"

# The app is not notarized, so Gatekeeper verifies nothing —
# the published checksum is the only integrity check between the release and
# an executing app. Verify BEFORE unpacking/stripping quarantine; a release
# without the asset (pre-checksum versions) degrades to TLS-only with a
# warning, but a mismatch is always fatal.
if [[ -n "$sums_url" ]]; then
  curl -fsSL "$sums_url" -o "$tmp/SHA256SUMS.txt"
  if ! (cd "$tmp" && grep -F "  $asset" SHA256SUMS.txt | shasum -a 256 -c -); then
    echo "error: checksum verification FAILED for $asset — refusing to install a tampered or corrupted download." >&2
    exit 1
  fi
else
  echo "warning: this release publishes no SHA256SUMS.txt; proceeding on TLS integrity alone." >&2
fi

echo "Unpacking…"
ditto -x -k "$tmp/$asset" "$tmp/extracted"
if [[ ! -d "$tmp/extracted/$APP_NAME" ]]; then
  echo "error: $APP_NAME not found inside the downloaded archive." >&2
  exit 1
fi

if [[ -d "$DEST/$APP_NAME" ]]; then
  echo "Replacing the existing $APP_NAME…"
  rm -rf "$DEST/$APP_NAME"
fi
mkdir -p "$DEST"
mv "$tmp/extracted/$APP_NAME" "$DEST/"

# Belt-and-suspenders: strip quarantine if anything set it (there is no
# notarization ticket, so a quarantined copy would be blocked by Gatekeeper).
xattr -dr com.apple.quarantine "$DEST/$APP_NAME" 2>/dev/null || true

echo
echo "Installed: $DEST/$APP_NAME"
echo "Launch it from Applications, or run: open \"$DEST/$APP_NAME\""
echo "It updates itself from GitHub Releases — you should not need this script again."
echo "(If it ever cannot: re-run this script, or brew upgrade --cask geniro.)"
