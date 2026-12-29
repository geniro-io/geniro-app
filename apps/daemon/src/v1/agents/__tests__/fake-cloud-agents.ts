import { once } from 'node:events';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { json } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';

type RunStatus = 'CREATING' | 'RUNNING' | 'FINISHED' | 'ERROR' | 'CANCELLED';

interface FakeRun {
  id: string;
  status: RunStatus;
  events: { id: string | null; event: string; data: object }[];
  result: string | null;
  prUrl: string | null;
  watchers: Set<() => void>;
}

interface FakeAgent {
  id: string;
  runs: FakeRun[];
  /** What each run was asked, in order. */
  prompts: string[];
  steered: string[];
  queued: string[];
}

export const FAKE_CLOUD_KEY = 'synthetic-cloud-key-marker';
/** A key of an account that has no agents. */
export const OTHER_CLOUD_KEY = 'synthetic-other-account-key';
const OVER = ['FINISHED', 'ERROR', 'CANCELLED'];

/**
 * The Cloud Agents API as its vendor describes it, played on this machine. The
 * prompt's own lines are the agent's script, anything else is answered in words:
 *
 *   @@ think Reading.        thinks it
 *   @@ say Done.             says it, three letters at a time
 *   @@ tool shell {"a":1}    calls a tool and gets an answer
 *   @@ wait                  works until `release()`
 *   @@ pr https://…          opens a pull request
 *   @@ fail                  ends the run in an error
 */
export class FakeCloudAgents {
  readonly agents = new Map<string, FakeAgent>();
  /** Every request, as `POST /v1/agents`. */
  readonly requests: string[] = [];
  /** How many agents may work at once. */
  limit = Infinity;
  /** The next request that matches is carried out, and its answer lost. */
  loseAnswerTo: RegExp | null = null;
  /** Requests that match are refused as if the network were down. */
  offline: RegExp | null = null;
  /** Requests that match get no answer until it is lifted. */
  hold: RegExp | null = null;
  steering = true;
  /** What was put behind a run is not begun. */
  queueStands = false;
  /** Streams kept by the vendor are gone. */
  expired = false;
  letterMs = 0;

  private readonly server: Server;
  private readonly streams = new Set<ServerResponse>();
  private waiting = Promise.withResolvers<void>();
  private made = 0;

  constructor() {
    this.server = createServer((req, res) => {
      void this.answer(req, res).catch(() => res.destroy());
    });
  }

  async listen(port = 0): Promise<string> {
    this.server.listen(port, '127.0.0.1');
    await once(this.server, 'listening');
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async close(): Promise<void> {
    this.release();
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, 'close');
  }

  /** Lets every agent that waits go on. */
  release(): void {
    this.waiting.resolve();
    this.waiting = Promise.withResolvers();
  }

  /** Stops every agent at work, as its vendor's own page does. */
  stopAll(): void {
    for (const { runs } of this.agents.values()) {
      for (const run of runs.filter(({ status }) => !OVER.includes(status))) {
        this.finish(run, 'CANCELLED');
      }
    }
  }

  /** Ends every open stream without a word, as a deploy of the vendor's does. */
  cut(): void {
    for (const stream of this.streams) {
      stream.destroy();
    }
  }

  private async answer(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const { pathname } = new URL(req.url!, 'http://cloud');
    const asked = `${req.method} ${pathname}`;
    this.requests.push(asked);
    if (this.offline?.test(asked) === true) {
      res.destroy();
      return;
    }
    if (this.hold?.test(asked) === true) {
      return;
    }
    const body = (
      req.method === 'POST' ? await json(req).catch(() => ({})) : {}
    ) as {
      agentId?: string;
      delivery?: string;
      prompt?: { text: string };
    };
    if (this.loseAnswerTo?.test(asked) === true) {
      this.loseAnswerTo = null;
      res.end = () => res.destroy();
    }
    const reply = (status: number, answer: object): void => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer));
    };
    const refuse = (status: number, code: string, message = code): void =>
      reply(status, { error: { code, message } });

    const key = req.headers.authorization?.replace('Bearer ', '');
    if (key !== FAKE_CLOUD_KEY && key !== OTHER_CLOUD_KEY) {
      return refuse(401, 'unauthorized', 'Invalid API key');
    }
    if (asked === 'GET /v1/me') {
      return reply(200, { apiKeyName: 'Synthetic' });
    }
    if (asked === 'GET /v1/models') {
      return reply(200, {
        items: [
          { id: 'composer-2', displayName: 'Composer 2' },
          { id: 'grok-4-code', displayName: 'Grok 4 Code' },
        ],
      });
    }
    if (asked === 'POST /v1/agents') {
      const id = body.agentId ?? `bc-${(this.made += 1)}`;
      if (this.agents.has(id)) {
        return refuse(409, 'agent_id_conflict');
      }
      const working = [...this.agents.values()].filter(
        ({ runs }) => !OVER.includes(runs.at(-1)!.status),
      );
      if (working.length >= this.limit) {
        return refuse(400, 'too_many_agents', 'Too many agents are active');
      }
      const agent: FakeAgent = {
        id,
        runs: [],
        prompts: [],
        steered: [],
        queued: [],
      };
      this.agents.set(id, agent);
      const run = this.work(agent, body.prompt!.text);
      return reply(200, { agent: this.shown(agent), run: runOf(run) });
    }
    const [, , , agentId, part, runId, action] = pathname.split('/');
    const agent =
      key === FAKE_CLOUD_KEY
        ? this.agents.get(decodeURIComponent(agentId ?? ''))
        : undefined;
    if (agent === undefined) {
      return refuse(404, 'agent_not_found');
    }
    const latest = agent.runs.at(-1)!;
    if (part === undefined) {
      return reply(200, this.shown(agent));
    }
    if (part === 'usage') {
      return reply(200, {
        runs: agent.runs.map(({ id, result }) => ({
          id,
          usage: {
            inputTokens: result === null ? 0 : 1_200,
            outputTokens: result === null ? 0 : 340,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            totalTokens: result === null ? 0 : 1_540,
          },
        })),
      });
    }
    if (runId === undefined && req.method === 'GET') {
      return reply(200, { items: agent.runs.map(runOf).toReversed() });
    }
    if (runId === undefined) {
      const { text } = body.prompt!;
      if (body.delivery === 'steer') {
        if (!this.steering) {
          return refuse(403, 'feature_unavailable', 'Steering is not enabled');
        }
        if (OVER.includes(latest.status) || text.startsWith('@@ behind')) {
          agent.queued.push(text);
          if (OVER.includes(latest.status)) {
            this.next(agent);
          }
          return reply(202, { delivery: 'queued' });
        }
        (text.startsWith('@@ late') ? agent.queued : agent.steered).push(text);
        return reply(202, { delivery: 'steered', runId: latest.id });
      }
      if (!OVER.includes(latest.status)) {
        return refuse(409, 'agent_busy');
      }
      return reply(200, { run: runOf(this.work(agent, text)) });
    }
    const run = agent.runs.find(({ id }) => id === runId);
    if (run === undefined) {
      return refuse(404, 'run_not_found');
    }
    if (action === undefined) {
      return reply(200, runOf(run));
    }
    if (action === 'cancel') {
      if (OVER.includes(run.status)) {
        return refuse(409, 'run_not_cancellable');
      }
      this.finish(run, 'CANCELLED');
      this.next(agent);
      return reply(200, { id: run.id });
    }
    return this.stream(run, req, res);
  }

  private stream(
    run: FakeRun,
    req: IncomingMessage,
    res: ServerResponse,
  ): void {
    if (this.expired) {
      res.writeHead(410, { 'content-type': 'application/json' });
      res.end('{"error":{"code":"stream_expired","message":"Expired"}}');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    this.streams.add(res);
    const after = req.headers['last-event-id'];
    let sent =
      after === undefined
        ? 0
        : run.events.findIndex(({ id }) => id === after) + 1;
    res.write(
      `event: status\ndata: ${JSON.stringify({ runId: run.id, status: run.status })}\n\n`,
    );
    const push = (): void => {
      for (const { id, event, data } of run.events.slice(sent)) {
        res.write(
          `${id === null ? '' : `id: ${id}\n`}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
        );
      }
      sent = run.events.length;
      if (OVER.includes(run.status)) {
        res.end('event: done\ndata: {}\n\n');
      }
    };
    run.watchers.add(push);
    res.on('close', () => {
      run.watchers.delete(push);
      this.streams.delete(res);
    });
    push();
  }

  private work(agent: FakeAgent, prompt: string): FakeRun {
    agent.prompts.push(prompt);
    const run: FakeRun = {
      id: `run-${(this.made += 1)}`,
      status: 'RUNNING',
      events: [],
      result: null,
      prUrl: null,
      watchers: new Set(),
    };
    agent.runs.push(run);
    void this.play(run, prompt).then(() => {
      if (run.status !== 'CANCELLED') {
        this.next(agent);
      }
    });
    return run;
  }

  /** What was put behind the run becomes the next one. */
  private next(agent: FakeAgent): void {
    const text = this.queueStands ? undefined : agent.queued.shift();
    if (text !== undefined) {
      this.work(agent, text.replace(/@@ (behind|late)/, '@@ say'));
    }
  }

  private async play(run: FakeRun, prompt: string): Promise<void> {
    const script = prompt.match(/^@@ .*$/gm) ?? [
      `@@ say You said: ${prompt.trim().split('\n').at(-1)}`,
    ];
    for (const [index, line] of script.entries()) {
      // Cancelled while it waited.
      if (OVER.includes(run.status)) {
        return;
      }
      const [, verb, rest = ''] = /^@@ (\S+) ?(.*)$/.exec(line)!;
      if (verb === 'say' || verb === 'think' || verb === 'behind') {
        run.result = verb === 'think' ? run.result : rest;
        for (const text of rest.match(/[^]{1,3}/g) ?? []) {
          this.emit(run, verb === 'think' ? 'thinking' : 'assistant', { text });
          await sleep(this.letterMs);
        }
      } else if (verb === 'tool') {
        const [name, ...args] = rest.split(' ');
        const call = {
          callId: `call-${index}`,
          name,
          args: JSON.parse(args.join(' ') || '{}') as object,
        };
        this.emit(run, 'tool_call', { ...call, status: 'running' });
        this.emit(run, 'tool_call', {
          ...call,
          status: 'completed',
          result: { output: `${name} is done` },
        });
      } else if (verb === 'wait') {
        await this.waiting.promise;
      } else if (verb === 'pr') {
        run.prUrl = rest;
      } else if (verb === 'fail') {
        this.finish(run, 'ERROR');
        return;
      }
    }
    if (!OVER.includes(run.status)) {
      this.finish(run, 'FINISHED');
    }
  }

  private finish(run: FakeRun, status: RunStatus): void {
    run.status = status;
    const { id, result, prUrl } = run;
    this.emit(run, 'result', {
      runId: id,
      status,
      ...(result === null ? {} : { text: result }),
      durationMs: 1_000,
      ...(prUrl === null ? {} : { git: gitOf(prUrl) }),
    });
  }

  private emit(run: FakeRun, event: string, data: object): void {
    run.events.push({ id: `${run.id}-${run.events.length}`, event, data });
    for (const push of run.watchers) {
      push();
    }
  }

  private shown({ id, runs }: FakeAgent): object {
    return {
      id,
      status: OVER.includes(runs.at(-1)!.status) ? 'IDLE' : 'ACTIVE',
      url: `https://cursor.com/agents/${id}`,
      latestRunId: runs.at(-1)!.id,
    };
  }
}

function runOf({ id, status, result, prUrl }: FakeRun): object {
  return {
    id,
    status,
    ...(OVER.includes(status) ? { result, durationMs: 1_000 } : {}),
    ...(prUrl === null ? {} : { git: gitOf(prUrl) }),
  };
}

function gitOf(prUrl: string): object {
  return {
    branches: [
      { repoUrl: 'github.com/acme/shelf', branch: 'cursor/shelf-1', prUrl },
    ],
  };
}
