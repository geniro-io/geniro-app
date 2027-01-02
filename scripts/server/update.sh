#!/bin/sh
# Brings Geniro on this server to the version its Mac runs. The root service
# geniro-update runs it once the user Geniro works as has asked for one. From
# that user it takes a version and the id of the ask, and nothing else: a newer
# one than runs now, out of Geniro's own releases, checked and put back as when
# it is installed by hand.
set -eu

here=$(cd "$(dirname "$0")" && pwd -P)
root=${GENIRO_INSTALL_ROOT:-}
state="$root/var/lib/geniro"
asked="$state/ask/version"
user=$(sed -n 's/^User=//p' "$root/etc/systemd/system/geniro.service")
runs=$(cat "$here/VERSION")
cd /

# With their rights: the file is theirs, and so is what a link in its place leads to.
as_user() { runuser -u "$user" -- "$@"; }
ask=$(as_user head -c 128 "$asked" 2>/dev/null || true)
as_user rm -f "$asked"

if ! "$here/node/bin/node" -e '
  const parts = (version) =>
    /^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/.exec(version)?.slice(1).map((part) => Number(part ?? Infinity));
  const [ask, current] = process.argv.slice(1);
  const [wanted, runs] = [/^(\S+) [0-9a-f-]{36}$/.exec(ask)?.[1] ?? "", current].map(parts);
  const at = wanted?.findIndex((part, i) => part !== runs?.[i]) ?? -1;
  process.exit(runs !== undefined && at !== -1 && wanted[at] > runs[at] ? 0 : 1);' "$ask" "$runs"; then
  echo "What was asked for is no request for a newer version than $runs. Nothing was done." >&2
  exit 0
fi
wanted=${ask% *}
id=${ask#* }

# Its words end up on the Mac, in one line.
say() {
  problem=$(printf '%s' "$2" | tr -d '"\\' | tr '\n' ' ' | cut -c1-400)
  printf '{"version":"%s","id":"%s","state":"%s","problem":"%s","at":"%s"}\n' \
    "$wanted" "$id" "$1" "$problem" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$state/update.json.new"
  chmod 644 "$state/update.json.new"
  mv -f "$state/update.json.new" "$state/update.json"
}

echo "Updating Geniro from $runs to $wanted"
say running ""
code=0
said=$(GENIRO_MAKE_WAY="$id" GENIRO_VERSION="v$wanted" bash "$here/install-release.sh" 2>&1) || code=$?
printf '%s\n' "$said" >&2
case "$code" in
  0)
    say done ""
    exit 0
    ;;
  75)
    say busy ""
    exit 0
    ;;
esac
why=$(printf '%s\n' "$said" | tr -d '\r' | awk '/^error: |did not start|^Missing here|^It answers as/ { said = 1 } said { sub(/^error: /, ""); print }')
say failed "${why:-What it said: sudo journalctl -u geniro-update -n 50}"
exit 1
