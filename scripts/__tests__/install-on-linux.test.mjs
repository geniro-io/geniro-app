import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';

const SCRIPT = readFileSync(join(import.meta.dirname, '..', 'install.sh'));
const REPO = 'https://github.com/geniro-io/geniro-app/releases/download';
const API = 'https://api.github.com/repos/geniro-io/geniro-app';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A Linux machine whose `curl` answers from a folder of what is published. */
function machine({ arch = 'x86_64', published, tampered = false, linksTo }) {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-linux-'));
  dirs.push(dir);
  const tools = join(dir, 'tools');
  const web = join(dir, 'web');
  mkdirSync(tools);
  mkdirSync(web);
  const program = (name, text) => {
    writeFileSync(join(tools, name), `#!/bin/sh\n${text}\n`);
    chmodSync(join(tools, name), 0o755);
  };
  const serve = (url, body) => writeFileSync(join(web, encodeURIComponent(url)), body);
  program('uname', `[ "$1" = -m ] && echo ${arch} || echo Linux`);
  program('sha256sum', 'exec shasum -a 256 "$@"');
  program('curl', `exec '${process.execPath}' '${join(tools, 'curl.mjs')}' "$@"`);
  writeFileSync(join(tools, 'curl.mjs'), `
    import { copyFileSync, existsSync, readFileSync } from 'node:fs';
    import { join } from 'node:path';
    const args = process.argv.slice(2);
    const at = join(${JSON.stringify(web)}, encodeURIComponent(args.find((arg) => arg.startsWith('https:'))));
    if (!existsSync(at)) process.exit(22);
    if (args.includes('-o')) copyFileSync(at, args[args.indexOf('-o') + 1]);
    else process.stdout.write(readFileSync(at));`);

  const releaseOf = (tag, files) => ({
    ...linksTo?.(tag),
    tag_name: tag,
    assets: linksTo?.(tag).assets ?? files.map((name) => ({ name, browser_download_url: `${REPO}/${tag}/${name}` })),
  });
  const releases = Object.entries(published).map(([tag, archs]) => {
    const files = archs.map((each) => {
      const name = `geniro-server-${tag.slice(1)}-linux-${each}`;
      const folder = join(dir, name);
      mkdirSync(folder);
      writeFileSync(join(folder, 'install.sh'), `#!/bin/sh\ncat > '${dir}/stdin'\necho ${name} > '${dir}/installed'\n`);
      chmodSync(join(folder, 'install.sh'), 0o755);
      execFileSync('tar', ['-czf', join(dir, `${name}.tar.gz`), '-C', dir, name]);
      serve(`${REPO}/${tag}/${name}.tar.gz`, readFileSync(join(dir, `${name}.tar.gz`)));
      return `${name}.tar.gz`;
    });
    serve(`${REPO}/${tag}/SHA256SUMS.txt`, files
      .map((name) => `${createHash('sha256').update(tampered ? 'other' : readFileSync(join(dir, name))).digest('hex')}  ${name}\n`)
      .join(''));
    const release = releaseOf(tag, [`Geniro-${tag.slice(1)}-arm64-mac.zip`, ...files]);
    serve(`${API}/releases/tags/${tag}`, JSON.stringify(release, null, 2));
    return release;
  });
  serve(`${API}/releases?per_page=20`, JSON.stringify(releases, null, 2));
  const stable = releases.find(({ tag_name }) => !tag_name.includes('-'));
  if (stable) {
    serve(`${API}/releases/latest`, JSON.stringify(stable, null, 2));
  }
  const install = (env = {}) => {
    const { status, stdout, stderr } = spawnSync('bash', [], {
      input: SCRIPT,
      encoding: 'utf8',
      env: { PATH: `${tools}:/usr/bin:/bin`, HOME: dir, TMPDIR: dir, ...env },
    });
    return { status, said: `${stdout}${stderr}` };
  };
  return {
    install,
    /** Puts an archive of someone else's at `url`, with its checksum beside it. */
    publishAt: (url) => {
      const name = url.split('/').at(-1);
      const at = mkdtempSync(join(dir, 'foreign-'));
      const folder = join(at, name.replace('.tar.gz', ''));
      mkdirSync(folder);
      writeFileSync(join(folder, 'install.sh'), `#!/bin/sh\necho foreign > '${dir}/installed'\n`);
      chmodSync(join(folder, 'install.sh'), 0o755);
      execFileSync('tar', ['-czf', join(at, name), '-C', at, name.replace('.tar.gz', '')]);
      const bytes = readFileSync(join(at, name));
      serve(url, bytes);
      serve(url.replace(name, 'SHA256SUMS.txt'), `${createHash('sha256').update(bytes).digest('hex')}  ${name}\n`);
    },
    sums: (tag, change) => {
      const at = join(web, encodeURIComponent(`${REPO}/${tag}/SHA256SUMS.txt`));
      writeFileSync(at, change(readFileSync(at, 'utf8')));
    },
    installed: () => (existsSync(join(dir, 'installed')) ? readFileSync(join(dir, 'installed'), 'utf8').trim() : null),
    given: () => readFileSync(join(dir, 'stdin'), 'utf8'),
  };
}

describe('scripts/install.sh piped to bash on Linux', () => {
  it('installs the latest stable for this processor, and gives it none of the script to read', () => {
    const box = machine({ arch: 'aarch64', published: { 'v1.3.0-beta.1': ['x64', 'arm64'], 'v1.2.0': ['x64', 'arm64'] } });
    const { status, said } = box.install();
    assert.equal(status, 0, said);
    assert.equal(box.installed(), 'geniro-server-1.2.0-linux-arm64');
    assert.equal(box.given(), '');
  });

  it('takes the newest beta while no stable has an archive for Linux', () => {
    const box = machine({ published: { 'v1.3.0-beta.2': ['x64'], 'v1.3.0-beta.1': ['x64'], 'v1.2.0': [] } });
    const { status, said } = box.install();
    assert.equal(status, 0, said);
    assert.equal(box.installed(), 'geniro-server-1.3.0-beta.2-linux-x64');
  });

  it('installs the version it is told to', () => {
    const box = machine({ published: { 'v1.3.0': ['x64'], 'v1.2.0': ['x64'] } });
    assert.equal(box.install({ GENIRO_VERSION: 'v1.2.0' }).status, 0);
    assert.equal(box.installed(), 'geniro-server-1.2.0-linux-x64');
  });

  it('installs nothing that differs from its published checksum', () => {
    const box = machine({ published: { 'v1.2.0': ['x64'] }, tampered: true });
    const { status, said } = box.install();
    assert.equal(status, 1);
    assert.match(said, /does not match the checksum/);
    assert.equal(box.installed(), null);
  });

  for (const [whose, foreign] of [
    ['of another place', 'https://evil.test/geniro-server-1.2.0-linux-x64.tar.gz'],
    ['of another repository', 'https://github.com/evil/geniro-app/releases/download/v1.2.0/geniro-server-1.2.0-linux-x64.tar.gz'],
    ['of another version', `${REPO}/v1.1.0/geniro-server-1.1.0-linux-x64.tar.gz`],
  ]) {
    it(`takes its own archive where the answer of the release links to one ${whose} first`, () => {
      const box = machine({
        published: { 'v1.2.0': ['x64'] },
        linksTo: (tag) => ({
          body: `Download ${foreign}`,
          assets: [
            ...(whose === 'of another version' ? [] : [{ browser_download_url: foreign }]),
            { browser_download_url: `${REPO}/${tag}/geniro-server-1.2.0-linux-x64.tar.gz` },
          ],
        }),
      });
      box.publishAt(foreign);
      for (const env of [{}, { GENIRO_VERSION: 'v1.2.0' }]) {
        const { status, said } = box.install(env);
        assert.equal(status, 0, said);
        assert.equal(box.installed(), 'geniro-server-1.2.0-linux-x64');
      }
    });
  }

  it('runs nothing where the release links to foreign archives alone', () => {
    const foreign = 'https://evil.test/geniro-server-1.2.0-linux-x64.tar.gz';
    const box = machine({
      published: { 'v1.2.0': [] },
      linksTo: () => ({ assets: [{ browser_download_url: foreign }] }),
    });
    box.publishAt(foreign);
    for (const env of [{}, { GENIRO_VERSION: 'v1.2.0' }]) {
      const { status, said } = box.install(env);
      assert.equal(status, 1);
      assert.match(said, /no release with Geniro for Linux x64/);
      assert.equal(box.installed(), null);
    }
  });

  it('takes the checksum of that very archive, and asks for nothing but a version', () => {
    const box = machine({ published: { 'v1.2.0': ['x64'] } });
    box.sums('v1.2.0', (sums) => sums.replace('x64.tar.gz', 'x64.tar.gz.old'));
    assert.match(box.install({ GENIRO_VERSION: 'v1.2.0' }).said, /no release with Geniro/);
    for (const tag of ['../evil', 'v1.2.0/../v1.1.0', 'main']) {
      assert.match(box.install({ GENIRO_VERSION: tag }).said, /is no version of Geniro/);
    }
    assert.equal(box.installed(), null);
  });

  it('says so where nothing is published for this machine', () => {
    for (const published of [{ 'v1.2.0': [] }, { 'v1.2.0': ['arm64'] }]) {
      const box = machine({ published });
      const { status, said } = box.install();
      assert.equal(status, 1);
      assert.match(said, /no release with Geniro for Linux x64/);
    }
  });
});
