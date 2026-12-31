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
import { dirname, join } from 'node:path';
import { afterEach, describe, it } from 'node:test';

const SERVER = join(import.meta.dirname, '..', 'server');
/** The `sh` of the servers, which ends on a signal differently from the one of a Mac. */
const PLAIN_SHELL = existsSync('/bin/dash') ? '/bin/dash' : '/bin/sh';

/** The shell of a Linux machine: `sudo` runs the command, `systemctl` starts what `current` names. */
const TOOLS = {
  uname: 'if [ "$1" = -m ]; then echo x86_64; else echo Linux; fi',
  id: `case "$1" in
  -u) echo "$MACHINE_UID" ;;
  -un) [ "$MACHINE_UID" = 0 ] && echo root || echo "$LOGIN" ;;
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
  flock: '[ ! -e "$MACHINE/locked" ]',
  sleep: `[ -e "$MACHINE/cut-off" ] || exit 0
[ ! -e "$MACHINE/running" ] || [ "$(cat "$MACHINE/cut-off")" = "$(cat "$(cat "$MACHINE/running")/VERSION")" ] || exit 0
rm "$MACHINE/cut-off"
for shell in "$PPID" $(ps -o ppid= -p "$PPID"); do
  case "$(ps -o command= -p "$shell")" in *install.sh*) kill -HUP "$shell" ;; esac
done`,
  sudo: 'echo "$1" >> "$MACHINE/sudo"; exec "$@"',
  systemctl: `case "$1" in
  start|restart)
    [ "$1" = restart ] || [ ! -e "$MACHINE/running" ] || exit 0
    package=$(readlink "$GENIRO_INSTALL_ROOT/opt/geniro/current")
    [ "$1" != start ] || [ ! -e "$MACHINE/comes-back-else" ] || echo stranger > "$package/behaviour"
    echo "$package" > "$MACHINE/running"
    echo "$1 $(cat "$package/VERSION")" >> "$MACHINE/starts"
    grep -q migrates "$package/behaviour" && echo 2 > "$MACHINE/data" || true ;;
  stop) [ ! -e "$MACHINE/unstoppable" ] || exit 1; rm -f "$MACHINE/running"; [ ! -e "$MACHINE/stop-complains" ] ;;
  is-active) [ -e "$MACHINE/running" ] ;;
  enable) echo "$*" >> "$MACHINE/enabled" ;;
esac`,
};

/** The `geniro` of a package: it speaks for the service that runs, whichever package that came from. */
const GENIRO = `[ "$(cat "$(dirname "$0")/../behaviour")" != dead ] || exit 1
case "$1" in
  data-version) cat "$MACHINE/data" ;;
  give-way)
    [ ! -e "$MACHINE/mute" ] || { echo "Geniro does not answer" >&2; exit 1; }
    left=$(cat "$MACHINE/turns" 2>/dev/null || echo 0)
    [ "$left" = 0 ] || { echo $((left - 1)) > "$MACHINE/turns"; exit 75; }
    echo "$2" >> "$MACHINE/gave-way-for"
    echo "gave way $(cat "$(dirname "$0")/../VERSION")" >> "$MACHINE/starts" ;;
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

/** The id the service gives an ask for an update. */
const ASK = '0f9c1f6e-3b1a-4d0e-9c4e-5a7d2b8c6e10';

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

  const env = (root, login = 'ann') => ({
    LOGIN: login,
    PATH: `${tools}:${system}`,
    HOME: dir,
    MACHINE: dir,
    MACHINE_UID: root ? '0' : '1000',
    GENIRO_INSTALL_ROOT: join(dir, 'root'),
    GENIRO_INSTALL_TRIES: '2',
  });
  /** An archive as it is unpacked; `install-release.sh` finds the ones packed here. */
  const pack = (version, behaviour) => {
    const archive = join(dir, `geniro-server-${version}`);
    mkdirSync(join(archive, 'bin'), { recursive: true });
    mkdirSync(join(archive, 'node', 'bin'), { recursive: true });
    for (const file of [
      'install.sh',
      'update.sh',
      'geniro-update.service',
      'geniro-update.path',
      'server.env.example',
    ]) {
      cpSync(join(SERVER, file), join(archive, file));
    }
    writeFileSync(
      join(archive, 'geniro.service'),
      `# unit of ${version}\nUser=@USER@\n`,
    );
    writeFileSync(join(archive, 'VERSION'), version);
    writeFileSync(join(archive, 'ARCH'), 'x64');
    writeFileSync(join(archive, 'behaviour'), behaviour);
    program(
      join(archive, 'node', 'bin', 'node'),
      `exec '${process.execPath}' "$@"`,
    );
    program(join(archive, 'bin', 'geniro'), GENIRO);
    program(
      join(archive, 'install-release.sh'),
      `echo "$GENIRO_VERSION" >> "$MACHINE/fetched"
next="$MACHINE/geniro-server-\${GENIRO_VERSION#v}"
[ -d "$next" ] || { echo "error: no release \\"$GENIRO_VERSION\\" was found." >&2; exit 1; }
exec "$next/install.sh"`,
    );
    return archive;
  };
  const install = (version, behaviour, { root = false, login } = {}) => {
    const { status, stdout, stderr } = spawnSync(
      PLAIN_SHELL,
      [join(pack(version, behaviour), 'install.sh')],
      {
        encoding: 'utf8',
        env: env(root, login),
      },
    );
    return { status, said: `${stdout}${stderr}` };
  };
  const state = join(dir, 'root/var/lib/geniro');
  /** What the root service does once the service of the user asks for `version`. */
  const update = (version, id = ASK) => {
    writeFileSync(
      join(state, 'ask/version'),
      id === null ? version : `${version} ${id}`,
    );
    const { status, stderr } = spawnSync(join(target, 'current/update.sh'), {
      encoding: 'utf8',
      env: env(true),
    });
    return {
      status,
      said: stderr,
      answer: existsSync(join(state, 'update.json'))
        ? JSON.parse(readFileSync(join(state, 'update.json'), 'utf8'))
        : null,
    };
  };
  const current = () =>
    readFileSync(
      join(readlinkSync(join(target, 'current')), 'VERSION'),
      'utf8',
    );
  return {
    pack,
    install,
    update,
    isAsked: () => existsSync(join(state, 'ask/version')),
    fetched: () =>
      existsSync(join(dir, 'fetched'))
        ? readFileSync(join(dir, 'fetched'), 'utf8').trim().split('\n')
        : [],
    current,
    kept: () => readdirSync(target).filter((name) => /^\d/.test(name)).length,
    unit: () =>
      readFileSync(join(dir, 'root/etc/systemd/system/geniro.service'), 'utf8'),
    runs: () =>
      existsSync(join(dir, 'running'))
        ? readFileSync(
            join(readFileSync(join(dir, 'running'), 'utf8').trim(), 'VERSION'),
            'utf8',
          )
        : null,
    read: (file) => readFileSync(join(dir, file), 'utf8'),
    /** Without `gh`, whatever the computer of this test has, and none to be had. */
    offerNoGh: () => {
      writeFileSync(join(dir, 'no-gh'), '');
      system = join(dir, 'system');
      mkdirSync(system);
      for (const name of new Set(
        ['/usr/bin', '/bin'].flatMap((folder) => readdirSync(folder)),
      )) {
        if (name !== 'gh') {
          symlinkSync(
            existsSync(join('/usr/bin', name))
              ? join('/usr/bin', name)
              : join('/bin', name),
            join(system, name),
          );
        }
      }
    },
    /** An agent works for the next `asks` times the service is asked to make way. */
    work: (asks) => writeFileSync(join(dir, 'turns'), String(asks)),
    /** Another run of the installer is at work there. */
    lock: () => writeFileSync(join(dir, 'locked'), ''),
    /** The terminal goes while the installer waits and this version runs. */
    cutOff: (version) => writeFileSync(join(dir, 'cut-off'), version),
    /** The service that runs does not stop when it is told to. */
    refuseToStop: () => writeFileSync(join(dir, 'unstoppable'), ''),
    /** It stops, and `systemctl` says it failed all the same. */
    complainOnStop: () => writeFileSync(join(dir, 'stop-complains'), ''),
    /** The version put back reads other data than it did. */
    comeBackAsAnother: () => writeFileSync(join(dir, 'comes-back-else'), ''),
    /** Something of the owner's own in the folder of the program. */
    put: (name) => {
      mkdirSync(dirname(join(target, name)), { recursive: true });
      writeFileSync(join(target, name), '');
    },
    /** Something of the owner's own inside the package that runs. */
    putInside: (name) => {
      const path = join(readlinkSync(join(target, 'current')), name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, '');
      return path;
    },
    holds: (name) => existsSync(join(target, name)),
    /** The service says nothing when it is asked to make way. */
    mute: () => writeFileSync(join(dir, 'mute'), ''),
    stop: () => rmSync(join(dir, 'running')),
    refuseKeys: () => writeFileSync(join(dir, 'no-way-in'), ''),
    /** An Ubuntu that stops the sandbox until a profile for it is loaded. */
    restrictSandbox: () => {
      const at = (path) => join(dir, 'root', path);
      for (const folder of [
        'proc/sys/kernel',
        'etc/apparmor.d',
        'usr/share/apparmor/extra-profiles',
      ]) {
        mkdirSync(at(folder), { recursive: true });
      }
      writeFileSync(
        at('proc/sys/kernel/apparmor_restrict_unprivileged_userns'),
        '1\n',
      );
      writeFileSync(
        at('usr/share/apparmor/extra-profiles/bwrap-userns-restrict'),
        'profile bwrap {}\n',
      );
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

  for (const behaviour of ['sick', 'dead', 'nameless', 'stranger']) {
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
    assert.deepEqual(
      [...new Set(box.read('ran-as').trim().split('\n'))],
      ['geniro'],
    );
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

  it('keeps the user of the service when another one with sudo updates it', () => {
    for (const [root, user] of [
      [false, 'ann'],
      [true, 'geniro'],
    ]) {
      const box = machine();
      box.install('1.0.0', 'healthy', { root });
      const { status, said } = box.install('2.0.0', 'healthy', {
        login: 'bob',
      });
      assert.equal(status, 0, said);
      assert.match(box.unit(), new RegExp(`^User=${user}$`, 'm'));
      assert.deepEqual(
        [...new Set(box.read('ran-as').trim().split('\n'))],
        [user],
      );
    }
  });

  it('changes nothing while another run installs there', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    box.lock();
    const { status, said } = box.install('2.0.0', 'healthy');

    assert.equal(status, 75);
    assert.match(said, /being installed here by another run/);
    assert.equal(box.current(), '1.0.0');
    assert.equal(box.runs(), '1.0.0');
    assert.equal(box.kept(), 1);
  });

  it('puts the version before back when it is cut off while it waits for the new one', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    box.cutOff('2.0.0');
    const { status } = box.install('2.0.0', 'sick');

    assert.equal(status, 1);
    assert.equal(box.current(), '1.0.0');
    assert.equal(box.runs(), '1.0.0');
  });

  it('puts nothing back under a new version that would not stop, and says it runs on', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    box.refuseToStop();
    const { status, said } = box.install('2.0.0', 'stranger');

    assert.equal(status, 1);
    assert.match(said, /could not be stopped and still runs/);
    assert.doesNotMatch(said, /runs again/);
    assert.equal(box.current(), '2.0.0');
    assert.equal(box.runs(), '2.0.0');
  });

  it('puts the version before back where stopping failed and nothing runs any more', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    box.complainOnStop();
    const { said } = box.install('2.0.0', 'sick');

    assert.match(said, /The version before runs again/);
    assert.equal(box.runs(), '1.0.0');
  });

  it('never calls another Geniro of that number the version before running again', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    box.comeBackAsAnother();
    const { status, said } = box.install('2.0.0', 'sick');

    assert.equal(status, 1);
    assert.match(said, /another Geniro answers .* reads other data/);
    assert.doesNotMatch(said, /runs again|was not changed/);
  });

  it('clears away nothing in its folder but its own packages', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    const theirs = ['data', '2026-backup.tar', '2019-04/VERSION'];
    for (const name of theirs) {
      box.put(name);
    }
    box.install('2.0.0', 'healthy');

    assert.equal(box.kept(), 3);
    assert.ok(theirs.every((name) => box.holds(name)));
    assert.equal(box.holds('service.before'), false);
  });

  it('keeps a package of its own that something was put into since it was installed', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    const profile = box.putInside('claude/.credentials.json');
    box.install('2.0.0', 'healthy');

    assert.ok(existsSync(profile));
    assert.equal(box.kept(), 2);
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
    assert.match(
      box.loaded().join(),
      /etc\/apparmor\.d\/bwrap-userns-restrict$/,
    );
  });

  it('offers updates from its Mac once, and leaves them off for whoever turned them off', () => {
    const box = machine();
    box.install('1.0.0', 'healthy');
    box.install('2.0.0', 'healthy');
    assert.deepEqual(
      box
        .read('enabled')
        .trim()
        .split('\n')
        .filter((line) => line.includes('update')),
      ['enable --quiet --now geniro-update.path'],
    );
  });

  it('does not call a first install done when nothing answers', () => {
    const { status, said } = machine().install('1.0.0', 'sick');

    assert.equal(status, 1);
    assert.match(said, /did not start/);
  });
});

describe('an update its Mac asked for', () => {
  const updated = (from = '1.0.0') => {
    const box = machine();
    box.install(from, 'healthy');
    return box;
  };

  it('has the syntax of the plain shell', () => {
    execFileSync('sh', ['-n', join(SERVER, 'update.sh')]);
  });

  it('installs that very version and says so', () => {
    const box = updated('1.0.0-beta.9');
    box.pack('1.0.0-beta.10', 'healthy');
    const { status, answer, said } = box.update('1.0.0-beta.10');

    assert.equal(status, 0, said);
    assert.equal(box.current(), '1.0.0-beta.10');
    assert.deepEqual(box.fetched(), ['v1.0.0-beta.10']);
    assert.deepEqual([answer.version, answer.state], ['1.0.0-beta.10', 'done']);
    assert.equal(box.isAsked(), false);
  });

  it('names the ask it makes way for, and answers under it', () => {
    const box = updated();
    box.pack('2.0.0', 'healthy');
    const { answer } = box.update('2.0.0');

    assert.equal(box.read('gave-way-for'), `${ASK}\n`);
    assert.equal(answer.id, ASK);
  });

  for (const [what, id] of [
    ['without the id of an ask', null],
    ['with a word for an id', 'yes'],
    ['with an id that would break the answer', `${ASK.slice(0, -1)}"`],
    ['with more after the id', `${ASK} 3.0.0`],
    ['with a shorter id', ASK.slice(1)],
  ]) {
    it(`does nothing with a newer version asked for ${what}`, () => {
      const box = updated();
      box.pack('2.0.0', 'healthy');
      const { status, answer } = box.update('2.0.0', id);

      assert.equal(status, 0);
      assert.equal(answer, null);
      assert.deepEqual(box.fetched(), []);
      assert.equal(box.isAsked(), false);
    });
  }

  it('restarts the service only once it made way, after the turn at work there', () => {
    const box = updated();
    box.pack('2.0.0', 'healthy');
    box.work(1);
    const { status, answer, said } = box.update('2.0.0');

    assert.equal(status, 0, said);
    assert.equal(answer.state, 'done');
    assert.deepEqual(box.starts(), [
      'restart 1.0.0',
      'gave way 1.0.0',
      'restart 2.0.0',
    ]);
  });

  it('leaves the version that runs to an agent that works on and on, and says so', () => {
    const box = updated();
    box.pack('2.0.0', 'healthy');
    box.work(100);
    const { status, answer, said } = box.update('2.0.0');

    assert.equal(status, 0, said);
    assert.equal(answer.state, 'busy');
    assert.equal(box.current(), '1.0.0');
    assert.equal(box.kept(), 1);
    assert.deepEqual(box.starts(), ['restart 1.0.0']);
  });

  it('stops nothing when it is cut off while an agent still works', () => {
    const box = updated();
    box.pack('2.0.0', 'healthy');
    box.work(100);
    box.cutOff('1.0.0');
    const { status } = box.update('2.0.0');

    assert.equal(status, 1);
    assert.equal(box.current(), '1.0.0');
    assert.deepEqual(box.starts(), ['restart 1.0.0']);
  });

  it('waits its turn when somebody installs there by hand', () => {
    const box = updated();
    box.pack('2.0.0', 'healthy');
    box.lock();
    assert.equal(box.update('2.0.0').answer.state, 'busy');
    assert.equal(box.current(), '1.0.0');
  });

  it('leaves a version alone that runs and does not say whether an agent works', () => {
    const box = updated();
    box.pack('2.0.0', 'healthy');
    box.mute();
    const { status, answer } = box.update('2.0.0');

    assert.equal(status, 1);
    assert.equal(answer.state, 'failed');
    assert.match(answer.problem, /did not say whether an agent works/);
    assert.equal(box.current(), '1.0.0');
    assert.equal(box.runs(), '1.0.0');
    assert.equal(box.kept(), 1);
    assert.deepEqual(box.starts(), ['restart 1.0.0']);
  });

  it('asks nobody to make way where the version before does not run', () => {
    const box = updated();
    box.pack('2.0.0', 'healthy');
    box.mute();
    box.stop();
    const { status, answer, said } = box.update('2.0.0');

    assert.equal(status, 0, said);
    assert.equal(answer.state, 'done');
    assert.equal(box.runs(), '2.0.0');
  });

  it('puts the version before back when the new one does not start, and says why', () => {
    const box = updated();
    box.pack('2.0.0', 'sick');
    const { status, answer } = box.update('2.0.0');

    assert.equal(status, 1);
    assert.equal(box.runs(), '1.0.0');
    assert.equal(answer.state, 'failed');
    assert.match(
      answer.problem,
      /^Geniro 2\.0\.0 did not start\..*The version before runs again\.$/,
    );
  });

  it('says that the version is not published, in words a line of JSON can hold', () => {
    const { answer } = updated().update('2.0.0');
    assert.deepEqual(
      [answer.state, answer.problem],
      ['failed', 'no release v2.0.0 was found.'],
    );
  });

  for (const asked of [
    '1.0.0',
    '0.9.9',
    '1.0.0-beta.2',
    '2.0.0; reboot',
    '2.0.0\n3.0.0',
    '../2.0.0',
    '2.0.0-rc.1',
    '',
  ]) {
    it(`takes nothing but a newer version from the user it runs as: ${JSON.stringify(asked)}`, () => {
      const box = updated();
      const { status, answer } = box.update(asked);

      assert.equal(status, 0);
      assert.equal(answer, null);
      assert.deepEqual(box.fetched(), []);
      assert.equal(box.isAsked(), false);
    });
  }
});
