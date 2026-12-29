import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CDP_TIMEOUT_MS,
  STAND_LAUNCH_ENV,
  STANDS_ROOT,
  cdpSession,
  isRendererTarget,
  listenerPids,
  pageTargets,
  parsePsTable,
  runProbe,
} from './lib.mjs';

export const LAUNCHES_ROOT = join(STANDS_ROOT, 'launches');

export { STAND_LAUNCH_ENV };

const LAUNCH_ID = /^(stand|phone)-[0-9a-f]{16}$/;

/** Twin of `STAND_LAUNCH_ID` in `apps/ui/src/main/stand-launch.ts`: the ids an app takes from its env. */
export const STAND_LAUNCH_ID = /^stand-[0-9a-f]{16}$/;

export const REFUSED_EXIT_CODE = 3;

export class LaunchRefused extends Error {
  constructor(message) {
    super(`refused: ${message}`);
    this.name = 'LaunchRefused';
  }
}

export function newLaunchId(kind) {
  return `${kind}-${randomBytes(8).toString('hex')}`;
}

export function parseLaunchId(value) {
  if (!LAUNCH_ID.test(value ?? '')) {
    throw new LaunchRefused(
      `"${value ?? ''}" is not a launch id: pass the launchId that boot.mjs or phone.mjs printed (stand-… or phone-…); a port alone proves nothing about whose stand answers on it`,
    );
  }
  return value;
}

export const launchRecordPath = (id) => join(LAUNCHES_ROOT, `${id}.json`);

export function readLaunchRecord(id) {
  try {
    return JSON.parse(readFileSync(launchRecordPath(id), 'utf8'));
  } catch {
    return null;
  }
}

export function writeLaunchRecord(record) {
  mkdirSync(LAUNCHES_ROOT, { recursive: true, mode: 0o700 });
  const path = launchRecordPath(record.launchId);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, path);
  return path;
}

export function updateLaunchRecord(id, patch) {
  const record = readLaunchRecord(id);
  if (record === null) {
    return null;
  }
  const next = { ...record, ...patch };
  writeLaunchRecord(next);
  return next;
}

/** Why a launch record cannot be driven, or null when it names a launch that came up and was not stopped. */
export function checkLaunchRecord(id, record) {
  if (record === null || record === undefined) {
    return `no launch ${id} is recorded under ${LAUNCHES_ROOT}`;
  }
  if (record.launchId !== id) {
    return `the record of ${id} names ${record.launchId}`;
  }
  switch (record.status) {
    case 'up':
      return null;
    case 'failed':
      return `launch ${id} failed to start (${record.error ?? 'no reason recorded'}); start again and use the new id`;
    case 'starting':
      return `launch ${id} never finished starting; start again and use the new id`;
    case 'stopped':
      return `launch ${id} was stopped at ${record.stoppedAt ?? 'an unknown time'}`;
    default:
      return `launch ${id} has an unknown status "${record.status}"`;
  }
}

/**
 * Whether the process listening on the launch's CDP port is still the one it
 * recorded: the same pid, the same start time as `ps` reports it (a reused pid
 * starts later), and the same browser id in `/json/version` (Chromium draws a
 * new one per launch).
 */
export function checkLaunchOwner({ record, listeners, proc, browserId }) {
  const { owner } = record;
  const port = record.ports.cdp;
  const unique = [...new Set(listeners)];
  if (unique.length === 0) {
    return `nothing listens on CDP port ${port}: launch ${record.launchId} is gone`;
  }
  if (unique.length > 1) {
    return `CDP port ${port} has several listeners (${unique.join(', ')}); cannot tell which is launch ${record.launchId}`;
  }
  if (unique[0] !== owner.pid) {
    return `CDP port ${port} belongs to pid ${unique[0]}${proc ? ` (${proc.command.slice(0, 100)})` : ''}, not to launch ${record.launchId}'s pid ${owner.pid}: another session holds the port`;
  }
  if (!proc) {
    return `pid ${owner.pid} on CDP port ${port} cannot be read`;
  }
  if (proc.started !== owner.started) {
    return `pid ${owner.pid} on CDP port ${port} started ${proc.started}, not ${owner.started}: the pid was reused by another process`;
  }
  if (browserId !== owner.browserId) {
    return `the browser on CDP port ${port} is ${browserId ?? 'unreadable'}, not launch ${record.launchId}'s ${owner.browserId}`;
  }
  return null;
}

/**
 * Run in the page: what the app it belongs to says its launch is. A paired
 * phone's `window.geniro` asks the Mac's app over the gateway; an unpaired one
 * cannot ask and says why.
 */
export const LAUNCH_PROOF_PROBE = `(async () => {
  const href = location.href;
  if (typeof window.geniro?.getStatus !== 'function') return { href, launch: null, reason: 'no window.geniro' };
  try {
    const status = await window.geniro.getStatus();
    return { href, launch: status?.standLaunch ?? null, reason: status && 'standLaunch' in status ? null : 'this build reports no launch' };
  } catch (error) {
    return { href, launch: null, reason: String(error?.message ?? error).slice(0, 200) };
  }
})()`;

/** Why the app's own page does not prove the launch, or null when it names it. */
export function checkAppProof(record, proof) {
  if (proof?.launch === record.launchId) {
    return null;
  }
  return `the page on CDP port ${record.ports.cdp} (${proof?.href ?? 'no page'}) reports launch ${proof?.launch ?? 'none'}${proof?.reason ? ` (${proof.reason})` : ''}, not ${record.launchId}`;
}

export function hrefPort(href) {
  try {
    const url = new URL(href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  } catch {
    return null;
  }
}

/**
 * Why a phone's page does not prove it is on its stand: the page must be served
 * by the stand's own app (the gateway's listener is the stand's recorded
 * process), and once paired the app it asks must name the stand's launch.
 */
export function checkPhoneProof({
  record,
  stand,
  proof,
  gatewayListeners,
  gatewayProc,
}) {
  const port = hrefPort(proof?.href);
  if (port !== record.ports.gateway) {
    return `phone ${record.launchId} shows ${proof?.href ?? 'no page'}, not its stand's gateway on port ${record.ports.gateway}`;
  }
  const unique = [...new Set(gatewayListeners)];
  if (
    unique.length !== 1 ||
    unique[0] !== stand.owner.pid ||
    gatewayProc?.started !== stand.owner.started
  ) {
    return `the gateway on port ${port} is held by ${unique.length === 0 ? 'nothing' : `pid ${unique.join(', ')}`}, not by stand ${stand.launchId}'s pid ${stand.owner.pid}`;
  }
  if (proof.launch !== null && proof.launch !== stand.launchId) {
    return `the phone's page reports launch ${proof.launch}, not its stand ${stand.launchId}`;
  }
  return null;
}

/**
 * The processes a launch recorded that are still those very processes (the
 * same pid and start time): the only roots a stop scoped to that launch may
 * take. Anything else in its worktree or on its slot is someone else's.
 */
export function launchRoots(table, record) {
  return [record.owner, record.parent, record.daemon]
    .filter(
      (proc) =>
        proc?.pid !== undefined &&
        proc.started &&
        table.get(proc.pid)?.started === proc.started,
    )
    .map((proc) => proc.pid);
}

/**
 * Which of `pids` were started for the launch: `boot.mjs` puts its id in the
 * app's environment and the daemon the app starts inherits it, orphaned or not.
 */
export function pidsOfLaunch(pids, launchId) {
  if (pids.length === 0) {
    return [];
  }
  let text;
  try {
    text = runProbe(
      'ps',
      ['eww', '-o', 'pid=,command=', '-p', pids.join(',')],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
  } catch (error) {
    text = error.stdout ?? '';
  }
  return text
    .split('\n')
    .filter((line) => line.includes(` ${STAND_LAUNCH_ENV}=${launchId}`))
    .map((line) => Number.parseInt(line, 10));
}

export function fileHolderPids(path) {
  try {
    return runProbe('lsof', ['-t', '--', path], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}

export function readProcess(pid) {
  try {
    return (
      parsePsTable(
        execFileSync(
          'ps',
          [
            '-ww',
            '-o',
            'pid=,ppid=,pgid=,uid=,lstart=,command=',
            '-p',
            String(pid),
          ],
          {
            encoding: 'utf8',
            env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
            stdio: ['ignore', 'pipe', 'ignore'],
          },
        ),
      ).get(pid) ?? null
    );
  } catch {
    return null;
  }
}

export async function readBrowserId(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(CDP_TIMEOUT_MS),
    });
    const { webSocketDebuggerUrl } = await response.json();
    return new URL(webSocketDebuggerUrl).pathname.split('/').pop() || null;
  } catch {
    return null;
  }
}

/** The live owner of a CDP port, as a launch records it. */
export async function readOwner(port) {
  const [pid] = listenerPids(port);
  const proc = pid === undefined ? null : readProcess(pid);
  return proc
    ? { pid, started: proc.started, browserId: await readBrowserId(port) }
    : null;
}

async function assertOwner(record) {
  const listeners = listenerPids(record.ports.cdp);
  const proc = listeners.length === 1 ? readProcess(listeners[0]) : null;
  const problem = checkLaunchOwner({
    record,
    listeners,
    proc,
    browserId: proc ? await readBrowserId(record.ports.cdp) : null,
  });
  if (problem) {
    throw new LaunchRefused(problem);
  }
}

async function evaluateOn(target, held, over) {
  if (held && held.targetId === target.id) {
    return held.session.evaluate(LAUNCH_PROOF_PROBE);
  }
  const session = await cdpSession(target);
  if (over.aborted) {
    session.close();
  }
  over.addEventListener('abort', () => session.close());
  return session.evaluate(LAUNCH_PROOF_PROBE);
}

function readRecordOrRefuse(id) {
  const record = readLaunchRecord(id);
  const problem = checkLaunchRecord(id, record);
  if (problem) {
    throw new LaunchRefused(problem);
  }
  return record;
}

/** The pages that can be the launch's own by their address; `verifyLaunch` keeps the one that proves it. */
export function launchPages(record, targets) {
  return targets.filter((target) =>
    record.kind === 'phone'
      ? hrefPort(target.url) === record.ports.gateway
      : isRendererTarget(target, record.renderer),
  );
}

/**
 * Every check a launch must pass before anything is sent to it, run again
 * before each command: its record says it is up, the CDP port's listener is
 * the recorded process, and the page proves it belongs to the launch. `held`
 * is the session already open, reused for the proof when it is on the page
 * that gives it. Throws LaunchRefused; answers the record, the page targets and
 * the one of them that gave the proof.
 */
export async function verifyLaunch(id, held) {
  parseLaunchId(id);
  const record = readRecordOrRefuse(id);
  let stand = null;
  if (record.kind === 'phone') {
    try {
      stand = readRecordOrRefuse(record.stand);
      await assertOwner(stand);
    } catch (error) {
      throw new LaunchRefused(
        `phone ${id} belongs to stand ${record.stand}: ${error.message.replace(/^refused: /, '')}`,
      );
    }
  }
  await assertOwner(record);
  const targets = await pageTargets(record.ports.cdp);
  const pages = launchPages(record, targets);
  if (pages.length === 0) {
    throw new LaunchRefused(
      record.kind === 'phone'
        ? `phone ${id} has no page on its stand's gateway (port ${record.ports.gateway})`
        : record.renderer
          ? `launch ${id} has no page of its app (${record.renderer}) to prove it`
          : `launch ${id} was recorded without its app's page, by an older boot.mjs: stop it and boot again`,
    );
  }
  const gatewayListeners =
    record.kind === 'phone' ? listenerPids(record.ports.gateway) : [];
  const gatewayProc =
    gatewayListeners.length === 1 ? readProcess(gatewayListeners[0]) : null;
  const over = new AbortController();
  const prove = async (target) => {
    const proof = await evaluateOn(target, held, over.signal);
    const problem =
      record.kind === 'phone'
        ? checkPhoneProof({
            record,
            stand,
            proof,
            gatewayListeners,
            gatewayProc,
          })
        : checkAppProof(record, proof);
    if (problem) {
      throw new LaunchRefused(problem);
    }
    return target;
  };
  try {
    // All at once: a page that is still loading answers nothing for 15 s.
    const target = await Promise.any(pages.map(prove));
    return { record, targets, target, stand };
  } catch (error) {
    throw error.errors[0];
  } finally {
    over.abort();
  }
}
