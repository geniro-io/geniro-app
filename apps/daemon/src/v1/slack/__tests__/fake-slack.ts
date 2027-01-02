import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import WebSocket, { WebSocketServer } from 'ws';

import { SLACK_BOT_SCOPES } from '../utils/slack-app';
import { FakeSlackCompany } from './fake-slack-company';

export const APP_TOKEN = 'xapp-1-A1-0000000000-fakefakefake';
export const BOT_TOKEN = 'xoxb-0000000000-fakefakefake';
/** The tokens of a second app in the same workspace. */
export const OTHER_APP_TOKEN = 'xapp-1-A2-0000000000-otherother';
export const OTHER_BOT_TOKEN = 'xoxb-0000000002-otherother';
export const TEAM = 'T1';

interface App {
  appToken: string;
  botToken: string;
  name: string;
  botUser: string;
}

const APPS: readonly App[] = [
  {
    appToken: APP_TOKEN,
    botToken: BOT_TOKEN,
    name: 'geniro',
    botUser: 'UBOT',
  },
  {
    appToken: OTHER_APP_TOKEN,
    botToken: OTHER_BOT_TOKEN,
    name: 'geniro2',
    botUser: 'UBOT2',
  },
  {
    appToken: 'xapp-1-A3-0000000000-thirdthird',
    botToken: 'xoxb-0000000003-thirdthird',
    name: 'geniro3',
    botUser: 'UBOT3',
  },
];

export interface PostedMessage {
  channel: string;
  ts: string;
  threadTs: string | null;
  text: string;
  /** The blocks as Slack got them, the text of each joined. */
  shown: string;
  buttons: { actionId: string; value: string; label: string }[];
}

/** A message a person or another app wrote. */
interface HeardMessage {
  channel: string;
  threadTs: string;
  ts: string;
  text: string;
  [field: string]: unknown;
}

interface Block {
  text?: { text?: string } | string;
  elements?: Block[];
  accessory?: { options?: { text: { text: string } }[] };
  type?: string;
  action_id?: string;
  value?: string;
}

/** A stand-in for Slack on this Mac: the Web API methods Geniro calls, and Socket Mode. */
export class FakeSlack {
  readonly messages: PostedMessage[] = [];
  /** What was written in channels, as `conversations.replies` gives it. */
  readonly heard: HeardMessage[] = [];
  /** Every status set, by the thread it was set for. */
  readonly statuses = new Map<string, string[]>();
  /** The bot's own reactions, by message. */
  readonly reactions = new Map<string, Set<string>>();
  /** Every edit of a message, by its `ts`: when, and what it then showed. */
  readonly edits = new Map<string, { at: number; shown: string }[]>();
  /** Events Geniro has not said it took. */
  readonly unacknowledged = new Set<string>();
  /** Answers by method, taken before the ordinary one: an error code. */
  readonly refusals = new Map<string, string>();
  /** What goes wrong once with a method: `lost` does what was asked and never answers, `busy` is a 429 of the proxy in front. */
  readonly mishaps = new Map<string, 'lost' | 'busy'>();
  /** Methods whose answer waits for its promise: what was asked is done at once. */
  private readonly held = new Map<string, Promise<void>>();
  /** How often each method was called. */
  readonly asked = new Map<string, number>();
  /** Connections of the same app from elsewhere. */
  strangers = 0;
  /** How many replies of a thread one answer holds. */
  pageSize = 200;
  /** Whether Slack ended every token by now. */
  tokensEnded: () => boolean = () => false;
  scopes: readonly string[] = SLACK_BOT_SCOPES;
  teamId = TEAM;
  channels = [{ id: 'C1', name: 'dev', is_private: false }];
  connections = 0;
  /** The company app of this workspace, and the bots it made. */
  readonly company = new FakeSlackCompany(APPS, (method) =>
    this.refusals.get(method),
  );
  private clock = 0;
  private readonly appOf = new WeakMap<WebSocket, App>();
  private readonly http = createServer((request, response) => {
    if (request.url!.startsWith('/oauth/')) {
      this.company.page(request, response);
      return;
    }
    void this.answer(request).then(async ({ status, headers, body }) => {
      const method = methodOf(request);
      await this.held.get(method);
      const mishap = this.mishaps.get(method);
      this.mishaps.delete(method);
      if (mishap === 'lost') {
        response.destroy();
        return;
      }
      if (mishap === 'busy') {
        response.writeHead(429, { 'retry-after': '7' });
        response.end('Slow down');
        return;
      }
      response.writeHead(status, {
        'content-type': 'application/json',
        ...headers,
      });
      response.end(JSON.stringify(body));
    });
  });
  private readonly sockets = new WebSocketServer({ server: this.http });

  constructor() {
    this.sockets.on('connection', (socket, request) => {
      this.connections += 1;
      const app = APPS[Number(request.url!.split('app=')[1])]!;
      this.appOf.set(socket, app);
      socket.on('message', (data) => {
        const answer = JSON.parse((data as Buffer).toString()) as {
          envelope_id: string;
        };
        this.unacknowledged.delete(answer.envelope_id);
      });
      socket.send(
        JSON.stringify({
          type: 'hello',
          num_connections:
            [...this.sockets.clients].filter(
              (other) => this.appOf.get(other) === app,
            ).length + this.strangers,
          connection_info: { app_id: 'A1' },
        }),
      );
    });
  }

  async start(port = 0): Promise<string> {
    await new Promise<void>((resolve) => {
      this.http.listen(port, '127.0.0.1', resolve);
    });
    return `http://127.0.0.1:${this.port}/api`;
  }

  async stop(): Promise<void> {
    this.dropConnections();
    this.sockets.close();
    this.http.closeAllConnections();
    await new Promise((resolve) => {
      this.http.close(resolve);
    });
  }

  /** Do what the method asks and keep its answer back until the returned call. */
  hold(method: string): () => void {
    let release = (): void => undefined;
    this.held.set(
      method,
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    return () => {
      this.held.delete(method);
      release();
    };
  }

  dropConnections(): void {
    for (const socket of this.sockets.clients) {
      socket.terminate();
    }
  }

  openConnections(): number {
    return [...this.sockets.clients].filter(
      ({ readyState }) => readyState === WebSocket.OPEN,
    ).length;
  }

  send(frame: object): void {
    const socket = [...this.sockets.clients].at(-1);
    if (socket === undefined) {
      throw new Error('nobody is connected');
    }
    socket.send(JSON.stringify(frame));
  }

  /** A moment as Slack writes it; each call names a later one. */
  ts(ageMs = 0): string {
    this.clock = Math.max(this.clock + 1, Date.now());
    const at = this.clock - ageMs;
    return `${Math.floor(at / 1000)}.${String(at % 1000).padStart(3, '0')}000`;
  }

  /** What somebody wrote in a channel's thread without the bot hearing of it. */
  overheard(
    user: string,
    text: string,
    where: { threadTs?: string; ts?: string; [field: string]: unknown } = {},
  ): string {
    const { ts = this.ts(), threadTs = ts, ...fields } = where;
    this.heard.push({ channel: 'C1', user, text, ts, threadTs, ...fields });
    return ts;
  }

  /** The person pressed Slack's own Stop on the sign that the bot works. */
  pressStop(user: string, threadTs: string, channel = 'D1'): void {
    const envelopeId = `s-${this.ts()}`;
    this.unacknowledged.add(envelopeId);
    this.send({
      type: 'events_api',
      envelope_id: envelopeId,
      payload: {
        team_id: TEAM,
        authorizations: [
          { team_id: TEAM, user_id: this.listening().botUser, is_bot: true },
        ],
        event: {
          type: 'agent_session_stopped',
          channel,
          thread_ts: threadTs,
          user,
          event_ts: this.ts(),
          streaming_message_ts: [],
        },
      },
    });
  }

  /** What a person wrote to the bot; sending the same `ts` again is Slack's own retry. */
  write(
    user: string,
    text: string,
    where: {
      channel?: string;
      ts?: string;
      threadTs?: string;
      event?: object;
      botUser?: string;
    } = {},
  ): { ts: string } {
    const { channel = 'D1', ts = this.ts() } = where;
    const direct = channel.startsWith('D');
    if (!direct) {
      this.heard.push({
        channel,
        user,
        text,
        ts,
        threadTs: where.threadTs ?? ts,
      });
    }
    const envelopeId = `e-${this.ts()}`;
    this.unacknowledged.add(envelopeId);
    this.send({
      type: 'events_api',
      envelope_id: envelopeId,
      accepts_response_payload: false,
      payload: {
        team_id: TEAM,
        api_app_id: 'A1',
        authorizations: [
          {
            team_id: TEAM,
            user_id: where.botUser ?? this.listening().botUser,
            is_bot: true,
          },
        ],
        event: {
          type: direct ? 'message' : 'app_mention',
          ...(direct ? { channel_type: 'im' } : {}),
          user,
          text,
          ts,
          channel,
          ...(where.threadTs === undefined
            ? {}
            : { thread_ts: where.threadTs }),
          ...where.event,
        },
      },
    });
    return { ts };
  }

  /** A press on the button of a message the bot wrote. */
  press(
    user: string,
    message: PostedMessage,
    actionId: string,
    values: Record<string, Record<string, unknown>> = {},
  ): void {
    const pressed = message.buttons.find(
      (shown) => shown.actionId === actionId,
    );
    if (pressed === undefined) {
      throw new Error(`no button ${actionId} on "${message.text}"`);
    }
    const envelopeId = `i-${this.ts()}`;
    this.unacknowledged.add(envelopeId);
    this.send({
      type: 'interactive',
      envelope_id: envelopeId,
      payload: {
        type: 'block_actions',
        api_app_id: 'A1',
        user: { id: user, team_id: TEAM },
        team: { id: TEAM },
        container: { message_ts: message.ts, channel_id: message.channel },
        state: { values },
        actions: [{ action_id: actionId, value: pressed.value }],
      },
    });
  }

  /** The app of the newest connection. */
  private listening(): App {
    return this.appOf.get([...this.sockets.clients].at(-1)!) ?? APPS[0]!;
  }

  private get port(): number {
    return (this.http.address() as AddressInfo).port;
  }

  /** One page of a thread as Slack gives it: its first message comes with each, whatever `oldest` says. */
  private threadPage(fields: Record<string, string>): object {
    const {
      channel,
      ts: threadTs,
      oldest = '0',
      latest = '9'.repeat(12),
    } = fields;
    const thread = [
      ...this.heard,
      ...this.messages.map(({ ts, text, ...message }) => ({
        ts,
        text,
        channel: message.channel,
        threadTs: message.threadTs ?? ts,
        user: this.listening().botUser,
        bot_id: 'B1',
      })),
    ]
      .filter(
        (message) =>
          message.channel === channel && message.threadTs === threadTs,
      )
      .sort((a, b) => Number(a.ts) - Number(b.ts));
    const [root, ...replies] = thread;
    const asked = replies.filter(
      ({ ts }) => Number(ts) > Number(oldest) && Number(ts) < Number(latest),
    );
    const from = Number(fields.cursor ?? 0);
    const page = asked.slice(from, from + this.pageSize);
    return {
      messages: [...(root === undefined ? [] : [root]), ...page],
      has_more: from + this.pageSize < asked.length,
      response_metadata: {
        next_cursor:
          from + this.pageSize < asked.length
            ? String(from + this.pageSize)
            : '',
      },
    };
  }

  private async answer(request: IncomingMessage): Promise<{
    status: number;
    headers?: Record<string, string>;
    body: object;
  }> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }
    const fields = Object.fromEntries(
      new URLSearchParams(Buffer.concat(chunks).toString()),
    );
    const method = methodOf(request);
    this.asked.set(method, (this.asked.get(method) ?? 0) + 1);
    const token = request.headers.authorization?.replace('Bearer ', '');
    const company = this.company.answer(method, token, fields);
    if (company !== null) {
      return { status: 200, body: company };
    }
    const app = APPS.find(({ appToken, botToken }) =>
      method === 'apps.connections.open'
        ? appToken === token
        : botToken === token,
    );
    const refusal =
      this.refusals.get(method) ??
      (app === undefined
        ? 'invalid_auth'
        : this.company.isGone(APPS.indexOf(app))
          ? 'account_inactive'
          : this.tokensEnded()
            ? 'token_revoked'
            : undefined);
    if (refusal !== undefined || app === undefined) {
      return { status: 200, body: { ok: false, error: refusal } };
    }
    switch (method) {
      case 'auth.test':
        return {
          status: 200,
          headers: { 'x-oauth-scopes': this.scopes.join(',') },
          body: {
            ok: true,
            team: 'Acme',
            team_id: this.teamId,
            user: this.company.handleOf(APPS.indexOf(app)) ?? app.name,
            user_id: app.botUser,
          },
        };
      case 'apps.connections.open':
        return {
          status: 200,
          body: {
            ok: true,
            url: `ws://127.0.0.1:${this.port}/link?app=${APPS.indexOf(app)}`,
          },
        };
      case 'users.conversations':
        return { status: 200, body: { ok: true, channels: this.channels } };
      case 'chat.postMessage': {
        const ts = this.ts();
        this.messages.push({
          channel: fields.channel!,
          ts,
          threadTs: fields.thread_ts ?? null,
          ...drawn(fields),
        });
        return { status: 200, body: { ok: true, ts } };
      }
      case 'chat.update': {
        const message = this.messages.find(({ ts }) => ts === fields.ts);
        Object.assign(message!, drawn(fields));
        this.edits.set(fields.ts!, [
          ...(this.edits.get(fields.ts!) ?? []),
          { at: Date.now(), shown: message!.shown },
        ]);
        return { status: 200, body: { ok: true, ts: fields.ts } };
      }
      case 'chat.delete': {
        const at = this.messages.findIndex(({ ts }) => ts === fields.ts);
        this.messages.splice(at, 1);
        return { status: 200, body: { ok: true, ts: fields.ts } };
      }
      case 'agents.sessions.setStatus': {
        const { thread_ts: thread, status } = fields;
        this.statuses.set(thread!, [
          ...(this.statuses.get(thread!) ?? []),
          status!,
        ]);
        return { status: 200, body: { ok: true, status } };
      }
      case 'reactions.add':
      case 'reactions.remove': {
        const names = this.reactions.get(fields.timestamp!) ?? new Set();
        this.reactions.set(fields.timestamp!, names);
        const changes = names.has(fields.name!) !== method.endsWith('add');
        if (!changes) {
          return {
            status: 200,
            body: {
              ok: false,
              error: method.endsWith('add') ? 'already_reacted' : 'no_reaction',
            },
          };
        }
        if (method.endsWith('add')) {
          names.add(fields.name!);
        } else {
          names.delete(fields.name!);
        }
        return { status: 200, body: { ok: true } };
      }
      case 'conversations.replies':
        return { status: 200, body: { ok: true, ...this.threadPage(fields) } };
      default:
        return { status: 200, body: { ok: false, error: 'unknown_method' } };
    }
  }
}

function methodOf(request: IncomingMessage): string {
  return request.url!.replace('/api/', '');
}

function drawn(
  fields: Record<string, string>,
): Pick<PostedMessage, 'text' | 'shown' | 'buttons'> {
  const blocks = JSON.parse(fields.blocks ?? '[]') as Block[];
  const buttons = blocks
    .flatMap(({ elements }) => elements ?? [])
    .filter(({ type }) => type === 'button')
    .map((button) => ({
      actionId: button.action_id!,
      value: button.value!,
      label: (button.text as { text: string }).text,
    }));
  return { text: fields.text!, shown: blocks.map(wordsOf).join('\n'), buttons };
}

function wordsOf(block: Block): string {
  const own = typeof block.text === 'string' ? block.text : block.text?.text;
  return [own, ...(block.elements ?? []).map(wordsOf)]
    .filter((words) => words !== undefined && words !== '')
    .join('\n');
}
