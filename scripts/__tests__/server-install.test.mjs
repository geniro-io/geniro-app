import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';

const SERVER = join(import.meta.dirname, '..', 'server');

/** The shell of a Linux machine: `sudo` runs the command, `systemctl` starts what `current` names. */
const TOOLS = {
  uname: 'if [ "$1" = -m ]; then echo x86_64; else echo Linux; fi',
  id: `case "$1" in
  -u) echo "$MACHINE_UID" ;;
  -un) echo ann ;;
  *) grep -qx "$1" "$MACHINE/users" ;;
esac`,
  useradd: 'for name; do :; done; echo "$name" >> "$MACHINE/users"',
  usermod: ':',
  getent: 'echo "$2:x:1001:1001::$MACHINE/home-of-$2:/bin/bash"',
  runuser: 'echo "$2" >> "$MACHINE/ran-as"; shift 3; exec "$@"',
  'apt-get': `case " $* " in *" gh "*) [ ! -e "$MACHINE/no-gh" ] ;; esac`,
  apparmor_parser: `[ ! -e "$MACHINE/kernel-refuses" ] || { echo "not loaded: no AppArmor" >&2; exit 1; }
echo "$2" >> "$MACHINE/loaded"`,
  chown: ':',
  sleep: ':',
  sudo: 'echo "$1" >> "$MACHINE/sudo"; exec "$@"',
  systemctl: `case "$1" in
  start|restart)
    package=$(readlink "$GENIRO_INSTALL_ROOT/opt/geniro/current")
    echo "$package" > "$MACHINE/running"
    echo "$1 $(cat "$package/VERSION")" >> "$MACHINE/starts"
    grep -q migrates "$package/behaviour" && echo 2 > "$MACHINE/data" || true ;;
  stop) rm -f "$MACHINE/running" ;;
esac`,
};

/** The `geniro` of a package: it speaks for the service that runs, whichever package that came from. */
const GENIRO = `case "$1" in
  data-version) cat "$MACHINE/data" ;;
  connect)
    [ ! -e "$MACHINE/no-way-in" ] || { echo "sshd refuses keys" >&2; exit 1; }
    echo "geniro://line" ;;
  status)
    package=$(cat "$MACHINE/running") || exit 1
    case "$(cat "$package/behaviour")" in
      healthy*) identity="{\\"geniroId\\":\\"mine\\",\\"version\\":\\"$(cat "$package/VERSION")\\"}" ;;
      nameless) identity=null ;;
      stranger) identity="{\\"geniroId\\":\\"other\\",\\"version\\":\\"$(cat "$package/VERSION")\\"}" ;;
      *) exit 1 ;;
    esac
    echo "{\\"identity\\":$identity,\\"problem\\":null}" ;;
esac`;

const machines = [];
afterEach(() => {
  for (const dir of machines.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function program(path, text) {
  writeFileSync(path, `#!/bin/sh\n${text}\n`);
  chmodSync(path, 0o755);
}

function machine() {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-install-'));
  machines.push(dir);
  const tools = join(dir, 'tools');
  mkdirSync(tools);
  for (const [name, text] of Object.entries(TOOLS)) {
    program(join(tools, name), text);
  }
  writeFileSync(join(dir, 'data'), '1\n');
  writeFileSync(join(dir, 'users'), 'ann\n');
  const target = join(dir, 'root', 'opt', 'geniro');
  let system = '/usr/bin:/bin';

  const install = (version, behaviour, { root = false } = {}) => {
    const archive = join(dir, `geniro-server-${version}`);
    mkdirSync(join(archive, 'bin'), { recursive: true });
    mkdirSync(join(archive, 'node', 'bin'), { recursive: true });
    for (const file of ['install.sh', 'server.env.example']) {
      cpSync(join(SERVER, file), join(archive, file));
    }
    writeFileSync(join(archive, 'geniro.service'), `# unit of ${version}\nUser=@USER@\n`);
    writeFileSync(join(archive, 'VERSION'), version);
    writeFileSync(join(archive, 'ARCH'), 'x64');
    writeFileSync(join(archive, 'behaviour'), behaviour);
    program(join(archive, 'node', 'bin', 'node'), `exec '${process.execPath}' "$@"`);
    program(join(archive, 'bin', 'geniro'), GENIRO);
    const { status, stdout, stderr } = spawnSync(join(archive, 'install.sh'), {
      encoding: 'utf8',
      env: {
        PATH: `${tools}:${system}`,
        HOME: dir,
        MACHINE: dir,
        MACHINE_UID: root ? '0' : '1000',
        GENIRO_INSTALL_ROOT: join(dir, 'root'),
        GENIRO_INSTALL_TRIES: '2',
      },
    });
    return { status, said: `${stdout}${stderr}` };
  };
  const current = () =>
    readFileSync(join(readlinkSync(join(target, 'current')), 'VERSION'), 'utf8');
  return {
    install,
    current,
    kept: () => readdirSync(target).filter((name) => /^\d/.test(name)).length,
    unit: () =>
      readFileSync(join(dir, 'root/etc/systemd/system/geniro.service'), 'utf8'),
    runs: () =>
      existsSync(join(dir, 'running'))
        ? readFileSync(join(readFileSync(join(dir, 'running'), 'utf8').trim(), 'VERSION'), 'utf8')
        : null,
    read: (file) => readFileSync(join(dir, file), 'utf8'),
    /** Without `gh`, whatever the computer of this test has, and none to be had. */
    offerNoGh: () => {
      writeFileSync(join(dir, 'no-gh'), '');
      system = join(dir, 'system');
      mkdirSync(system);
      for (const name of new Set(['/usr/bin', '/bin'].flatMap((folder) => readdirSync(folder)))) {
        if (name !== 'gh') {
          symlinkSync(existsSync(join('/usr/bin', name)) ? join('/usr/bin', name) : join('/bin', name), join(system, name));
        }
      }
    },
    refuseKeys: () => writeFileSync(join(dir, 'no-way-in'), ''),
    /** An Ubuntu that stops the sandbox until a profile for it is loaded. */
    restrictSandbox: () => {
      const at = (path) => join(dir, 'root', path);
      for (const folder of ['proc/sys/kernel', 'etc/apparmor.d', 'usr/share/apparmor/extra-profiles']) {
        mkdirSync(at(folder), { recursive: true });
      }
      writeFileSync(at('proc/sys/kernel/apparmor_restrict_unprivileged_userns'), '1\n');
      writeFileSync(at('usr/share/apparmor/extra-profiles/bwrap-userns-restrict'), 'profile bwrap {}\n');
    },
    refuseLoading: (refuses) =>
      refuses
        ? writeFileSync(join(dir, 'kernel-refuses'), '')
        : rmSync(join(dir, 'kernel-refuses'), { force: true }),
    loaded: () =>
      existsSync(join(dir, 'loaded'))
        ? readFileSync(join(dir, 'loaded'), 'utf8').trim().split('\n')
        : [],
    starts: () => readFileSync(join(dir, 'starts'), 'utf8').trim().split('\n'),
  };
}

describe('installing Geniro on a server', () => {
  it('has the syntax of the plain shell', () => {
    execFileSync('sh', ['-n', join(SERVER, 'install.sh')]);
  });

  it('replaces the version before only once the new one has answered as itself', () => {
    const box = machine();
    assert.equal(box.install('1.0.0', 'healthy').status, 0);
    const { status, said } = box.install('2.0.0', 'healthy-migrates');

    assert.equal(status, 0, said);
    assert.equal(box.current(), '2.0.0');
    assert.equal(box.kept(), 1);
  });

  for (const behaviour of ['sick', 'nameless', 'stranger']) {
    it(`puts the version before back when the new one is ${behaviour} and changed no data`, () => {
      const box = machine();
      box.install('1.0.0', 'healthy');
      const { status, said } = box.install('2.0.0', behaviour);

      assert.equal(status, 1);
      assert.match(said, /The version before runs again/);
      assert.equal(box.current(), '1.0.0');
      assert.match(box.unit(), /unit of 1\.0\.0/);
      assert.equal(box.runs(), '1.0.0');
    });
  }

  it('never starts the version before on data the new one has changed, and keeps it', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    const { status, said } = box.install('2.0.0', 'sick-migrates');

    assert.equal(status, 1);
    assert.match(said, /NOT started on it/);
    assert.equal(box.current(), '2.0.0');
    assert.equal(box.kept(), 2);
    assert.deepEqual(
      box.starts().filter((line) => line.endsWith('1.0.0')),
      ['restart 1.0.0'],
    );
  });

  it('ends a first install with the line for the Mac, and an update without one', () => {
    const box = machine();
    assert.match(box.install('1.0.0', 'healthy').said, /geniro:\/\/line/);
    const { status, said } = box.install('2.0.0', 'healthy');
    assert.equal(status, 0, said);
    assert.doesNotMatch(said, /geniro:\/\/line/);
  });

  it('is installed all the same where no line can be made', () => {
    const box = machine();
    box.refuseKeys();
    const { status, said } = box.install('1.0.0', 'healthy');
    assert.equal(status, 0, said);
    assert.equal(box.runs(), '1.0.0');
    assert.match(said, /sshd refuses keys/);
  });

  it('is installed all the same where the system has no GitHub CLI, and says what waits for it', () => {
    const box = machine();
    box.offerNoGh();
    const { status, said } = box.install('1.0.0', 'healthy');
    assert.equal(status, 0, said);
    assert.match(said, /GitHub CLI could not be installed/);
    assert.equal(box.runs(), '1.0.0');
  });

  it('gives the agents a user of their own when root installs it, and never runs as root', () => {
    const box = machine();
    const { status, said } = box.install('1.0.0', 'healthy', { root: true });
    assert.equal(status, 0, said);
    assert.match(box.unit(), /^User=geniro$/m);
    assert.equal(box.read('users'), 'ann\ngeniro\n');
    assert.deepEqual([...new Set(box.read('ran-as').trim().split('\n'))], ['geniro']);
    assert.ok(box.read('home-of-geniro/.config/geniro/server.env'));
  });

  it('keeps the user of the service when root updates it', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    const { status, said } = box.install('2.0.0', 'healthy', { root: true });
    assert.equal(status, 0, said);
    assert.match(box.unit(), /^User=ann$/m);
    assert.equal(box.read('users'), 'ann\n');
  });

  it('loads the profile of the sandbox when it is run again after the kernel refused it', () => {
    const box = machine();
    box.restrictSandbox();
    box.refuseLoading(true);
    const first = box.install('1.0.0', 'healthy');
    assert.equal(first.status, 0, first.said);
    assert.match(first.said, /sandbox of Codex could not be allowed/);
    assert.deepEqual(box.loaded(), []);

    box.refuseLoading(false);
    const again = box.install('1.0.0', 'healthy');

    assert.equal(again.status, 0, again.said);
    assert.doesNotMatch(again.said, /could not be allowed/);
    assert.match(box.loaded().join(), /etc\/apparmor\.d\/bwrap-userns-restrict$/);
  });

  it('does not call a first install done when nothing answers', () => {
    const { status, said } = machine().install('1.0.0', 'sick');

    assert.equal(status, 1);
    assert.match(said, /did not start/);
  });
});
