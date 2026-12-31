#!/bin/sh
# Installs or updates Geniro without a window as a system service, from the
# archive this file came in. Run it as the user your agents should work as:
#   ./install.sh
# It asks for sudo itself, for /opt/geniro, the `geniro` command, the service and
# the packages the machine lacks. Run as root it makes a user `geniro` for the
# agents, without sudo: Claude refuses to work without questions as root.
# The version that ran before is kept until the new one has answered, and is put
# back when the new one does not and has not changed your data yet.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
version=$(cat "$here/VERSION")
root=${GENIRO_INSTALL_ROOT:-}
target="$root/opt/geniro"
unit="$root/etc/systemd/system/geniro.service"
cd /

if [ "$(uname -s)" != Linux ]; then
  echo "This installs Geniro on Linux. On a Mac use the app." >&2
  exit 1
fi
if ! "$here/node/bin/node" --version >/dev/null 2>&1; then
  echo "This archive is for $(cat "$here/ARCH"); this machine is $(uname -m)." >&2
  exit 1
fi

# The user of a service that is here already stays, whoever updates it.
user=$(sed -n 's/^User=//p' "$unit" 2>/dev/null || true)
if [ "$(id -u)" = 0 ]; then
  as_root() { "$@"; }
  user=${user:-geniro}
else
  if ! command -v sudo >/dev/null 2>&1; then
    echo "sudo is missing. Run this as root." >&2
    exit 1
  fi
  as_root() { sudo "$@"; }
  user=${user:-$(id -un)}
fi
if [ "$user" = "$(id -un)" ]; then
  config="${XDG_CONFIG_HOME:-$HOME/.config}/geniro"
  as_user() { "$@"; }
else
  if ! id "$user" >/dev/null 2>&1; then
    echo "Making the user $user for your agents"
    as_root useradd --create-home --shell /bin/bash "$user"
    # No password, and not locked: a locked user is let in by no key either.
    as_root usermod -p '*' "$user"
  fi
  home=$(getent passwd "$user" | cut -d: -f6)
  config="$home/.config/geniro"
  as_user() { as_root runuser -u "$user" -- env -u XDG_CONFIG_HOME -u XDG_DATA_HOME -u XDG_RUNTIME_DIR HOME="$home" "$@"; }
fi

lacks() { ! command -v "$1" >/dev/null 2>&1; }
apt_install() {
  as_root apt-get update -qq &&
    as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends -o DPkg::Lock::Timeout=300 "$@" >/dev/null
}
packages=
if lacks ps; then packages="$packages procps"; fi
if lacks git; then packages="$packages git"; fi
if lacks ssh || lacks ssh-keyscan; then packages="$packages openssh-client"; fi
if [ -n "$packages" ]; then
  if lacks apt-get; then
    echo "Missing here:$packages. Install them and run this again." >&2
    exit 1
  fi
  echo "Installing$packages"
  # shellcheck disable=SC2086 # a list of names
  apt_install $packages
fi
if lacks gh; then
  echo "Installing GitHub CLI"
  if ! apt_install gh; then
    echo "GitHub CLI could not be installed. Private code and pull requests wait for it: sudo apt-get install -y gh" >&2
  fi
fi
if lacks systemctl; then
  echo "This machine has no systemd, and Geniro runs as its service." >&2
  exit 1
fi

# Codex runs commands in a sandbox that Ubuntu stops until its own profile for it is loaded.
let_codex_sandbox() {
  [ "$(cat "$root/proc/sys/kernel/apparmor_restrict_unprivileged_userns" 2>/dev/null)" = 1 ] || return 0
  profile="$root/etc/apparmor.d/bwrap-userns-restrict"
  if [ ! -e "$profile" ]; then
    echo "Allowing the sandbox of Codex"
    apt_install bubblewrap apparmor-profiles &&
      as_root cp "$root/usr/share/apparmor/extra-profiles/bwrap-userns-restrict" "$profile" || return 1
  fi
  # A file on disk says nothing of the kernel; loading a loaded profile replaces it.
  why=$(as_root apparmor_parser -r "$profile" 2>&1) || { echo "$why" >&2; return 1; }
}
if ! let_codex_sandbox; then
  echo "The sandbox of Codex could not be allowed. Codex works here in Auto only." >&2
fi

echo "Installing Geniro $version for $user"
next="$target/$version-$(date +%s)"
as_root mkdir -p "$target"
# Held as long as this runs: a second run would clear away the packages of this one.
exec 9<"$target"
if ! flock -n 9; then
  echo "error: Geniro is being installed here by another run. Try again when it has ended." >&2
  exit 75
fi
as_root cp -R "$here" "$next"
as_root chown -R root:root "$next"
as_root chmod -R a+rX "$next"
# Marks the package as ours; whatever is newer than the mark was put there since.
# Twice: making the mark changes the folder, which may then be the newer of the two.
as_root touch "$next/.package"
as_root touch "$next/.package"

as_user mkdir -p "$config"
if ! as_user test -e "$config/server.env"; then
  as_user cp "$next/server.env.example" "$config/server.env"
fi
as_user chmod 600 "$config/server.env"

# Prints the id of the Geniro that answers when it is well, and of version $1 when one is named.
answering() {
  as_user "$target/current/bin/geniro" status --json 2>/dev/null | "$here/node/bin/node" -e '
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
  until=$(($(date +%s) + 120))
  while [ "$tries" -gt 0 ] && [ "$(date +%s)" -lt "$until" ]; do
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
# How far the data is, by the new version or, where that one does not run at all, by the one before.
data_version() {
  for package in "$next" "$previous"; do
    if [ -n "$package" ] && as_user "$package/bin/geniro" data-version 2>/dev/null; then
      return 0
    fi
  done
  echo unknown
}
data_before=$(data_version)

if [ -n "$previous" ] && [ -e "$unit" ]; then
  as_root cp "$unit" "$target/service.before"
fi

confirmed=
# However this ends before the new version has answered.
undo() {
  [ -z "$confirmed" ] || return 0
  trap - EXIT
  # Goes on to its end without the terminal it may have lost.
  trap '' HUP INT TERM PIPE
  set +e
  echo "Geniro $version did not start. What it said: sudo journalctl -u geniro -n 50" >&2
  if [ -z "$previous" ]; then
    exit 1
  fi
  if ! as_root systemctl stop geniro && as_root systemctl is-active --quiet geniro; then
    echo "The new one could not be stopped and still runs, so the version before was NOT put back. It is kept in $previous." >&2
    exit 1
  fi
  data_now=$(data_version)
  if [ "$data_before" = unknown ] || [ "$data_now" != "$data_before" ]; then
    as_root systemctl start geniro || true
    echo "It had already brought your data up to date, so the version before was NOT started on it." >&2
    echo "The new one goes on trying to start. The version before is kept in $previous." >&2
    exit 1
  fi
  as_root ln -sfn "$previous" "$target/current"
  if [ -e "$target/service.before" ]; then
    as_root cp "$target/service.before" "$unit"
  fi
  as_root systemctl daemon-reload
  as_root systemctl start geniro
  if ! back_id=$(wait_for "$(cat "$previous/VERSION")"); then
    echo "Your data was not changed. The version before was put back and does not answer yet: geniro status" >&2
  elif [ -n "$own_id" ] && [ "$back_id" != "$own_id" ]; then
    echo "The version before was put back, but another Geniro answers than the one that ran here, so it reads other data." >&2
  else
    echo "Your data was not changed. The version before runs again." >&2
  fi
  exit 1
}
# The service itself says when no agent works, and starts none after that. While
# it runs, only its own yes counts as one.
make_way() {
  tries=${GENIRO_INSTALL_TRIES:-300}
  until=$(($(date +%s) + 300))
  while [ "$tries" -gt 0 ] && [ "$(date +%s)" -lt "$until" ]; do
    code=0
    as_user "$target/current/bin/geniro" give-way "$GENIRO_MAKE_WAY" >/dev/null 2>&1 || code=$?
    if [ "$code" = 0 ]; then
      return 0
    fi
    if [ "$code" != 75 ] && ! as_root systemctl is-active --quiet geniro; then
      return 0
    fi
    tries=$((tries - 1))
    sleep 1
  done
  return 1
}
if [ -n "${GENIRO_MAKE_WAY:-}" ] && [ -n "$previous" ] && ! make_way; then
  as_root rm -rf "$next"
  if [ "$code" != 75 ]; then
    echo "error: Geniro on this server did not say whether an agent works, so it was left running and $version was not installed." >&2
    exit 1
  fi
  echo "An agent works here, so Geniro $version was not installed now." >&2
  exit 75
fi

trap undo EXIT
# A plain shell ends on a signal without its EXIT trap.
trap 'exit 1' HUP INT TERM PIPE
as_root ln -sfn "$next" "$target/current"
as_root mkdir -p "$root/usr/local/bin" "$(dirname "$unit")"
as_root ln -sfn "$target/current/bin/geniro" "$root/usr/local/bin/geniro"
sed -e "s|@USER@|$user|g" "$here/geniro.service" | as_root tee "$unit" >/dev/null
as_root systemctl daemon-reload
as_root systemctl enable --quiet geniro
as_root systemctl restart geniro

new_id=$(wait_for "$version")
if [ -n "$own_id" ] && [ "$new_id" != "$own_id" ]; then
  echo "It answers as another Geniro than the one that ran here, so it reads other data." >&2
  exit 1
fi
confirmed=yes

# Its Mac may ask for a newer version from now on. Whoever turned that off finds it off.
state="$root/var/lib/geniro"
as_root mkdir -p "$state/ask"
as_root chown "$user" "$state/ask"
as_root chmod 700 "$state/ask"
for part in service path; do
  if [ "$part" = path ] && [ -e "$root/etc/systemd/system/geniro-update.path" ]; then
    offered=before
  fi
  as_root cp "$here/geniro-update.$part" "$root/etc/systemd/system/geniro-update.$part"
done
as_root systemctl daemon-reload
if [ -z "${offered:-}" ]; then
  as_root systemctl enable --quiet --now geniro-update.path
fi

as_root rm -f "$target/service.before"
for old in "$target"/[0-9]*-[0-9]*; do
  if [ "$old" != "$next" ] && [ -e "$old/.package" ] &&
    added=$(as_root find "$old" -newer "$old/.package" -print -quit) && [ -z "$added" ]; then
    as_root rm -rf "$old"
  fi
done
if [ -n "$previous" ]; then
  as_user "$target/current/bin/geniro" status
  echo "A line for a Mac: geniro connect"
elif ! as_user "$target/current/bin/geniro" connect; then
  echo "Geniro $version is running, without a line for your Mac. Once that is put right: geniro connect" >&2
fi
