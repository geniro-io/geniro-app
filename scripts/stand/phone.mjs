#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { parseArgs } from 'node:util';

import {
  PHONE_HEIGHT,
  PHONE_SCALE,
  PHONE_WIDTH,
  PHONES_ROOT,
  assertUnderKillCap,
  buildKillList,
  callerProcesses,
  cdpListenerToClose,
  cdpSession,
  checkPhoneStop,
  closeBrowser,
  findChromeForTesting,
  formatProc,
  hasListener,
  listenerPids,
  missingKeychainFlags,
  pageTargets,
  parsePhoneWidth,
  pause,
  phoneChromeArgs,
  phoneLogPath,
  phoneProcessPids,
  phoneDrive,
  phonePort,
  phoneProfileDir,
  phoneStatePath,
  readPhoneRecords,
  readProcessTable,
  sameProcess,
  scrubbedEnv,
  signalList,
} from './lib.mjs';
import {
  LaunchRefused,
  REFUSED_EXIT_CODE,
  newLaunchId,
  parseLaunchId,
  proofTarget,
  readOwner,
  updateLaunchRecord,
  verifyLaunch,
  writeLaunchRecord,
} from './launch.mjs';

const USAGE = `usage: node scripts/stand/phone.mjs start --launch <stand launch id> [options]
       node scripts/stand/phone.mjs stop <pid> [--dry-run]
  start  a headless Chrome for Testing on a one-off profile under ${PHONES_ROOT}, started with
         --use-mock-keychain --password-store=basic so macOS never asks for the login Keychain, opened on the
         gateway of the stand that launch names (booted with --built or --app and --remote-access, and checked
         as cdp.mjs checks it before anything is read from it); prints one JSON line (launchId, pid, cdp port,
         profile, drive). A headless window is never narrower than 500px, so the phone's width and touch come over
         CDP on each connection: start every cdp.mjs call with the JSON's drive, which names the phone's launchId
    --launch <id>  the stand's launchId from boot.mjs; the phone's CDP port is its slot's CDP port + 6
    --width <px>   the width drive emulates, ${PHONE_WIDTH.min}-${PHONE_WIDTH.max} (default ${PHONE_WIDTH.default}; 390 and 360 are the checks)
    --timeout <s>  how long to wait for the browser (default 30)
  stop   only a phone this helper started and recorded: the pid, its start time, its profile and its port
         must still match, or nothing is signalled; then its profile is removed`;

const NAVIGATE_TIMEOUT_MS = 15_000;

function recordFor(pid) {
  return readPhoneRecords().find((record) => record.pid === pid) ?? null;
}

async function navigate(port, url) {
  const [target] = await pageTargets(port);
  if (!target) {
    return { url, errorText: 'the browser has no page' };
  }
  const session = await cdpSession(target);
  try {
    await session.call('Page.enable');
    const loaded = new Promise((done) => {
      session.on('Page.loadEventFired', () => done(null));
      setTimeout(
        () => done('no load event in 15s'),
        NAVIGATE_TIMEOUT_MS,
      ).unref();
    });
    const { errorText } = await session.call('Page.navigate', { url });
    const timedOut = errorText ? null : await loaded;
    return { url, errorText: errorText ?? timedOut };
  } finally {
    session.close();
  }
}

async function waitForBrowser(port, child, timeoutMs) {
  let exited = false;
  child.once('exit', () => {
    exited = true;
  });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exited) {
      throw new Error('the browser exited before it answered');
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) {
        return;
      }
    } catch {
      // not listening yet
    }
    await pause(250);
  }
  throw new Error(
    `the browser did not answer on port ${port} in ${timeoutMs / 1000}s`,
  );
}

function planStop(table, record) {
  return buildKillList(table, phoneProcessPids(table, record), {
    uid: process.getuid(),
    keep: callerProcesses(table, process.pid),
    trustRoots: true,
  });
}

/** Signals the planned processes and, once they are gone and the port is free, removes the phone's profile, log and record; returns what is left. */
async function terminate(record, { kill, kept }, { log = () => {} } = {}) {
  const listener = cdpListenerToClose(listenerPids(record.port), kill);
  if (listener !== undefined && (await closeBrowser(record.port))) {
    log('sent Browser.close');
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const now = readProcessTable();
      if (!kill.some((proc) => sameProcess(now, proc))) {
        break;
      }
      await pause(250);
    }
  }
  const survivors = await signalList(kill, { log });
  const portBusy = listenerPids(record.port).length > 0;
  if (survivors.length === 0 && !portBusy) {
    rmSync(record.profile, { recursive: true, force: true });
    rmSync(phoneLogPath(record.profile), { force: true });
    rmSync(phoneStatePath(record.port), { force: true });
    if (record.launchId) {
      updateLaunchRecord(record.launchId, {
        status: 'stopped',
        stoppedAt: new Date().toISOString(),
      });
    }
  }
  return { kill, kept, survivors, portBusy };
}

/** The stand a phone is for, checked as cdp.mjs checks it, and the address of its gateway. */
async function standGateway(launch) {
  if (launch === undefined) {
    throw new Error(
      `--launch is required: the stand's launchId from boot.mjs\n${USAGE}`,
    );
  }
  const id = parseLaunchId(launch);
  if (!id.startsWith('stand-')) {
    throw new LaunchRefused(`${id} is not a stand's launch id`);
  }
  const { record, targets } = await verifyLaunch(id);
  if (record.mode === 'dev') {
    throw new Error(
      `stand ${id} runs the vite dev server, whose gateway answers the phone page 403: boot it with --built (or --app) and --remote-access`,
    );
  }
  const target = proofTarget(record, targets);
  const session = await cdpSession(target);
  try {
    await verifyLaunch(id, { session, targetId: target.id });
    const access = await session.evaluate('window.geniro.getRemoteAccess()');
    if (!access?.listening || !access.port) {
      throw new Error(
        `stand ${id}'s gateway is not listening (${access?.unavailableReason ?? 'remote access is off'}): boot it with --remote-access`,
      );
    }
    return { stand: record, url: `http://127.0.0.1:${access.port}/` };
  } finally {
    session.close();
  }
}

async function start(args) {
  const { values } = parseArgs({
    args,
    options: {
      launch: { type: 'string' },
      width: { type: 'string', default: String(PHONE_WIDTH.default) },
      timeout: { type: 'string', default: '30' },
    },
  });
  const width = parsePhoneWidth(values.width);
  const timeoutMs = Number(values.timeout) * 1000;
  if (!(timeoutMs > 0)) {
    throw new Error(
      `--timeout must be a number of seconds, got "${values.timeout}"`,
    );
  }
  const { stand, url } = await standGateway(values.launch);
  const slot = stand.slot;
  const port = phonePort(slot);
  if (hasListener(port)) {
    throw new Error(`port ${port} (slot ${slot}) is already in use`);
  }
  const chrome = findChromeForTesting();
  const profile = phoneProfileDir(port, randomBytes(3).toString('hex'));
  const chromeArgs = phoneChromeArgs({ profile, port });
  const missing = missingKeychainFlags(chromeArgs);
  if (missing.length > 0) {
    throw new Error(`refusing to start a browser without ${missing.join(' ')}`);
  }

  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const logFd = openSync(phoneLogPath(profile), 'a', 0o600);
  const child = spawn(chrome, chromeArgs, {
    detached: true,
    stdio: ['ignore', logFd, logFd],
    env: scrubbedEnv(),
  });
  closeSync(logFd);
  child.unref();
  const pid = child.pid;
  const launchId = newLaunchId('phone');
  writeLaunchRecord({
    launchId,
    kind: 'phone',
    status: 'starting',
    stand: stand.launchId,
    profile,
    ports: { cdp: port, gateway: Number(new URL(url).port) },
    createdAt: new Date().toISOString(),
  });
  const record = {
    launchId,
    stand: stand.launchId,
    pid,
    port,
    slot,
    profile,
    chrome,
    width,
    started: null,
    startedAt: new Date().toISOString(),
  };
  try {
    await waitForBrowser(port, child, timeoutMs);
    const proc = readProcessTable().get(pid);
    if (!proc) {
      throw new Error(`pid ${pid} is not running`);
    }
    const lacking = missingKeychainFlags(proc.command.split(' '));
    if (lacking.length > 0) {
      throw new Error(`the running browser lacks ${lacking.join(' ')}`);
    }
    record.started = proc.started;
    mkdirSync(PHONES_ROOT, { recursive: true });
    writeFileSync(phoneStatePath(port), `${JSON.stringify(record, null, 2)}\n`);
    const owner = await readOwner(port);
    if (!owner || owner.pid !== pid || owner.started !== proc.started) {
      throw new Error(
        `port ${port} is not held by the browser this helper started`,
      );
    }
    const navigation = await navigate(port, url);
    updateLaunchRecord(launchId, {
      status: 'up',
      owner,
      upAt: new Date().toISOString(),
    });
    await verifyLaunch(launchId);
    console.log(
      JSON.stringify({
        ok: true,
        launchId,
        stand: stand.launchId,
        url,
        pid,
        cdp: port,
        slot,
        profile,
        chrome,
        width,
        height: PHONE_HEIGHT,
        drive: phoneDrive(launchId, width),
        scale: PHONE_SCALE,
        keychain: 'mock',
        command: proc.command,
        log: phoneLogPath(profile),
        record: phoneStatePath(port),
        navigation,
        stop: `node scripts/stand/phone.mjs stop ${pid}`,
      }),
    );
  } catch (error) {
    updateLaunchRecord(launchId, {
      status: 'failed',
      error: error instanceof Error ? error.message : String(error),
      failedAt: new Date().toISOString(),
    });
    let tail = '';
    try {
      tail = readFileSync(phoneLogPath(profile), 'utf8').slice(-400);
    } catch {
      // no log was written
    }
    record.started ??= readProcessTable().get(pid)?.started ?? null;
    if (record.started === null) {
      rmSync(profile, { recursive: true, force: true });
      rmSync(phoneLogPath(profile), { force: true });
    } else {
      try {
        const plan = planStop(readProcessTable(), record);
        assertUnderKillCap(plan);
        await terminate(record, plan);
      } catch (cleanupError) {
        error.message = `${error.message}; cleanup refused: ${cleanupError.message}`;
      }
    }
    error.details = { launchId, ...(tail ? { log: tail } : {}) };
    throw error;
  }
}

async function stop(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { 'dry-run': { type: 'boolean', default: false } },
  });
  if (positionals.length !== 1) {
    throw new Error(USAGE);
  }
  const pid = Number(positionals[0]);
  const record = recordFor(pid);
  const table = readProcessTable();
  const problem = checkPhoneStop({
    pid,
    record,
    proc: table.get(pid),
    uid: process.getuid(),
  });
  if (problem) {
    const error = new Error(problem);
    error.refused = true;
    throw error;
  }
  const plan = planStop(table, record);
  const { kill, kept } = plan;
  console.log(
    `phone pid ${pid}, cdp port ${record.port}, profile ${record.profile}`,
  );
  console.log(`to stop (${kill.length}):`);
  console.log('    pid    ppid  command');
  kill.forEach((proc) => console.log(formatProc(proc)));
  kept.forEach((proc) =>
    console.log(`${formatProc(proc)}  [kept: ${proc.reason}]`),
  );
  assertUnderKillCap(plan);
  if (values['dry-run']) {
    console.log(
      JSON.stringify({
        dryRun: true,
        pid,
        stop: kill.map((p) => p.pid),
        kept: kept.map((p) => p.pid),
      }),
    );
    return;
  }
  const { survivors, portBusy } = await terminate(record, plan, {
    log: (line) => console.log(line),
  });
  console.log(
    JSON.stringify({
      pid,
      port: record.port,
      stopped: kill.map((p) => p.pid),
      kept: kept.map((p) => p.pid),
      survivors: survivors.map((p) => p.pid),
      portBusy,
      profileRemoved: survivors.length === 0 && !portBusy,
    }),
  );
  if (survivors.length > 0 || portBusy) {
    process.exitCode = 1;
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'start') {
    return start(rest);
  }
  if (command === 'stop') {
    return stop(rest);
  }
  throw new Error(USAGE);
}

main().catch((error) => {
  const refused = error instanceof LaunchRefused;
  if (process.argv[2] === 'start') {
    console.log(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        ...(error?.details ?? {}),
      }),
    );
    process.exitCode = refused ? REFUSED_EXIT_CODE : 1;
    return;
  }
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = refused ? REFUSED_EXIT_CODE : 2;
});
