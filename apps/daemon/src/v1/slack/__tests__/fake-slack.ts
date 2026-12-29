import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import WebSocket, { WebSocketServer } from 'ws';

import { SLACK_BOT_SCOPES } from '../utils/slack-app';

export const APP_TOKEN = 'xapp-1-A1-0000000000-fakefakefake';
export const BOT_TOKEN = 'xoxb-0000000000-fakefakefake';
export const TEAM = 'T1';
export const BOT_USER = 'UBOT';

export interface PostedMessage {
  channel: string;
  ts: string;
  threadTs: string | null;
  text: string;
  /** The blocks as Slack got them, the text of each joined. */
  shown: string;
  buttons: { actionId: string; value: string; label: string }[];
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
  /** Events Geniro has not said it took. */
  readonly unacknowledged = new Set<string>();
  /** Answers by method, taken before the ordinary one: an error code. */
  readonly refusals = new Map<string, string>();
  scopes: readonly string[] = SLACK_BOT_SCOPES;
  teamId = TEAM;
  channels = [{ id: 'C1', name: 'dev', is_private: false }];
  connections = 0;
  private clock = 0;
  private readonly http = createServer((request, response) => {
    void this.answer(request).then(({ status, headers, body }) => {
      response.writeHead(status, {
        'content-type': 'application/json',
        ...headers,
      });
      response.end(JSON.stringify(body));
    });
  });
  private readonly sockets = new WebSocketServer({ server: this.http });

  constructor() {
    this.sockets.on('connection', (socket) => {
      this.connections += 1;
      socket.on('message', (data) => {
        const answer = JSON.parse((data as Buffer).toString()) as {
          envelope_id: string;
        };
        this.unacknowledged.delete(answer.envelope_id);
      });
      socket.send(
        JSON.stringify({
          type: 'hello',
          num_connections: this.sockets.clients.size,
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
    this.clock += 1;
    return `${Math.floor((Date.now() - ageMs) / 1000)}.${String(this.clock).padStart(6, '0')}`;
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
          { team_id: TEAM, user_id: where.botUser ?? BOT_USER, is_bot: true },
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
    this.send({
      type: 'interactive',
      envelope_id: `i-${this.ts()}`,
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

  private get port(): number {
    return (this.http.address() as AddressInfo).port;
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
    const method = request.url!.replace('/api/', '');
    const refusal =
      this.refusals.get(method) ??
      (request.headers.authorization ===
      `Bearer ${method === 'apps.connections.open' ? APP_TOKEN : BOT_TOKEN}`
        ? undefined
        : 'invalid_auth');
    if (refusal !== undefined) {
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
            user: 'geniro',
            user_id: BOT_USER,
          },
        };
      case 'apps.connections.open':
        return {
          status: 200,
          body: { ok: true, url: `ws://127.0.0.1:${this.port}/link` },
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
        return { status: 200, body: { ok: true, ts: fields.ts } };
      }
      default:
        return { status: 200, body: { ok: false, error: 'unknown_method' } };
    }
  }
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
