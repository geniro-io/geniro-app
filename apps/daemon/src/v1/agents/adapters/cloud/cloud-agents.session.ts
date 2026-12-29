import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

import type {
  CloudDelivery,
  CloudSpent,
  CloudState,
} from '../../utils/cloud-state';
import type {
  AgentEvent,
  AgentSession,
  AgentTurnHandle,
  AgentTurnInput,
  FollowUpMessage,
  SessionCloseCause,
  TurnImage,
} from '../adapter.types';
import type { CloudTurn } from './cloud.types';
import {
  type CloudAgentsClient,
  CloudApiError,
  type CloudPrompt,
  cloudResultOf,
  type CloudRun,
} from './cloud-agents.client';
import { cloudErrorEvent } from './utils/cloud-errors';
import { addCloudRun, cloudUsage } from './utils/cloud-usage';
import type { ServerSentEvent } from './utils/sse';

/** A stream may be opened twenty times a minute, so the pauses soon grow past three seconds. */
const RECONNECT_PAUSES_MS = [1_000, 2_000, 5_000, 10_000, 30_000];
const REPEAT_PAUSES_MS = [1_000, 3_000];
const POLL_MS = 5_000;
/** How often the vendor is asked for the run of a message: of one it said it has taken, and of any other. */
const NEXT_RUN_TRIES = 12;
const MAYBE_RUN_TRIES = 2;
const STOP_WAIT_MS = 30_000;
const STOP_POLL_MS = 2_000;
const ENDED = new Set(['FINISHED', 'ERROR', 'CANCELLED', 'EXPIRED']);

export interface CloudAgentsVendor {
  /** Whose cloud it is, as the user knows it: `Cursor`. */
  name: string;
  client: CloudAgentsClient;
}

/**
 * One turn on the vendor's machines. It holds no process here: what can be lost
 * is only the connection, and leaving is not stopping.
 */
export function cloudAgentSession(
  vendor: CloudAgentsVendor,
  cloud: CloudTurn,
  promptText: (input: AgentTurnInput) => string,
): AgentSession {
  let turn: CloudAgentTurn | null = null;
  let closeCause: SessionCloseCause | null = null;
  const closed = Promise.withResolvers<void>();
  return {
    startTurn: (input, onEvent) => {
      if (turn !== null) {
        return null;
      }
      turn = new CloudAgentTurn(vendor, cloud, input, promptText, onEvent);
      void turn.done.then(() => closed.resolve());
      return turn;
    },
    ask: () => Promise.resolve(null),
    get idle() {
      return false;
    },
    get alive() {
      return turn?.ended !== true;
    },
    retired: false,
    shellsRunning: 0,
    detachedRunning: 0,
    recordedGroupsOf: () => null,
    runningCommands: [],
    endedRunning: null,
    pid: null,
    parked: false,
    close: (cause) => {
      closeCause = cause ?? closeCause;
      if (turn === null) {
        closed.resolve();
      } else if (closeCause === 'user-stop') {
        turn.cancel();
      } else {
        turn.leave(closeCause === 'shutdown');
      }
    },
    noteCloseCause: (cause) => {
      closeCause = cause;
    },
    get closeCause() {
      return closeCause;
    },
    closed: closed.promise,
  };
}

class CloudAgentTurn implements AgentTurnHandle {
  readonly done: Promise<void>;
  ended = false;
  detached = false;

  private state: CloudState;
  private readonly left = new AbortController();
  private readonly stop = new AbortController();
  private steers: Promise<void> = Promise.resolve();
  private lost = false;
  /** The words being said, and how many of them are on screen already. */
  private live: {
    kind: 'text' | 'reasoning';
    text: string;
    id: string | null;
  } | null = null;
  private shown = 0;

  constructor(
    private readonly vendor: CloudAgentsVendor,
    private readonly cloud: CloudTurn,
    private readonly input: AgentTurnInput,
    private readonly promptText: (input: AgentTurnInput) => string,
    private readonly onEvent: (event: AgentEvent) => void,
  ) {
    this.state = cloud.attach
      ? cloud.state
      : { ...cloud.state, stopping: false };
    this.done = this.run()
      .catch((error: unknown) => {
        if (!this.left.signal.aborted) {
          this.end(cloudErrorEvent(error, vendor.name));
        }
      })
      .finally(() => {
        this.ended = true;
        this.connectionLost(false);
      });
  }

  /** The user's Stop: it stops the agent, not only what is shown here. */
  cancel(): void {
    if (this.ended || this.state.stopping) {
      return;
    }
    this.state = { ...this.state, stopping: true };
    this.stop.abort();
    if (this.state.runId !== null && !this.state.sending) {
      void this.sendStop();
    }
  }

  /** Geniro is leaving. The agent works on, and the next start finds it by the state. */
  detach(): void {
    this.leave(true);
  }

  /** A Stop under way is carried through, unless there is no time left for it. */
  leave(now: boolean): void {
    if (this.ended || (this.state.stopping && !now)) {
      return;
    }
    this.detached = true;
    this.left.abort();
  }

  respondApproval(): boolean {
    return false;
  }

  attributableDelegate(): null {
    return null;
  }

  setApprovalMode(): boolean {
    return false;
  }

  /** Taken here and sent on: what the vendor says of it arrives as an event. */
  sendUserMessage(message: FollowUpMessage): boolean {
    if (
      this.ended ||
      this.state.stopping ||
      this.state.sending ||
      this.state.runId === null
    ) {
      return false;
    }
    this.steers = this.steers.then(() => this.steer(message));
    return true;
  }

  private async run(): Promise<void> {
    if (this.cloud.attach) {
      if (!(await this.find())) {
        return;
      }
    } else if (!(await this.send())) {
      return;
    }
    if (this.state.agentId !== null) {
      this.onEvent({ type: 'session', sessionId: this.state.agentId });
    }
    if (this.state.stopping) {
      void this.sendStop();
    }
    while (!(await this.follow())) {
      // A message the vendor put behind the run is this turn's too.
    }
  }

  /** Hands the message over once. False when nobody can say whether it arrived. */
  private async send(): Promise<boolean> {
    const prompt = await this.promptOf(
      this.promptText(this.input),
      this.input.images,
    );
    const known = this.state.runId;
    const agentId = this.state.agentId ?? `bc-${randomUUID()}`;
    await this.write({
      agentId,
      sending: true,
      deliveries: [],
      outcome: null,
    });
    const runId =
      known === null
        ? await this.create(agentId, prompt)
        : await this.goOn(agentId, prompt, known);
    if (runId === null) {
      this.notConfirmed(
        `Geniro could not find out whether ${this.vendor.name} got your message. Open the agent there before you send it again.`,
      );
      return false;
    }
    await this.took(runId);
    return true;
  }

  /** The id is ours and written first, so asking again never makes a second agent. */
  private async create(
    agentId: string,
    prompt: CloudPrompt,
  ): Promise<string | null> {
    for (const pause of [...REPEAT_PAUSES_MS, null]) {
      try {
        const { agent, run } = await this.vendor.client.start({
          agentId,
          prompt,
          model: this.input.model ?? null,
          repositoryUrl: this.state.repositoryUrl,
          ref: this.state.ref,
        });
        this.state = { ...this.state, url: agent.url ?? null };
        return run.id;
      } catch (error) {
        if (error instanceof CloudApiError && error.status === 409) {
          return this.latestRun(agentId);
        }
        if (!isUnclear(error)) {
          await this.write({ sending: false });
          throw error;
        }
      }
      if (pause === null) {
        return null;
      }
      await this.pause(pause);
    }
    return null;
  }

  private async goOn(
    agentId: string,
    prompt: CloudPrompt,
    known: string,
  ): Promise<string | null> {
    try {
      const { runId } = await this.vendor.client.send(agentId, prompt, false);
      return runId ?? (await this.runAfter(known, () => NEXT_RUN_TRIES));
    } catch (error) {
      if (!isUnclear(error)) {
        await this.write({ sending: false });
        throw error;
      }
      return this.runAfter(known, () => MAYBE_RUN_TRIES);
    }
  }

  /** The run to go on with after a restart, asking the vendor and telling it nothing. */
  private async find(): Promise<boolean> {
    const { agentId, runId, sending } = this.state;
    if (agentId === null) {
      this.end({
        type: 'error',
        message: 'Geniro was closed before the agent was started',
      });
      return false;
    }
    if (runId !== null && !sending) {
      return true;
    }
    const found = await this.throughOutages(() =>
      this.vendor.client.agent(agentId),
    ).catch((error: unknown) => {
      if (error instanceof CloudApiError && error.status === 404) {
        return null;
      }
      throw error;
    });
    const latest = found?.latestRunId ?? null;
    if (latest === null) {
      await this.write({ sending: false });
      this.end({
        type: 'error',
        message: `Geniro was closed before ${this.vendor.name} started the agent`,
      });
      return false;
    }
    if (latest === runId) {
      this.notConfirmed(
        `Geniro was closed while your message was on its way, and ${this.vendor.name} shows no answer to it. Open the agent there before you send it again.`,
      );
      return false;
    }
    this.state = { ...this.state, url: found?.url ?? this.state.url };
    await this.took(latest);
    return true;
  }

  private took(runId: string, spent: CloudSpent | null = null): Promise<void> {
    return this.write({
      runId,
      spent,
      sending: false,
      lastEventId: null,
      openCalls: [],
    });
  }

  /** Follows one run to its end. True once the turn is over. */
  private async follow(): Promise<boolean> {
    for (let failures = 0; ;) {
      const before = this.state.lastEventId;
      let settled: boolean | null;
      try {
        settled = await this.readStream();
      } catch (error) {
        if (isExpired(error)) {
          return this.settleFromRun(true);
        }
        if (!isUnclear(error) && !isLimited(error)) {
          throw error;
        }
        settled = null;
      }
      if (settled !== null) {
        return settled;
      }
      failures = this.state.lastEventId === before ? failures + 1 : 1;
      this.connectionLost(failures > 1);
      // A stream that keeps ending without a result may belong to a run that has one.
      if (failures > 2) {
        const run = await this.currentRun().catch((error: unknown) => {
          if (isUnclear(error) || isLimited(error)) {
            return null;
          }
          throw error;
        });
        if (run !== null && ENDED.has(run.status)) {
          return this.settle(run);
        }
      }
      await this.pause(
        RECONNECT_PAUSES_MS[
          Math.min(failures - 1, RECONNECT_PAUSES_MS.length - 1)
        ]!,
      );
    }
  }

  /** Null when the connection ended and the run may not have. */
  private async readStream(): Promise<boolean | null> {
    const { agentId, runId, lastEventId } = this.state;
    // What was said since the last written row comes again from its start.
    this.live = null;
    for await (const event of this.vendor.client.events(
      agentId!,
      runId!,
      lastEventId,
      this.left.signal,
    )) {
      this.connectionLost(false);
      const result = this.take(event);
      if (result !== null) {
        return this.settle({ ...result, id: runId! }, { heard: true });
      }
    }
    return null;
  }

  /** Writes what one event says; answers how the run ended when it says that. */
  private take({
    id,
    event,
    data,
  }: ServerSentEvent): Omit<CloudRun, 'id'> | null {
    const body = objectOf(data);
    switch (event) {
      case 'assistant':
        this.say('text', String(body.text ?? ''), id);
        return null;
      case 'thinking':
        this.say('reasoning', String(body.text ?? ''), id);
        return null;
      case 'tool_call':
        this.flush();
        this.call(body, id);
        return null;
      case 'result':
        this.flush();
        return cloudResultOf(body);
      default:
        return null;
    }
  }

  private say(
    kind: 'text' | 'reasoning',
    text: string,
    id: string | null,
  ): void {
    if (this.live !== null && this.live.kind !== kind) {
      this.flush();
    }
    const said = (this.live?.text ?? '') + text;
    this.live = { kind, text: said, id };
    if (said.length > this.shown) {
      this.onEvent({
        type: kind === 'text' ? 'text_delta' : 'reasoning_delta',
        text: said.slice(this.shown),
      });
      this.shown = said.length;
    }
  }

  /** The words said so far become a row, and the place in the stream moves behind them. */
  private flush(): void {
    const { live } = this;
    this.live = null;
    this.shown = 0;
    if (live === null || live.text.trim() === '') {
      return;
    }
    this.row(
      live.kind === 'text'
        ? { type: 'text', text: live.text }
        : { type: 'reasoning', text: live.text },
      {
        lastEventId: live.id ?? this.state.lastEventId,
        ...(live.kind === 'text' ? { lastText: digestOf(live.text) } : {}),
      },
    );
  }

  private call(body: Record<string, unknown>, id: string | null): void {
    const callId = String(body.callId);
    const name = String(body.name ?? 'tool');
    const { openCalls } = this.state;
    const lastEventId = id ?? this.state.lastEventId;
    if (!openCalls.includes(callId)) {
      this.row(
        { type: 'tool_call', id: callId, name, input: body.args ?? {} },
        { openCalls: [...openCalls, callId], lastEventId },
      );
    }
    if (body.status === 'completed') {
      this.row(
        {
          type: 'tool_result',
          id: callId,
          name,
          result: body.result ?? null,
          isError: false,
        },
        {
          openCalls: this.state.openCalls.filter((open) => open !== callId),
          lastEventId,
        },
      );
    }
  }

  /** The vendor no longer keeps the stream: only how the run ended can still be told. */
  private async settleFromRun(told: boolean): Promise<boolean> {
    if (told) {
      this.onEvent({
        type: 'notice',
        message: `Some steps were not kept by ${this.vendor.name}`,
        severity: 'info',
      });
    }
    for (;;) {
      const run = await this.throughOutages(() => this.currentRun());
      if (ENDED.has(run.status)) {
        this.live = null;
        return this.settle(run);
      }
      await this.pause(POLL_MS);
    }
  }

  /** Ends the turn as its run ended; false when a message behind that run goes on. */
  private async settle(
    run: CloudRun,
    { heard = false } = {},
  ): Promise<boolean> {
    await this.steers;
    const said = run.result ?? null;
    if (
      !heard &&
      said !== null &&
      said.trim() !== '' &&
      digestOf(said) !== this.state.lastText
    ) {
      this.row({ type: 'text', text: said }, { lastText: digestOf(said) });
    }
    for (const { branch, prUrl } of run.git?.branches ?? []) {
      this.state = { ...this.state, branch: branch ?? this.state.branch };
      if (prUrl) {
        await this.cloud.pullRequest(prUrl);
      }
    }
    const spent = addCloudRun(
      this.state.spent,
      await this.unlessLeft(
        this.vendor.client.usage(this.state.agentId!, run.id).catch(() => null),
      ),
      run.durationMs ?? null,
    );
    const next = await this.runAfter(run.id, () => this.triesForNext());
    if (next !== null) {
      this.state = {
        ...this.state,
        deliveries: withoutOneTaken(this.state.deliveries),
      };
      await this.took(next, spent);
      if (this.state.stopping) {
        void this.sendStop();
      }
      return false;
    }
    const usage = cloudUsage(spent);
    const over = {
      openCalls: [],
      spent: null,
      deliveries: [],
      stopping: false,
      outcome: null,
    };
    const lost = this.state.stopping
      ? []
      : this.state.deliveries.filter(({ answer }) => answer !== 'steered');
    if (lost.some(({ answer }) => answer === 'queued')) {
      this.tellNotConfirmed(
        `${this.vendor.name} took your message and shows no answer to it. Open the agent there before you send it again.`,
      );
    }
    if (lost.length > 0 && run.status !== 'ERROR' && run.status !== 'EXPIRED') {
      this.end(
        {
          type: 'turn_cancelled',
          outcome: 'not-confirmed',
          ...(usage === null ? {} : { usage }),
        },
        { ...over, outcome: 'not-confirmed' },
      );
    } else if (run.status === 'FINISHED') {
      this.end(
        { type: 'turn_complete', usage, stopReason: null, finalText: said },
        over,
      );
    } else if (run.status === 'CANCELLED') {
      this.end(
        { type: 'turn_cancelled', ...(usage === null ? {} : { usage }) },
        over,
      );
    } else {
      this.end(
        {
          type: 'error',
          message:
            run.status === 'EXPIRED'
              ? `${this.vendor.name} closed the agent before it finished`
              : `The agent failed in ${this.vendor.name}’s cloud`,
          ...(usage === null ? {} : { usage }),
          detail: { code: run.status },
        },
        over,
      );
    }
    return true;
  }

  private async steer({
    text,
    images,
    deliveryId,
  }: FollowUpMessage): Promise<void> {
    const dropped = (reason?: string): void =>
      this.onEvent({
        type: 'follow_up_dropped',
        deliveryIds: deliveryId === undefined ? [] : [deliveryId],
        ...(reason === undefined ? {} : { reason }),
      });
    if (this.ended || this.state.stopping) {
      dropped();
      return;
    }
    const id = deliveryId ?? randomUUID();
    const mark = (answer: CloudDelivery['answer'] | null): Promise<void> =>
      this.write({
        deliveries: [
          ...this.state.deliveries.filter((other) => other.id !== id),
          ...(answer === null ? [] : [{ id, answer }]),
        ],
      });
    try {
      const prompt = await this.promptOf(text, images);
      // Written first: a Geniro that ends before the answer must not take the message for one never sent.
      await mark('unclear');
      const { delivery, runId } = await this.vendor.client.send(
        this.state.agentId!,
        prompt,
        true,
      );
      await mark(
        delivery === 'steered' && runId !== null ? 'steered' : 'queued',
      );
    } catch (error) {
      if (isUnclear(error)) {
        // Asked again it could arrive twice.
        this.tellNotConfirmed(
          `${this.vendor.name} may not have got your message. Open the agent there before you send it again.`,
        );
      } else {
        await mark(null);
        dropped(error instanceof Error ? error.message : String(error));
      }
    }
  }

  /** How long the run after an ended one is worth waiting for. */
  private triesForNext(): number {
    const { deliveries, stopping } = this.state;
    if (deliveries.length === 0) {
      return 0;
    }
    return !stopping && deliveries.some(({ answer }) => answer === 'queued')
      ? NEXT_RUN_TRIES
      : MAYBE_RUN_TRIES;
  }

  private async sendStop(): Promise<void> {
    const { agentId, runId } = this.state;
    await this.cloud.save(this.state);
    const deadline = setTimeout(() => void this.giveUpStop(), STOP_WAIT_MS);
    void this.done.finally(() => clearTimeout(deadline));
    for (const pause of [...REPEAT_PAUSES_MS, null]) {
      try {
        await this.vendor.client.cancel(agentId!, runId!);
        return;
      } catch (error) {
        if (!isUnclear(error)) {
          // Already over: the run says how.
          return;
        }
      }
      if (pause !== null) {
        await this.pause(pause);
      }
    }
  }

  private async giveUpStop(): Promise<void> {
    const run = await this.currentRun().catch(() => null);
    if (this.ended || this.left.signal.aborted) {
      return;
    }
    if (
      run !== null &&
      ENDED.has(run.status) &&
      this.state.deliveries.length === 0
    ) {
      await this.settle(run);
    } else {
      this.notConfirmed(
        `${this.vendor.name} did not confirm the stop. The agent may still be working: open it there to be sure.`,
        { ofStop: true },
      );
    }
    this.left.abort();
  }

  /** Not an ending anybody saw: the chat says so itself, and nothing is sent again. */
  private notConfirmed(message: string, { ofStop = false } = {}): void {
    this.tellNotConfirmed(message);
    this.end(
      { type: 'turn_cancelled', outcome: 'not-confirmed' },
      {
        outcome: 'not-confirmed',
        sending: false,
        deliveries: [],
        stopping: ofStop,
      },
    );
  }

  private tellNotConfirmed(message: string): void {
    this.onEvent({
      type: 'notice',
      message,
      severity: 'warning',
      caption: 'not confirmed',
    });
  }

  private currentRun(): Promise<CloudRun> {
    return this.vendor.client.run(this.state.agentId!, this.state.runId!);
  }

  private async latestRun(agentId: string): Promise<string | null> {
    const { latestRunId, url } = await this.throughOutages(() =>
      this.vendor.client.agent(agentId),
    );
    this.state = { ...this.state, url: url ?? this.state.url };
    return latestRunId ?? null;
  }

  /** The run after `known`, asked for up to `tries()` times: what is said meanwhile may be worth a longer wait. */
  private async runAfter(
    known: string,
    tries: () => number,
  ): Promise<string | null> {
    for (let tried = 0; ; tried += 1) {
      await this.steers;
      if (tried >= tries()) {
        return null;
      }
      if (tried > 0) {
        await this.pause(POLL_MS);
      }
      const next = await this.throughOutages(() =>
        this.vendor.client.runAfter(this.state.agentId!, known),
      );
      if (next !== null) {
        return next;
      }
    }
  }

  /** A question asked until it is answered: nothing it does can be done twice. */
  private async throughOutages<T>(read: () => Promise<T>): Promise<T> {
    for (let failures = 1; ; failures += 1) {
      try {
        const answer = await read();
        this.connectionLost(false);
        return answer;
      } catch (error) {
        if (!isUnclear(error) && !isLimited(error)) {
          throw error;
        }
      }
      this.connectionLost(true);
      await this.pause(
        RECONNECT_PAUSES_MS[
          Math.min(failures - 1, RECONNECT_PAUSES_MS.length - 1)
        ]!,
      );
    }
  }

  /** What a turn left behind must not write: the next start reads it again. */
  private async unlessLeft<T>(asked: Promise<T>): Promise<T> {
    const { signal } = this.left;
    const leaving = Promise.withResolvers<never>();
    const leave = (): void => leaving.reject(signal.reason);
    signal.addEventListener('abort', leave, { once: true });
    try {
      signal.throwIfAborted();
      return await Promise.race([asked, leaving.promise]);
    } finally {
      signal.removeEventListener('abort', leave);
    }
  }

  /** A Stop ends the wait under way, and later ones are short: its confirmation is awaited. */
  private async pause(ms: number): Promise<void> {
    const { stopping } = this.state;
    await sleep(stopping ? Math.min(ms, STOP_POLL_MS) : ms, undefined, {
      signal: stopping
        ? this.left.signal
        : AbortSignal.any([this.left.signal, this.stop.signal]),
    }).catch((error: unknown) => {
      if (this.left.signal.aborted) {
        throw error;
      }
    });
  }

  private async promptOf(
    text: string,
    images: TurnImage[] = [],
  ): Promise<CloudPrompt> {
    return {
      text,
      images: await Promise.all(
        images.map(async ({ path, mediaType }) => ({
          data: await readFile(path, 'base64'),
          mimeType: mediaType,
        })),
      ),
    };
  }

  private connectionLost(lost: boolean): void {
    if (this.lost !== lost) {
      this.lost = lost;
      this.cloud.connection(lost);
    }
  }

  private write(changed: Partial<CloudState>): Promise<void> {
    this.state = { ...this.state, ...changed };
    return this.cloud.save(this.state);
  }

  /** A row and the state that says it is written go to the database as one. */
  private row(event: AgentEvent, changed: Partial<CloudState>): void {
    this.state = { ...this.state, ...changed };
    this.onEvent({ ...event, cloudState: this.state });
  }

  private end(event: AgentEvent, changed: Partial<CloudState> = {}): void {
    if (this.ended) {
      return;
    }
    this.flush();
    this.ended = true;
    this.row(event, changed);
  }
}

/** What cannot be read says nothing; the run itself is asked how it ended. */
function objectOf(data: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(data);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** A new run has taken one message: one that was to get a run of its own first. */
function withoutOneTaken(deliveries: CloudDelivery[]): CloudDelivery[] {
  const taken =
    deliveries.find(({ answer }) => answer === 'queued') ??
    deliveries.find(({ answer }) => answer === 'unclear');
  return deliveries.filter((delivery) => delivery !== taken);
}

function digestOf(text: string): string {
  return createHash('sha256').update(text.trim()).digest('hex').slice(0, 16);
}

function isUnclear(error: unknown): boolean {
  return error instanceof CloudApiError && error.unclear;
}

function isLimited(error: unknown): boolean {
  return error instanceof CloudApiError && error.status === 429;
}

/** The place in the stream is gone: too old, or not of this run. */
function isExpired(error: unknown): boolean {
  return (
    error instanceof CloudApiError &&
    (error.status === 410 || error.code === 'invalid_last_event_id')
  );
}
