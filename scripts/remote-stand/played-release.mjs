import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/** What the release's page and its files answer, for the `curl` of that server alone. `there` is its root. */
export async function publish(there, archive) {
  const file = basename(archive);
  const tag = `v${/^geniro-server-(.+)-linux-/.exec(file)[1]}`;
  const bytes = readFileSync(archive);
  const url = `https://github.com/geniro-io/geniro-app/releases/download/${tag}/${file}`;
  await playDownloads(there);
  await there(`cat > /srv/release/${file}`, bytes);
  await there(
    'cat > /srv/release/SHA256SUMS.txt',
    `${createHash('sha256').update(bytes).digest('hex')}  ${file}\n`,
  );
  await there(
    'cat > /srv/release/latest',
    JSON.stringify({ assets: [{ browser_download_url: url }] }),
  );
}

/** `curl` answers from a folder, an archive only once `/srv/release/hold` is gone. */
export async function playDownloads(there) {
  await there(
    'mkdir -p /srv/release && cat > /usr/local/bin/curl && chmod 755 /usr/local/bin/curl',
    `#!/bin/bash
for arg; do case "$arg" in https://*) url="$arg" ;; esac; done
out=/dev/stdout
while [ $# -gt 0 ]; do [ "$1" != -o ] || out="$2"; shift; done
while [ -e /srv/release/hold ]; do sleep 1; done
exec cat "/srv/release/\${url##*/}" > "$out"
`,
  );
}

/** Publishes the installed Geniro once more as `version`; `isBroken` one never starts. */
export async function publishAs(
  there,
  archive,
  version,
  { isBroken = false } = {},
) {
  const name = basename(archive, '.tar.gz').replace(
    /server-.+-linux/,
    `server-${version}-linux`,
  );
  await there(
    `set -e
name=${name}
rm -rf /srv/pack && mkdir -p "/srv/pack/$name"
cp -R /opt/geniro/current/. "/srv/pack/$name"
cd "/srv/pack/$name"
sed -i "s/$(sed 's/[.]/[.]/g' VERSION)/${version}/g" ui/out/server/index.js
grep -q '${version}' ui/out/server/index.js
printf %s '${version}' > VERSION
${isBroken ? "printf '#!/bin/sh\\nexit 1\\n' > bin/geniro" : ':'}
cd /srv/pack && tar -czf "/srv/release/$name.tar.gz" "$name"
cd /srv/release && sha256sum "$name.tar.gz" >> SHA256SUMS.txt`,
  );
}
