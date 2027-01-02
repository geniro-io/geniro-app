import { GeniroClient } from '../client.js';
import { GeniroError } from '../error.js';
import type { ChatFrame, Sent, Waiting } from '../types.js';
import type { Login, LoginStore } from './login-store.js';
import { type Command, HELP, parseCommand, UsageError } from './options.js';
import { openSshDoor } from './ssh-door.js';
import { chatLine, eventText, plain, waitingText } from './text.js';

export const EXIT = {
  done: 0,
  failed: 1,
  usage: 2,
  waiting: 3,
  keyRefused: 4,
  unreachable: 5,
  left: 130,
} as const;

/** What the command has of the process it runs in. */
export interface Console {
  out: (text: string) => void;
  /** Everything that is no answer: progress, questions, failures. */
  note: (text: string) => void;
  /** The access key: typed unseen in a terminal, or all of stdin. */
  readKey: () => Promise<string>;
  /** Asks the person at the terminal; null where there is none. */
  ask: ((question: string) => Promise<string>) | null;
  /** Aborts on Ctrl+C. */
  left: AbortSignal;
  logins: LoginStore;
}

export async function runCli(
  argv: readonly string[],
  io: Console,
): Promise<number> {
  try {
    const { command, json } = parseCommand(argv);
    return await run(command, json, io);
  } catch (error) {
    if (io.left.aborted) {
      return EXIT.left;
    }
    io.note(`${error instanceof Error ? error.message : String(error)}\n`);
    if (error instanceof UsageError) {
      io.note('See geniro --help\n');
    }
    return exitOf(error);
  }
}

function exitOf(error: unknown): number {
  if (error instanceof UsageError) {
    return EXIT.usage;
  }
  if (!(error instanceof GeniroError)) {
    return EXIT.failed;
  }
  if (error.status === 401 || error.code === 'READ_ONLY_KEY') {
    return EXIT.keyRefused;
  }
  if (error.passes || error.code === 'NOT_GENIRO') {
    return EXIT.unreachable;
  }
  return [400, 404].includes(error.status) || error.code === 'AMBIGUOUS'
    ? EXIT.usage
    : EXIT.failed;
}

async function run(
  command: Command,
  json: boolean,
  io: Console,
): Promise<number> {
  switch (command.name) {
    case 'help':
      io.out(HELP);
      return EXIT.done;
    case 'login':
      return login(command.at, io);
    case 'logout':
      await io.logins.remove();
      io.note(
        'Signed out here. The key itself works until it is revoked in Geniro.\n',
      );
      return EXIT.done;
    default: {
      const login = await io.logins.read();
      if (login === null) {
        throw new GeniroError(401, 'UNAUTHORIZED', 'Run geniro login first');
      }
      return withClient(login, (client) =>
        new Session(client, json, io).run(command),
      );
    }
  }
}

async function login(at: Login['at'], io: Console): Promise<number> {
  const key = (await io.readKey()).trim();
  if (!/^[\x21-\x7e]+$/.test(key)) {
    throw new UsageError('geniro login reads one access key from stdin');
  }
  await withClient({ at, key }, (client) =>
    client.list({ limit: 1 }, { signal: io.left }),
  );
  await io.logins.write({ at, key });
  io.note('Signed in.\n');
  return EXIT.done;
}

async function withClient<T>(
  { at, key }: Login,
  use: (client: GeniroClient) => Promise<T>,
): Promise<T> {
  if ('url' in at) {
    return use(new GeniroClient({ url: at.url, key }));
  }
  const door = await openSshDoor(at.ssh, at.port);
  try {
    return await use(new GeniroClient({ url: door.url, key }));
  } catch (error) {
    if (error instanceof GeniroError && error.status === 0) {
      throw new GeniroError(
        0,
        error.code,
        `Geniro does not answer at ${at.ssh}, port ${at.port} there. ${plain(door.said()) || 'Its service may be stopped'}`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    door.close();
  }
}

type ChatCommand = Exclude<Command, { name: 'help' | 'login' | 'logout' }>;

/** One command on the chats of a Geniro. */
class Session {
  constructor(
    private readonly client: GeniroClient,
    private readonly json: boolean,
    private readonly io: Console,
  ) {}

  async run(command: ChatCommand): Promise<number> {
    const { client } = this;
    const { left: signal } = this.io;
    switch (command.name) {
      case 'chat': {
        const { name: _name, ...asked } = command;
        const { id } = await this.landed(
          client.start(asked, { signal }),
          'The chat may have started all the same: geniro list',
        );
        if (!this.json) {
          this.io.note(`Chat ${id}\n`);
        }
        return this.follow(id, -1, { ownWords: false });
      }
      case 'send': {
        const { seq }: Sent = await this.landed(
          client.send(command.chat, command.message, { signal }),
          mayHaveArrived(command.chat),
        );
        return this.follow(command.chat, seq);
      }
      case 'watch':
        return this.follow(command.chat, command.after ?? -1);
      case 'read':
        return this.read(command.chat);
      case 'list': {
        const { name: _name, ...query } = command;
        const { chats, next } = await client.list(query, { signal });
        for (const chat of chats) {
          this.io.out(this.json ? line(chat) : chatLine(chat));
        }
        if (next !== null) {
          this.io.note(`Older ones: geniro list --before ${next}\n`);
        }
        return EXIT.done;
      }
      case 'answer':
        return this.told(
          await this.landed(
            client.answer(command.chat, command.question, command.answer, {
              signal,
            }),
            mayHaveArrived(command.chat),
          ),
          'Answered.',
        );
      case 'stop': {
        const stopped = await this.landed(
          client.stop(command.chat, { signal }),
          mayHaveArrived(command.chat),
        );
        return this.told(
          stopped,
          stopped.stopped ? 'Stopped.' : 'Nothing was running.',
        );
      }
    }
  }

  /** What the reader left waiting for may be done already, so they are told where to look. */
  private async landed<T>(asked: Promise<T>, look: string): Promise<T> {
    try {
      return await asked;
    } catch (error) {
      if (this.io.left.aborted) {
        this.io.note(`\nYou left before Geniro answered. ${look}\n`);
      }
      throw error;
    }
  }

  private told(answer: object, words: string): number {
    this.io.out(this.json ? line(answer) : `${words}\n`);
    return EXIT.done;
  }

  private async read(id: string): Promise<number> {
    for (let after = -1; ;) {
      const { events, next } = await this.client.read(
        id,
        { after, limit: 200 },
        { signal: this.io.left },
      );
      for (const event of events) {
        this.io.out(this.json ? line(event) : eventText(event));
      }
      if (next === null) {
        return EXIT.done;
      }
      after = next;
    }
  }

  /** Tells what happens until the turn ends, the agent waits with nobody to ask, or the reader leaves. */
  private async follow(
    id: string,
    after: number,
    { ownWords = true } = {},
  ): Promise<number> {
    const { left } = this.io;
    const told = new Set<string>();
    let seq = after;
    for await (const frame of this.client.follow(id, { after, signal: left })) {
      if (frame.event !== 'state') {
        seq = frame.seq;
        this.show(frame, ownWords);
        continue;
      }
      if (!frame.caughtUp || frame.data.status === 'running') {
        continue;
      }
      if (frame.data.status !== 'waiting') {
        return frame.data.status === 'completed' ? EXIT.done : EXIT.failed;
      }
      if (this.io.ask === null || this.json) {
        this.io.note(waitingText(id, frame.data.waiting));
        return EXIT.waiting;
      }
      await this.askPerson(id, frame.data.waiting, told);
    }
    this.io.note(
      `\nThe agent goes on. To see it again: geniro watch ${id}${seq < 0 ? '' : ` --after ${seq}`}\n`,
    );
    return EXIT.left;
  }

  private show(
    frame: Exclude<ChatFrame, { event: 'state' }>,
    ownWords: boolean,
  ): void {
    if (this.json) {
      this.io.out(line(frame));
      return;
    }
    switch (frame.event) {
      case 'message':
        if (ownWords || frame.data.role === 'assistant') {
          this.io.out(eventText(frame));
        }
        return;
      case 'question':
      case 'approval':
      case 'waiting_in_geniro':
        // The state after them says which of them still wait.
        return;
      default:
        this.io.note(eventText(frame));
    }
  }

  private async askPerson(
    id: string,
    waiting: readonly Waiting[],
    told: Set<string>,
  ): Promise<void> {
    for (const asked of waiting) {
      const { event, data } = asked;
      const name = event === 'waiting_in_geniro' ? event : data.id;
      if (told.has(name)) {
        continue;
      }
      told.add(name);
      this.io.note(eventText(asked));
      if (event === 'waiting_in_geniro') {
        continue;
      }
      const said = await this.io.ask!(
        event === 'question' ? 'Your answer: ' : 'Allow it once? [y/N] ',
      );
      if (this.io.left.aborted) {
        return;
      }
      try {
        await this.landed(
          this.client.answer(
            id,
            data.id,
            event === 'question'
              ? { answer: said }
              : { allow: /^y(es)?$/i.test(said.trim()) },
            { signal: this.io.left },
          ),
          mayHaveArrived(id),
        );
      } catch (error) {
        // Someone was quicker in Geniro: what they answered is what counts.
        if (!(error instanceof GeniroError && error.status === 409)) {
          throw error;
        }
        this.io.note(`${error.message}\n`);
      }
    }
  }
}

function mayHaveArrived(chat: string): string {
  return `It may have arrived all the same: geniro watch ${chat}`;
}

function line(value: object): string {
  return `${JSON.stringify(value)}\n`;
}
