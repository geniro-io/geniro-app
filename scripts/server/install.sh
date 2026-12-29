#!/bin/sh
# Installs or updates Geniro without a window as a system service, from the
# archive this file came in. Run it as the user your agents should work as:
#   ./install.sh
# It asks for sudo itself, for /opt/geniro, the `geniro` command and the service.
# The version that ran before is kept until the new one has answered, and is put
# back when the new one does not and has not changed your data yet.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
version=$(cat "$here/VERSION")
root=${GENIRO_INSTALL_ROOT:-}
target="$root/opt/geniro"
unit="$root/etc/systemd/system/geniro.service"
user=$(id -un)

if [ "$(uname -s)" != Linux ]; then
  echo "This installs Geniro on Linux. On a Mac use the app." >&2
  exit 1
fi
if [ "$user" = root ]; then
  echo "Run this as the user your agents should work as, not as root." >&2
  exit 1
fi
if ! "$here/node/bin/node" --version >/dev/null 2>&1; then
  echo "This archive is for $(cat "$here/ARCH"); this machine is $(uname -m)." >&2
  exit 1
fi
for tool in ps git systemctl; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "$tool is missing. Install it first (Ubuntu: sudo apt install procps git systemd)." >&2
    exit 1
  fi
done

config="${XDG_CONFIG_HOME:-$HOME/.config}/geniro"
mkdir -p "$config"
if [ ! -e "$config/server.env" ]; then
  (umask 077 && cp "$here/server.env.example" "$config/server.env")
fi
chmod 600 "$config/server.env"

# Prints the id of the Geniro that answers when it is well, and of version $1 when one is named.
answering() {
  "$target/current/bin/geniro" status --json 2>/dev/null | "$here/node/bin/node" -e '
    let text = "";
    process.stdin.on("data", (chunk) => { text += chunk; }).on("end", () => {
      const { identity, problem } = JSON.parse(text);
      const wanted = process.argv[1];
      if (problem !== null || identity === null || (wanted && identity.version !== wanted)) process.exit(1);
      console.log(identity.geniroId);
    });' "${1:-}" 2>/dev/null
}

# Waits up to two minutes for the service to say it is well.
wait_for() {
  tries=${GENIRO_INSTALL_TRIES:-120}
  while [ "$tries" -gt 0 ]; do
    if answering "${1:-}"; then
      return 0
    fi
    tries=$((tries - 1))
    sleep 1
  done
  return 1
}

previous=
if [ -L "$target/current" ]; then
  previous=$(readlink "$target/current")
fi
own_id=$([ -n "$previous" ] && answering || true)
if ! data_before=$("$here/bin/geniro" data-version 2>/dev/null); then
  data_before=unknown
fi

echo "Installing Geniro $version for $user"
next="$target/$version-$(date +%s)"
sudo mkdir -p "$target"
sudo cp -R "$here" "$next"
sudo chown -R root:root "$next"
if [ -n "$previous" ] && [ -e "$unit" ]; then
  sudo cp "$unit" "$target/service.before"
fi

confirmed=
# However this ends before the new version has answered.
undo() {
  [ -z "$confirmed" ] || return 0
  trap - EXIT
  echo "Geniro $version did not start. What it said: sudo journalctl -u geniro -n 50" >&2
  if [ -z "$previous" ]; then
    exit 1
  fi
  sudo systemctl stop geniro || true
  if ! data_now=$("$here/bin/geniro" data-version 2>/dev/null) || [ "$data_before" = unknown ] || [ "$data_now" != "$data_before" ]; then
    sudo systemctl start geniro || true
    echo "It had already brought your data up to date, so the version before was NOT started on it." >&2
    echo "The new one goes on trying to start. The version before is kept in $previous." >&2
    exit 1
  fi
  sudo ln -sfn "$previous" "$target/current"
  if [ -e "$target/service.before" ]; then
    sudo cp "$target/service.before" "$unit"
  fi
  sudo systemctl daemon-reload
  sudo systemctl start geniro
  if wait_for >/dev/null; then
    echo "Your data was not changed. The version before runs again." >&2
  else
    echo "Your data was not changed. The version before was put back and does not answer yet: geniro status" >&2
  fi
  exit 1
}
trap undo EXIT

sudo ln -sfn "$next" "$target/current"
sudo mkdir -p "$root/usr/local/bin" "$(dirname "$unit")"
sudo ln -sfn "$target/current/bin/geniro" "$root/usr/local/bin/geniro"
sed -e "s|@USER@|$user|g" "$here/geniro.service" | sudo tee "$unit" >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable geniro
sudo systemctl restart geniro

new_id=$(wait_for "$version")
if [ -n "$own_id" ] && [ "$new_id" != "$own_id" ]; then
  echo "It answers as another Geniro than the one that ran here, so it reads other data." >&2
  exit 1
fi
confirmed=yes
"$target/current/bin/geniro" status
for old in "$target"/*; do
  case "$old" in
    "$next" | "$target/current") ;;
    *) sudo rm -rf "$old" ;;
  esac
done
