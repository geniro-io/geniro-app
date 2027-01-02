import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { type DaemonHandle, MACHINE_IPC } from '../../../shared/contracts';
import {
  placeChat,
  prepareChatPlace,
  releaseChat,
} from '../../machine-chats/chat-place';
import { packChat, putChatCode, readChatCode } from '../chat-code';
import { bringChat, undoBring } from '../code-bring';
import { type AskMachine, sendChat, type SendRequest } from '../code-send';

export const RUN = '3f0f6c1e-8a0f-4c37-9a61-0d5f6c2b7a11';
export const OTHER_RUN = '8d3f7a52-4c1b-4e0d-b7a6-2f1e0c9d8b7a';

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();
}

/**
 * A folder of the user's Mac and a server beside it, each with real git: what
 * one asks the other goes through JSON, as it does over the bridge. `shelf` is
 * the repository both may know, served over HTTP; the server is refused while
 * `isShut`.
 */
export class MacAndServer {
  readonly root = realpathSync(mkdtempSync(join(tmpdir(), 'geniro-code-')));
  readonly data = join(this.root, 'data');
  readonly home = join(this.root, 'home');
  readonly mac = join(this.root, 'mac', 'shelf');
  readonly log: string[] = [];
  /** Bytes sent to the server and back. */
  sent = 0;
  got = 0;
  projects: { id: string; name: string; folder: string }[] = [];
  archived: string[] = [];
  /** Which folder the last start took its code from. */
  checkout: string | null = null;
  mayTake = false;
  isShut = false;
  /** Called as the server asks for the repository. */
  whenAsked: () => void = () => undefined;
  /** The second half of a start, as the server takes it. */
  placing: typeof placeChat = placeChat;
  shelfUrl = '';
  private handle!: DaemonHandle;
  private readonly servers: Server[] = [];

  async open(): Promise<void> {
    for (const dir of [this.data, this.home, dirname(this.mac)]) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(
      join(this.home, '.gitconfig'),
      '[user]\n  name = Spec\n  email = spec@example.invalid\n[init]\n  defaultBranch = main\n',
    );
    const shelf = await this.serve((path) => {
      this.whenAsked();
      return !this.isShut && existsSync(join(this.root, path))
        ? readFileSync(join(this.root, path))
        : null;
    });
    this.shelfUrl = `http://127.0.0.1:${shelf}/shelf.git`;
    const port = await this.serve((path, body) => {
      if (path === '/v1/machine-exchange/chats/finished') {
        return JSON.stringify({ archived: this.archived, unknown: [] });
      }
      if (body === null) {
        return JSON.stringify(this.projects);
      }
      const made = {
        id: `p${this.projects.length + 1}`,
        ...(body as { name: string; folder: string }),
      };
      this.projects.push(made);
      return JSON.stringify(made);
    });
    this.handle = { host: '127.0.0.1', port, token: 't' } as DaemonHandle;
  }

  close(): void {
    for (const server of this.servers) {
      server.closeAllConnections();
      server.close();
    }
    rmSync(this.root, { recursive: true, force: true });
  }

  /** A checkout of `shelf` on the Mac with one commit published. */
  clone(): void {
    git(this.root, 'init', '-q', '--bare', '-b', 'main', 'shelf.git');
    git(this.root, 'clone', '-q', 'shelf.git', this.mac);
    mkdirSync(join(this.mac, '.git', 'info'), { recursive: true });
    git(this.mac, 'checkout', '-qB', 'main');
    this.write('a.txt', '1\n2\n3\n4\n5\n6\n7\n');
    this.write('gone.txt', 'gone');
    this.write('apps/ui/page.txt', 'page');
    this.commit('first');
    this.publish();
    git(this.mac, 'remote', 'set-url', 'origin', this.shelfUrl);
    git(this.mac, 'remote', 'set-head', 'origin', 'main');
  }

  publish(from = this.mac): void {
    git(from, 'push', '-q', join(this.root, 'shelf.git'), 'HEAD:main');
    git(from, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(join(this.root, 'shelf.git'), 'update-server-info');
  }

  write(path: string, text: string, root = this.mac): void {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  commit(message: string, root = this.mac): string {
    git(root, 'add', '-A');
    git(root, 'commit', '-qm', message);
    return git(root, 'rev-parse', 'HEAD');
  }

  /** Everything of the user's repository a chat must leave as it was. */
  standing(root = this.mac): unknown {
    return {
      head: git(root, 'rev-parse', 'HEAD'),
      branch: git(root, 'branch', '--show-current'),
      index: git(root, 'diff', '--cached', '--raw'),
      stash: git(root, 'stash', 'list'),
    };
  }

  readonly ask: AskMachine = async (channel, args) => {
    const input: unknown = JSON.parse(JSON.stringify(args[0]));
    const answers: Record<string, () => Promise<unknown>> = {
      [MACHINE_IPC.prepareChat]: () => prepareChatPlace(input, this.handle),
      [MACHINE_IPC.putCode]: async () => {
        this.sent += Buffer.from(
          (input as { data: string }).data,
          'base64',
        ).length;
        await putChatCode(input);
      },
      [MACHINE_IPC.placeChat]: () => this.placing(input, this.handle),
      [MACHINE_IPC.packChat]: () => packChat(input),
      [MACHINE_IPC.readCode]: async () => {
        const piece = await readChatCode(input);
        this.got += Buffer.from(piece, 'base64').length;
        return piece;
      },
    };
    const said = await answers[channel]?.();
    return said === undefined
      ? undefined
      : (JSON.parse(JSON.stringify(said)) as unknown);
  };

  async send(request: Partial<SendRequest> = {}): ReturnType<typeof sendChat> {
    const sent = await sendChat(
      {
        runId: RUN,
        folder: this.mac,
        freshCopy: false,
        projectId: null,
        again: null,
        ...request,
      },
      {
        ask: this.ask,
        macId: 'this-mac',
        mayTake: () => this.mayTake,
        log: (message) => this.log.push(message),
      },
    );
    this.checkout = sent.checkout;
    return sent;
  }

  bring(
    place: Parameters<typeof bringChat>[0]['place'],
    folder = this.mac,
    runId = RUN,
  ): ReturnType<typeof bringChat> {
    return bringChat(
      { runId, folder, checkout: this.checkout, place },
      this.ask,
    );
  }

  undo(folder = this.mac): ReturnType<typeof undoBring> {
    return undoBring({ runId: RUN, folder, checkout: this.checkout });
  }

  release(runId = RUN): Promise<void> {
    return releaseChat(runId, () => this.handle);
  }

  private async serve(
    answer: (path: string, body: unknown) => string | Buffer | null,
  ): Promise<number> {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const { pathname } = new URL(req.url ?? '/', 'http://x');
        const said = answer(
          pathname,
          JSON.parse(Buffer.concat(chunks).toString() || 'null'),
        );
        if (said === null) {
          res.writeHead(404).end();
        } else {
          res.end(said);
        }
      });
    });
    this.servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    return (server.address() as AddressInfo).port;
  }
}
