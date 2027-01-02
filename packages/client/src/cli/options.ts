import { parseArgs } from 'node:util';

import type { Answer } from '../types.js';

export const HELP = `geniro — the chats of your Geniro, from a console

  geniro login <https://address>            the key is read from stdin
  geniro login --ssh you@server [--port N]  through your own ssh; N is Geniro's port there
  geniro logout

  geniro chat "…" --agent <name> [--project <name>]
  geniro list [--project <name>] [--limit N] [--before <page>]
  geniro read <chat>
  geniro watch <chat> [--after N]
  geniro send <chat> "…"
  geniro answer <chat> <question> "…" | --allow | --deny
  geniro stop <chat>

  --json   one JSON object on a line, and nothing else, on stdout

Exit codes: 0 done; 1 the agent failed or was stopped, or Geniro refused;
2 wrong arguments; 3 the agent waits for an answer; 4 the key is not accepted;
5 Geniro does not answer; 130 you left, and the agent goes on.
`;

/** The port of a Geniro on a server, unless its owner chose another. */
const SERVER_PORT = 47617;

export class UsageError extends Error {}

export type Command =
  | { name: 'help' }
  | { name: 'login'; at: { url: string } | { ssh: string; port: number } }
  | { name: 'logout' }
  | { name: 'chat'; agent: string; project?: string; message: string }
  | { name: 'list'; project?: string; limit?: number; before?: string }
  | { name: 'read'; chat: string }
  | { name: 'watch'; chat: string; after?: number }
  | { name: 'send'; chat: string; message: string }
  | { name: 'answer'; chat: string; question: string; answer: Answer }
  | { name: 'stop'; chat: string };

const OPTIONS = {
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  ssh: { type: 'string' },
  port: { type: 'string' },
  agent: { type: 'string' },
  project: { type: 'string' },
  limit: { type: 'string' },
  before: { type: 'string' },
  after: { type: 'string' },
  allow: { type: 'boolean' },
  deny: { type: 'boolean' },
} as const;

type OptionName = keyof typeof OPTIONS;

/** What each command takes beside `--json` and `--help`, and the words that follow its name. */
const TAKES: Record<
  Exclude<Command['name'], 'help'>,
  { words: string[]; optional?: number; options?: OptionName[] }
> = {
  login: { words: ['address'], optional: 1, options: ['ssh', 'port'] },
  logout: { words: [] },
  chat: { words: ['message'], options: ['agent', 'project'] },
  list: { words: [], options: ['project', 'limit', 'before'] },
  read: { words: ['chat'] },
  watch: { words: ['chat'], options: ['after'] },
  send: { words: ['chat', 'message'] },
  answer: {
    words: ['chat', 'question', 'answer'],
    optional: 1,
    options: ['allow', 'deny'],
  },
  stop: { words: ['chat'] },
};

export function parseCommand(argv: readonly string[]): {
  command: Command;
  json: boolean;
} {
  const { values, positionals } = parsed(argv);
  const { json = false, help = false, ...given } = values;
  const [name, ...words] = positionals;
  if (help || name === undefined || name === 'help') {
    return { command: { name: 'help' }, json };
  }
  if (!Object.hasOwn(TAKES, name)) {
    throw new UsageError(`There is no command ${name}`);
  }
  const takes = TAKES[name as keyof typeof TAKES];
  const stray = (Object.keys(given) as OptionName[]).find(
    (option) => takes.options?.includes(option) !== true,
  );
  if (stray !== undefined) {
    throw new UsageError(`geniro ${name} takes no --${stray}`);
  }
  if (words.length > takes.words.length) {
    throw new UsageError(
      `geniro ${name} got a word too many: ${words.at(-1)}. Put a text of several words in quotes`,
    );
  }
  const missing = takes.words[words.length];
  if (words.length < takes.words.length - (takes.optional ?? 0)) {
    throw new UsageError(`geniro ${name} needs the ${missing}`);
  }
  return {
    command: commandOf(name as keyof typeof TAKES, words, given),
    json,
  };
}

type Given = Omit<ReturnType<typeof parsed>['values'], 'json' | 'help'>;

function commandOf(
  name: keyof typeof TAKES,
  words: string[],
  given: Given,
): Command {
  const [first = '', second = '', third] = words;
  const project = given.project === undefined ? {} : { project: given.project };
  switch (name) {
    case 'login':
      return { name, at: addressOf(words[0], given) };
    case 'logout':
      return { name };
    case 'chat':
      if (given.agent === undefined) {
        throw new UsageError('geniro chat needs --agent <name>');
      }
      return { name, agent: given.agent, ...project, message: first };
    case 'list':
      return {
        name,
        ...project,
        ...(given.limit === undefined
          ? {}
          : { limit: wholeNumber('limit', given.limit) }),
        ...(given.before === undefined ? {} : { before: given.before }),
      };
    case 'watch':
      return {
        name,
        chat: first,
        ...(given.after === undefined
          ? {}
          : { after: wholeNumber('after', given.after) }),
      };
    case 'read':
    case 'stop':
      return { name, chat: first };
    case 'send':
      return { name, chat: first, message: second };
    case 'answer':
      return {
        name,
        chat: first,
        question: second,
        answer: answerOf(third, given),
      };
  }
}

function parsed(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: OPTIONS,
    });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
}

function addressOf(
  url: string | undefined,
  { ssh, port }: Given,
): { url: string } | { ssh: string; port: number } {
  if ((url === undefined) === (ssh === undefined)) {
    throw new UsageError('geniro login needs an address, or --ssh you@server');
  }
  if (ssh === undefined) {
    if (port !== undefined) {
      throw new UsageError('--port goes with --ssh; put it in the address');
    }
    return { url: url! };
  }
  if (!/^[^\s-]\S*$/.test(ssh)) {
    throw new UsageError(`${ssh} is not what you would type after ssh`);
  }
  return {
    ssh,
    port: port === undefined ? SERVER_PORT : wholeNumber('port', port),
  };
}

function answerOf(
  words: string | undefined,
  { allow = false, deny = false }: Given,
): Answer {
  if ([words !== undefined, allow, deny].filter(Boolean).length !== 1) {
    throw new UsageError(
      'geniro answer needs one of: the answer in quotes, --allow, --deny',
    );
  }
  return words === undefined ? { allow } : { answer: words };
}

function wholeNumber(option: string, value: string): number {
  if (!/^\d{1,15}$/.test(value)) {
    throw new UsageError(`--${option} takes a whole number`);
  }
  return Number(value);
}
