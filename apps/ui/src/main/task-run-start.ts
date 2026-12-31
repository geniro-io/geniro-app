import { randomUUID } from 'node:crypto';

import {
  type DaemonHandle,
  type GitStamp,
  type RunSettings,
  runSettingsOf,
  type Settings,
  type TaskRunStartResult,
  type TaskStartPlace,
} from '../shared/contracts';
import { detailOfFields } from '../shared/error-detail';
import { MACHINE_START_TIMEOUT_MS } from '../shared/machines';
import {
  SERVICE_SLOW,
  SERVICE_SLOW_AFTER_WRITE,
  SERVICE_UNREACHABLE,
} from '../shared/service-words';
import { gitFailureLine } from './git-failure';
import type { TaskWorktreeInput } from './worktree-service';

/** How long any one daemon call may take before its caller gives up on it. */
const DAEMON_CALL_TIMEOUT_MS = 10_000;

/**
 * The longest failure reason the daemon takes.
 *
 * TWIN PARSER: `reportPrepareFailureSchema` in
 * `apps/daemon/src/v1/tasks/dto/task.dto.ts` (`reason` `.max`), which the
 * command-center starts route shares. Cut here so a long git line is never
 * refused; change one and change the other.
 */
export const MAX_PREPARE_FAILURE_CHARS = 1000;

/** How much of an unparseable error body one log line may carry. */
const MAX_DETAIL_CHARS = 300;

/**
 * The daemon refusals that mean ANOTHER start of the same card holds it — the
 * two the task-run route answers when a second start arrives while a first is
 * in flight or its agent is at work.
 *
 * TWIN: `apps/daemon/src/v1/tasks/services/task-runs.service.ts` throws them
 * (`start`, `assertNotAlreadyRunning`), and
 * `apps/ui/src/renderer/tasks/use-board.ts` reads the same pair. Spelled once
 * per side because this process imports no daemon source.
 */
const ANOTHER_START_HOLDS_IT: ReadonlySet<string> = new Set([
  'TASK_RUN_STARTING',
  'TASK_ALREADY_RUNNING',
]);

export interface Worktree {
  path: string;
  branch: string | null;
  reused: boolean;
}

/** The card a run is started for, as the daemon hands it out. */
export interface RunTask {
  taskId: string;
  title: string;
  status: string;
  /**
   * Where to cut the worktree from, ALREADY RESOLVED by the daemon against the
   * project's folder. Read as given: the inheritance rule belongs to the
   * process that holds both rows.
   */
  folder: string;
  /**
   * The card is attached to a thread already running: its run is that thread,
   * in its own folder, so no worktree is made for it.
   */
  attached: boolean;
  /**
   * The card gets no worktree: its run works in the folder's current checkout,
   * on the branch that is out there. The daemon decides it.
   */
  checkout: boolean;
  /** Its agent works on another machine: nothing is cut here. The daemon decides it. */
  elsewhere?: boolean;
  /** The card's own worktree folder, when it has one. */
  worktreePath: string | null;
}

/**
 * Who starts the run. An autopilot start names its approval mode; a start
 * made by the command center names none, so the user's and the project's own
 * default applies.
 */
export interface RunStarter {
  startedBy: 'autopilot' | 'manager' | 'user' | 'schedule';
  approval?: string;
}

export interface RunStartDeps {
  /** Make the worktree and branch this task will be worked in. */
  prepareWorktree: (input: TaskWorktreeInput) => Promise<Worktree>;
  /** Give a worktree back when the run could not be started. */
  discardWorktree: (taskId: string) => Promise<unknown>;
  /**
   * The commit a worktree stands on and whether it is dirty, sent with the
   * start as a hand-pressed Run sends it — without it the run has no "changed
   * since this chat started" view, and an unattended run is the one whose
   * changes nobody watched being made.
   */
  gitStamp: (dir: string) => Promise<GitStamp>;
  /** How many files of a checkout hold uncommitted changes, untracked ones included; null when git could not say. */
  changedFiles: (dir: string) => Promise<number | null>;
  /**
   * The user's per-CLI switches, read fresh per start — the run snapshots them,
   * exactly as a hand-pressed Run does.
   */
  agentOptions: () => Settings['agentOptions'];
  /**
   * The user's standing instructions to every agent, read fresh per start and
   * sent when non-blank — the rule a hand-pressed Run follows, so a card runs
   * under the same instructions whoever pressed it.
   */
  customInstructions: () => Settings['customInstructions'];
  /** The reply language, read and sent on the same terms. */
  replyLanguage: () => Settings['replyLanguage'];
  fetchTimeoutMs?: number;
}

export type PreparedWorktree =
  { ok: true; worktree: Worktree } | { ok: false; gitLine: string };

/**
 * Make the worktree a run is started in. A failure is returned, not thrown,
 * because what the caller does with it — report it, log it — differs.
 */
export async function prepareRunWorktree(
  deps: RunStartDeps,
  task: TaskWorktreeInput,
): Promise<PreparedWorktree> {
  try {
    const worktree = await deps.prepareWorktree({
      taskId: task.taskId,
      folder: task.folder,
      ...(task.owner === undefined ? {} : { owner: task.owner }),
    });
    return { ok: true, worktree };
  } catch (error) {
    // Never empty: the daemon refuses an empty reason, and a refused report
    // leaves the card taking the slot again.
    const gitLine =
      gitFailureLine(error, messageOf(error)).trim() ||
      'git failed without saying why';
    return { ok: false, gitLine };
  }
}

/**
 * What a run starts with, read fresh per start: the user's run settings and
 * the git stamp of the folder it starts in. The stamp is what gives the run its
 * "changed since this chat started" view; a reading that fails costs the run
 * that view, never its start.
 */
export interface RunSnapshot extends RunSettings {
  startSha?: string;
  startDirty?: boolean;
}

export async function runSnapshotOf(
  deps: Pick<
    RunStartDeps,
    'customInstructions' | 'replyLanguage' | 'agentOptions' | 'gitStamp'
  >,
  dir: string,
): Promise<RunSnapshot> {
  const runSettings = runSettingsOf({
    customInstructions: deps.customInstructions(),
    replyLanguage: deps.replyLanguage(),
    agentOptions: deps.agentOptions(),
  });
  const stamp = await deps.gitStamp(dir).catch(() => null);
  return {
    ...runSettings,
    startSha: stamp?.sha ?? undefined,
    startDirty: stamp?.dirty ?? undefined,
  };
}

/**
 * Post the run that starts the card in its prepared worktree. The daemon finds
 * that worktree itself from the card and the branch. Throws the daemon's
 * refusal as a {@link DaemonRefusal}.
 */
export async function startRunOn(
  deps: RunStartDeps,
  handle: DaemonHandle,
  task: Pick<RunTask, 'taskId' | 'status' | 'folder'>,
  worktree: Worktree,
  starter: RunStarter,
  prompt = '',
): Promise<void> {
  await startRunIn(
    deps,
    handle,
    task,
    placeIn(worktree, task.folder),
    starter,
    prompt,
  );
}

/**
 * Where a run starts: the folder its git stamp is read from, and the branch the
 * daemon cuts its worktree on. A null branch posts none, and the run works in
 * its folder as it is.
 */
export interface RunPlace {
  stampDir: string;
  branch: string | null;
  /** The folder this start was made from, which the daemon refuses once the card has another. */
  folder?: string;
  /** Set for a start in the folder's current checkout, which the daemon refuses while it is not free unless a person `confirmed` it. */
  checkout?: { confirmed: boolean };
}

/** A worktree the card already had is its own work's place, whatever folder its project has now, so it names none. */
function placeIn(worktree: Worktree, folder: string): RunPlace {
  return {
    stampDir: worktree.path,
    branch: worktree.branch,
    ...(worktree.reused ? {} : { folder }),
  };
}

/**
 * The daemon refusals that mean the checkout a card works in is not free.
 *
 * TWIN: `assertCheckoutFree` in
 * `apps/daemon/src/v1/tasks/services/task-runs.service.ts` throws them.
 */
const CHECKOUT_NOT_CLEAN = 'TASK_CHECKOUT_NOT_CLEAN';
const CHECKOUT_BUSY = 'TASK_CHECKOUT_BUSY';

export function isCheckoutNotClean(error: unknown): boolean {
  return error instanceof DaemonRefusal && error.code === CHECKOUT_NOT_CLEAN;
}

/** Whether a start was refused because the checkout it works in is in use or holds uncommitted changes. */
export function isCheckoutNotFree(error: unknown): boolean {
  return (
    isCheckoutNotClean(error) ||
    (error instanceof DaemonRefusal && error.code === CHECKOUT_BUSY)
  );
}

/** What the board says of a checkout found with uncommitted changes. */
export function changedFilesLine(count: number | null): string {
  return count === null
    ? 'git could not say whether its folder has uncommitted changes'
    : `its folder has ${count} ${count === 1 ? 'file' : 'files'} with uncommitted changes`;
}

/**
 * Post the run that starts the card in `place`. The body never says where to
 * run: the daemon finds the worktree from the card and the branch. Throws the
 * daemon's refusal as a {@link DaemonRefusal}.
 */
export async function startRunIn(
  deps: RunStartDeps,
  handle: DaemonHandle,
  task: Pick<RunTask, 'taskId' | 'status' | 'elsewhere'>,
  place: RunPlace,
  starter: RunStarter,
  prompt = '',
): Promise<void> {
  const snapshot = await runSnapshotOf(deps, place.stampDir);
  if (place.checkout !== undefined) {
    const changed = await deps.changedFiles(place.stampDir).catch(() => null);
    snapshot.startDirty = changed === null ? undefined : changed > 0;
  }
  await daemonPost(
    handle,
    `/v1/tasks/${encodeURIComponent(task.taskId)}/runs`,
    {
      ...(place.branch === null ? {} : { branch: place.branch }),
      ...(place.folder === undefined ? {} : { folder: place.folder }),
      ...(place.checkout === undefined
        ? {}
        : {
            checkout: true,
            ...(place.checkout.confirmed ? { checkoutConfirmed: true } : {}),
          }),
      from: task.status,
      ...(starter.approval === undefined ? {} : { approval: starter.approval }),
      startedBy: starter.startedBy,
      ...(prompt.trim() === '' ? {} : { prompt: prompt.trim() }),
      ...snapshot,
    },
    // Only a person waits for the clone: a tick would hold every other start.
    task.elsewhere === true && starter.startedBy === 'user'
      ? MACHINE_START_TIMEOUT_MS
      : deps.fetchTimeoutMs,
  );
}

/**
 * A person's Run press on a board card, from this Mac or a paired device: the
 * card, the column the presser saw it in, and what they typed. Never a folder —
 * the card's own is read from the daemon.
 */
export interface CardPress {
  taskId: string;
  from: string;
  prompt?: string;
  /** The presser was shown that the checkout this card works in is in use or not clean, and starts it anyway. */
  confirmed?: boolean;
}

/**
 * Start a card for a Run press: make its worktree from the folder the daemon
 * holds for the card, post the start, and give back a worktree this press made
 * when the start is refused ({@link mayGiveBack}). An attached card, and one
 * that works in its folder's checkout, make no worktree: their start posts no
 * branch, and a refusal gives nothing back.
 * Answers the failure as the sentence to show rather than throwing it, since an
 * error crossing IPC loses everything but its text.
 */
export async function startCardPress(
  deps: RunStartDeps,
  handle: DaemonHandle,
  press: CardPress,
  log: (line: string) => void,
): Promise<TaskRunStartResult> {
  let task: RunTask;
  try {
    task = await cardToRun(deps, handle, press);
  } catch (error) {
    return refusedPress(error);
  }
  let worktree: Worktree | null = null;
  if (!task.attached && !task.checkout && task.elsewhere !== true) {
    const prepared = await prepareRunWorktree(deps, task);
    if (!prepared.ok) {
      return { ok: false, error: prepared.gitLine };
    }
    worktree = prepared.worktree;
  }
  const place: RunPlace =
    worktree !== null
      ? placeIn(worktree, task.folder)
      : task.checkout
        ? {
            stampDir: task.folder,
            branch: null,
            folder: task.folder,
            checkout: { confirmed: press.confirmed === true },
          }
        : {
            stampDir: task.worktreePath ?? task.folder,
            branch: null,
            ...(task.elsewhere === true ? { folder: task.folder } : {}),
          };
  try {
    await startRunIn(
      deps,
      handle,
      task,
      place,
      { startedBy: 'user' },
      press.prompt,
    );
    return { ok: true };
  } catch (error) {
    if (
      worktree !== null &&
      !worktree.reused &&
      (await mayGiveBack(deps, handle, task.taskId, error))
    ) {
      await deps.discardWorktree(task.taskId).catch((cleanup: unknown) => {
        log(
          `could not release the worktree for "${task.title}": ${messageOf(cleanup)}`,
        );
      });
    }
    return refusedPress(error);
  }
}

export interface EpicPress {
  epicId: string;
  kind: 'plan' | 'check';
}

async function startEpicRun(
  deps: RunStartDeps,
  handle: DaemonHandle,
  { epicId, kind }: EpicPress,
  startedBy: 'user' | 'autopilot',
): Promise<void> {
  const { folder, place } = await readWorkplace(deps, handle, epicId);
  const worktree =
    kind === 'check' && place === 'worktree'
      ? await cutCheckWorktree(deps, folder, epicId)
      : null;
  try {
    await daemonPost(
      handle,
      `/v1/epics/${encodeURIComponent(epicId)}/runs`,
      {
        kind,
        startedBy,
        ...(worktree === null ? {} : { worktree: worktree.id, folder }),
        ...(await runSnapshotOf(deps, worktree?.path ?? folder)),
      },
      place === 'machine' && startedBy === 'user'
        ? MACHINE_START_TIMEOUT_MS
        : deps.fetchTimeoutMs,
    );
  } catch (error) {
    if (
      worktree !== null &&
      error instanceof DaemonRefusal &&
      error.status < 500
    ) {
      await deps.discardWorktree(worktree.id).catch(() => undefined);
    }
    throw error;
  }
}

/** A worktree of a check's own: the project's folder may hold the user's work, and another thread's. */
async function cutCheckWorktree(
  deps: RunStartDeps,
  folder: string,
  epicId: string,
): Promise<{ id: string; path: string }> {
  const id = `check-${randomUUID()}`;
  const prepared = await prepareRunWorktree(deps, {
    taskId: id,
    folder,
    owner: { taskId: epicId },
  });
  if (!prepared.ok) {
    throw new Error(prepared.gitLine);
  }
  return { id, path: prepared.worktree.path };
}

export async function startEpicPress(
  deps: RunStartDeps,
  handle: DaemonHandle,
  press: EpicPress,
): Promise<TaskRunStartResult> {
  try {
    await startEpicRun(deps, handle, press, 'user');
    return { ok: true };
  } catch (error) {
    return refusedPress(error);
  }
}

/** The whole-epic checks the daemon says are due; it decides the slots. */
export async function readDueEpicChecks(
  deps: RunStartDeps,
  handle: DaemonHandle,
  projectId: string,
): Promise<string[]> {
  const { epicIds } = await daemonRead<{ epicIds: string[] }>(
    handle,
    `/v1/epics/due-checks?projectId=${encodeURIComponent(projectId)}`,
    deps.fetchTimeoutMs,
  );
  return epicIds;
}

export function startEpicCheck(
  deps: RunStartDeps,
  handle: DaemonHandle,
  epicId: string,
): Promise<void> {
  return startEpicRun(deps, handle, { epicId, kind: 'check' }, 'autopilot');
}

function refusedPress(error: unknown): TaskRunStartResult {
  const detail = error instanceof DaemonRefusal ? error.technical : null;
  return {
    ok: false,
    error: sentenceOf(error),
    ...(detail === null ? {} : { detail }),
  };
}

/**
 * TWIN PARSER: `TaskWorkplaceSchema` in the daemon (`v1/tasks/tasks.types.ts`),
 * read here without the generated client, which is the renderer's.
 */
async function readWorkplace(
  deps: Pick<RunStartDeps, 'fetchTimeoutMs'>,
  handle: DaemonHandle,
  taskId: string,
): Promise<Omit<TaskStartPlace, 'changedFiles'>> {
  const place = await daemonRead<Omit<TaskStartPlace, 'changedFiles'>>(
    handle,
    `/v1/tasks/${encodeURIComponent(taskId)}/workplace`,
    deps.fetchTimeoutMs,
  );
  if (typeof place.folder !== 'string' || place.folder.trim() === '') {
    throw new Error(`the card ${taskId} has no folder to work in`);
  }
  return place;
}

/**
 * Where a Run press on the card would start it now, with what the presser
 * should know first: who works in the checkout and how many files of it hold
 * uncommitted changes.
 */
export async function readStartPlace(
  deps: Pick<RunStartDeps, 'fetchTimeoutMs' | 'changedFiles'>,
  handle: DaemonHandle,
  taskId: string,
): Promise<TaskStartPlace> {
  const place = await readWorkplace(deps, handle, taskId);
  return {
    ...place,
    changedFiles:
      place.place === 'checkout' && place.repository
        ? await deps.changedFiles(place.folder).catch(() => null)
        : 0,
  };
}

/**
 * TWIN PARSER: `TaskWireSchema` in the daemon (`v1/tasks/tasks.types.ts`),
 * read here without the generated client, which is the renderer's.
 */
async function cardToRun(
  deps: RunStartDeps,
  handle: DaemonHandle,
  press: CardPress,
): Promise<RunTask> {
  const card = await daemonRead<{ title?: unknown; worktreePath?: unknown }>(
    handle,
    `/v1/tasks/${encodeURIComponent(press.taskId)}`,
    deps.fetchTimeoutMs,
  );
  const { place, folder } = await readWorkplace(deps, handle, press.taskId);
  return {
    taskId: press.taskId,
    title: typeof card.title === 'string' ? card.title : press.taskId,
    status: press.from,
    folder,
    attached: place === 'thread',
    checkout: place === 'checkout',
    elsewhere: place === 'machine',
    worktreePath:
      typeof card.worktreePath === 'string' && card.worktreePath.trim() !== ''
        ? card.worktreePath
        : null,
  };
}

/**
 * A refusal that will not change by waiting: a 4xx other than a 409, which
 * another start's work explains. A 5xx or a dropped connection is the daemon's
 * trouble, not the start's.
 */
export function isRefusedForGood(error: unknown): boolean {
  return (
    error instanceof DaemonRefusal &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 409
  );
}

/** The daemon's own sentence for a refusal, the words for no answer, else the error's text. */
export function sentenceOf(error: unknown): string {
  if (error instanceof DaemonSilence) {
    return error.said;
  }
  return error instanceof DaemonRefusal && error.reason !== null
    ? error.reason
    : messageOf(error);
}

/** Why a start was refused, for the person reading it: the daemon's sentence, then the text behind it. */
export function refusalTextOf(error: unknown): string {
  return withTechnical(sentenceOf(error), error);
}

function withTechnical(line: string, error: unknown): string {
  return error instanceof DaemonRefusal && error.technical !== null
    ? `${line}\n${error.technical}`
    : line;
}

/**
 * What the daemon is told about a refused start: the log line of the refusal,
 * then the text behind its sentence (the file and the parser's first line)
 * when it sent one, so the manager's wake and the fire's history keep both.
 */
export function refusalLineOf(error: unknown): string {
  return withTechnical(messageOf(error), error);
}

/** Tell the daemon a card's worktree could not be made, its checkout was not clean (`cause`), or its start was refused. */
export async function reportFailure(
  deps: Pick<RunStartDeps, 'fetchTimeoutMs'>,
  handle: DaemonHandle,
  path: string,
  line: string,
  cause?: 'checkout' | 'start',
): Promise<void> {
  await daemonPost(
    handle,
    path,
    {
      reason: line.slice(0, MAX_PREPARE_FAILURE_CHARS),
      ...(cause === undefined ? {} : { cause }),
    },
    deps.fetchTimeoutMs,
  );
}

/**
 * Whether a worktree THIS tick made may go back after its start was refused.
 *
 * Making it is not the same as being its only user. A task's worktree lives
 * at ONE path per task, so a person pressing Run on the same card a moment
 * later is handed this very directory as `reused` — and when that start is
 * the one the daemon took, this refusal is the loser's, and removing a clean
 * tree here takes the cwd out from under the agent the winner just started.
 * So the daemon is asked. A refusal naming another start of the card
 * ({@link ANOTHER_START_HOLDS_IT}) keeps it outright: that start may not
 * have moved the card yet. Otherwise the card is read, and one now in
 * `in_progress` is being worked. A card that is GONE holds nothing; any
 * other failure to read it keeps the worktree — a stray costs disk, a wrong
 * guess costs an agent its working directory. A start the daemon never
 * answered keeps it too: starts of one project wait in line there, so this one
 * may still begin, and the card reads as nobody's until it does. The next start
 * of the card reuses the worktree.
 *
 * TWIN: `renderer/tasks/use-board.ts` asks the same question after a refused
 * press — main and the renderer share no code for it.
 */
export async function mayGiveBack(
  deps: RunStartDeps,
  handle: DaemonHandle,
  taskId: string,
  refusal: unknown,
): Promise<boolean> {
  if (refusal instanceof DaemonSilence) {
    return false;
  }
  if (
    refusal instanceof DaemonRefusal &&
    refusal.code !== null &&
    ANOTHER_START_HOLDS_IT.has(refusal.code)
  ) {
    return false;
  }
  try {
    const card = await daemonRead<{ status?: unknown }>(
      handle,
      `/v1/tasks/${encodeURIComponent(taskId)}`,
      deps.fetchTimeoutMs,
    );
    return card.status !== 'in_progress';
  } catch (error) {
    return error instanceof DaemonRefusal && error.status === 404;
  }
}

/**
 * A call the daemon answered with an error status — its message the log line,
 * and its status and `code` kept apart so a caller can branch on them rather
 * than on the wording.
 */
export class DaemonRefusal extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly reason: string | null = null,
    readonly technical: string | null = null,
  ) {
    super(message);
  }
}

/** A call to the daemon that got no answer: refused, or none in time. */
class DaemonSilence extends Error {
  private readonly timedOut: boolean;

  constructor(
    cause: unknown,
    private readonly write: boolean,
  ) {
    super(messageOf(cause), { cause });
    this.timedOut = cause instanceof Error && cause.name === 'TimeoutError';
  }

  get said(): string {
    if (!this.timedOut) {
      return SERVICE_UNREACHABLE;
    }
    return this.write ? SERVICE_SLOW_AFTER_WRITE : SERVICE_SLOW;
  }
}

/** Where a started run works, for the log line. */
export function workPlaceOf(worktree: Worktree): string {
  return worktree.branch === null
    ? `in ${worktree.path}, which is not a git repository`
    : `on ${worktree.branch}`;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function daemonRead<T>(
  handle: DaemonHandle,
  path: string,
  timeoutMs: number = DAEMON_CALL_TIMEOUT_MS,
): Promise<T> {
  const res = await fetch(`http://${handle.host}:${handle.port}${path}`, {
    headers: { authorization: `Bearer ${handle.token}` },
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error: unknown) => {
    throw new DaemonSilence(error, false);
  });
  if (!res.ok) {
    throw await refusalOf('GET', path, res);
  }
  return (await res.json()) as T;
}

export async function daemonPost(
  handle: DaemonHandle,
  path: string,
  body: unknown,
  timeoutMs: number = DAEMON_CALL_TIMEOUT_MS,
): Promise<void> {
  await postJson(handle, path, body, timeoutMs);
}

/** {@link daemonPost} for a route that answers with a body. */
export async function daemonPostRead<T>(
  handle: DaemonHandle,
  path: string,
  body: unknown,
  timeoutMs: number = DAEMON_CALL_TIMEOUT_MS,
): Promise<T> {
  const res = await postJson(handle, path, body, timeoutMs);
  return (await res.json()) as T;
}

async function postJson(
  handle: DaemonHandle,
  path: string,
  body: unknown,
  timeoutMs: number,
): Promise<Response> {
  const res = await fetch(`http://${handle.host}:${handle.port}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${handle.token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error: unknown) => {
    throw new DaemonSilence(error, true);
  });
  if (!res.ok) {
    throw await refusalOf('POST', path, res);
  }
  return res;
}

/**
 * What a refused call actually said.
 *
 * The status code alone was all this logged, and it is not enough to act on:
 * `autopilot did not start "Feedback": POST … answered 400` was the ONLY record
 * of a project with no agent configured, repeated every twenty seconds for
 * hours. The daemon's refusals carry a `code` and a sentence written for the
 * user (`ValidationException` and friends put both in the body), so reading it
 * turns the same line into one naming the cause.
 *
 * Best-effort by construction: an unreadable or empty body degrades to the
 * status code, which is exactly what was logged before. Failing to read the
 * body must never become a second failure on top of the one being reported.
 */
async function refusalOf(
  method: string,
  path: string,
  res: Response,
): Promise<DaemonRefusal> {
  // Inside the chain, so even a `text` that throws synchronously degrades to
  // the status code: the refusal must come back whatever the body did.
  const body = await Promise.resolve()
    .then(() => res.text())
    .then((text) => bodyOf(text))
    .catch(() => null);
  const line =
    body === null
      ? `${method} ${path} answered ${res.status}`
      : `${method} ${path} answered ${res.status}: ${body.detail}`;
  return new DaemonRefusal(
    line,
    res.status,
    body?.code ?? null,
    body?.reason ?? null,
    body?.technical ?? null,
  );
}

/**
 * The human half of a daemon error body, and the code beside it.
 *
 * The shape is the vendored exception filter's (`{statusCode, code, message}`),
 * and it is read defensively rather than typed: this runs in the Electron main
 * process, which shares no code with the daemon and holds none of its
 * generated types, so the body is untrusted JSON. `errorCode`/`description`
 * are read as well, the exception's own field names. A body that is not the
 * expected shape falls back to its own text, trimmed to something a log line
 * can hold.
 */
function bodyOf(body: string): {
  detail: string;
  code: string | null;
  reason: string | null;
  technical: string | null;
} | null {
  const text = body.trim();
  if (text === '') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed !== null && typeof parsed === 'object') {
      const row = parsed as Record<string, unknown>;
      const message =
        typeof row.description === 'string'
          ? row.description
          : typeof row.message === 'string'
            ? row.message
            : null;
      const code =
        typeof row.code === 'string'
          ? row.code
          : typeof row.errorCode === 'string'
            ? row.errorCode
            : null;
      if (message !== null) {
        return {
          detail: code === null ? message : `${code} — ${message}`,
          code,
          reason: message,
          technical: detailOfFields(row.fields),
        };
      }
    }
  } catch {
    // Not JSON: the raw text below is the best that can be said.
  }
  return {
    detail:
      text.length > MAX_DETAIL_CHARS
        ? `${text.slice(0, MAX_DETAIL_CHARS)}…`
        : text,
    code: null,
    reason: null,
    technical: null,
  };
}
