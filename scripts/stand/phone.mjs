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
  parsePhoneUrl,
  parsePhoneWidth,
  parseSlot,
  pause,
  phoneChromeArgs,
  phoneLogPath,
  phoneProcessPids,
  phoneDrive,
  phonePort,
  phoneProfileDir,
  phoneStatePath,
  pickPhoneSlot,
  readPhoneRecords,
  readProcessTable,
  sameProcess,
  scrubbedEnv,
  signalList,
} from './lib.mjs';

const USAGE = `usage: node scripts/stand/phone.mjs start [options]
       node scripts/stand/phone.mjs stop <pid> [--dry-run]
  start  a headless Chrome for Testing on a one-off profile under ${PHONES_ROOT}, started with
         --use-mock-keychain --password-store=basic so macOS never asks for the login Keychain;
         prints one JSON line (pid, cdp port, profile, drive). A headless window is never narrower than 500px, so
         the phone's width and touch come over CDP on each connection: start every cdp.mjs call with the JSON's drive
    --url <url>    open this page, e.g. the pairing address http://<LAN IP>:<gateway port>/
    --width <px>   the width drive emulates, ${PHONE_WIDTH.min}-${PHONE_WIDTH.max} (default ${PHONE_WIDTH.default}; 390 and 360 are the checks)
    --slot k       port slot 0-9: the CDP port is the stand's slot CDP port + 6 (default: the lowest free one)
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
  }
  return { kill, kept, survivors, portBusy };
}

async function start(args) {
  const { values } = parseArgs({
    args,
    options: {
      url: { type: 'string' },
      width: { type: 'string', default: String(PHONE_WIDTH.default) },
      slot: { type: 'string' },
      timeout: { type: 'string', default: '30' },
    },
  });
  const width = parsePhoneWidth(values.width);
  const url = values.url === undefined ? null : parsePhoneUrl(values.url);
  const timeoutMs = Number(values.timeout) * 1000;
  if (!(timeoutMs > 0)) {
    throw new Error(
      `--timeout must be a number of seconds, got "${values.timeout}"`,
    );
  }
  const slot = parseSlot(values.slot) ?? pickPhoneSlot(hasListener);
  if (slot === null) {
    throw new Error('every slot has a phone on its port');
  }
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
  const record = {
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
    const navigation = url ? await navigate(port, url) : null;
    console.log(
      JSON.stringify({
        ok: true,
        pid,
        cdp: port,
        slot,
        profile,
        chrome,
        width,
        height: PHONE_HEIGHT,
        drive: phoneDrive(port, width),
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
    error.details = tail ? { log: tail } : undefined;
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
  if (process.argv[2] === 'start') {
    console.log(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        ...(error?.details ?? {}),
      }),
    );
    process.exitCode = 1;
    return;
  }
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
