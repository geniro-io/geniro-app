#!/bin/sh
# Installs or updates Geniro without a window as a system service, from the
# archive this file came in. Run it as the user your agents should work as:
#   ./install.sh
# It asks for sudo itself, for /opt/geniro, the `geniro` command and the service.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
version=$(cat "$here/VERSION")
target=/opt/geniro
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

echo "Installing Geniro $version for $user"
sudo mkdir -p "$target"
sudo rm -rf "$target/$version.new"
sudo cp -R "$here" "$target/$version.new"
sudo chown -R root:root "$target/$version.new"
if [ -d "$target/$version" ]; then
  sudo rm -rf "$target/$version.old"
  sudo mv "$target/$version" "$target/$version.old"
fi
sudo mv "$target/$version.new" "$target/$version"
sudo ln -sfn "$target/$version" "$target/current"
sudo ln -sfn "$target/current/bin/geniro" /usr/local/bin/geniro

sed -e "s|@USER@|$user|g" "$here/geniro.service" |
  sudo tee /etc/systemd/system/geniro.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable geniro
sudo systemctl restart geniro

for _ in $(seq 60); do
  if geniro status >/dev/null 2>&1 && geniro status --json | grep -q '"problem":null'; then
    geniro status
    for old in "$target"/*; do
      case "$old" in
        "$target/$version" | "$target/current") ;;
        *) sudo rm -rf "$old" ;;
      esac
    done
    exit 0
  fi
  sleep 1
done
echo "Geniro did not start. What it said: sudo journalctl -u geniro -n 50" >&2
exit 1
