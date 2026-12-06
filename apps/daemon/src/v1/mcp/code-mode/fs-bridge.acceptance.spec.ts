import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import {
  CodeModeBroker,
  type CodeModeSink,
} from '../../agents/services/code-mode.broker';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import { HostToolResultLedger } from '../../agents/services/host-tool-result.ledger';
import { ProcessRegistry } from '../../agents/services/process-registry';
import type { ItemKind } from '../../runs/runs.types';
import type { UsageRegistryService } from '../../stats/services/usage-registry.service';
import type { McpTool, McpToolResult } from '../mcp.types';
import { McpServerService } from '../services/mcp-server.service';
import type { ToolFailureFlagsService } from '../services/tool-failure-flags.service';
import { BaseMcpTool } from '../tools/base-mcp-tool';
import { ExecuteTool } from '../tools/execute/execute.tool';
import { gatedForToolsMode } from '../tools/tools-mode-gate';
import type { ExecuteAnswer } from './code-mode.service';
import { CodeModeService } from './code-mode.service';
import { FilesCapability } from './files/files.capability';
import { SCRIPT_LIMITS, ScriptSandbox } from './script-sandbox';

const RUN_ID = '7f3a9c2e-4b1d-4e8a-9c3f-1a2b3c4d5e6f';
const MEMBER_ID = 'agent';
const EXECUTE_CALL = 'toolu_execute_1';
const MIB = 1024 * 1024;
const OUTSIDE_MESSAGE = 'outside the folders this chat may read';

const TASKS = [
  { id: 't1', title: 'Write the spec' },
  { id: 't2', title: 'Review the pull request' },
  { id: 't3', title: 'Ship it' },
];

class FakeTool extends BaseMcpTool {
  constructor(
    readonly name: string,
    private readonly description: string,
    private readonly handler: (args: Record<string, unknown>) => McpToolResult,
  ) {
    super();
  }

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return this.description;
  }

  protected inputSchema(): Record<string, unknown> {
    return { type: 'object', properties: {} };
  }

  protected run(args: Record<string, unknown>): Promise<McpToolResult> {
    return Promise.resolve(this.handler(args));
  }
}

const FAKE_TOOLS: BaseMcpTool[] = [
  new FakeTool('list_tasks', "Lists the board's tasks.", () => ({
    content: [
      {
        type: 'text',
        text: `${TASKS.length} cards match.\n\n${JSON.stringify(TASKS, null, 2)}`,
      },
    ],
    isError: false,
  })),
  new FakeTool('update_task', 'Changes one task on the board.', (args) => ({
    content: [{ type: 'text', text: JSON.stringify({ updated: args.id }) }],
    isError: false,
  })),
  new FakeTool('show_chart', 'Draws a chart in the chat.', () => ({
    content: [{ type: 'text', text: 'chart drawn' }],
    isError: false,
    images: [{ data: 'aGk=', mimeType: 'image/png' }],
  })),
];

const NO_TOOL_FLAGS = {
  answered: () => undefined,
  threw: () => undefined,
} as unknown as ToolFailureFlagsService;

const NO_USAGE_REGISTRY = {
  registerGeniroTools: async () => undefined,
} as unknown as UsageRegistryService;

const RUNTIME = { version: '0.0.0-acceptance' } as RuntimeInfo;

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

const NOTES_LINES = [
  'line 1',
  'line 2',
  'line 3',
  'line 4 with Needle',
  'line 5',
  'line 6',
];
const NOTES = NOTES_LINES.join('\n');

const CHAT_FOLDER: Record<string, string> = {
  '.gitignore': 'build/\n*.log\n',
  'notes.txt': NOTES,
  'hits.txt': 'hit 1\nhit 2\nhit 3\nhit 4\nhit 5\n',
  'main.ts': 'export const needle = 1;\n',
  'debug.log': 'needle in a log\n',
  'build/gen.ts': '// needle in build output\n',
  '.git/config': 'needle in git config\n',
  '.git/hook.ts': '// needle in git hook\n',
  'src/index.ts': 'export * from "./util/helpers";\n// needle again\n',
  'src/util/.gitignore': 'skip.ts\n',
  'src/util/helpers.ts': 'export function help() {\n  return 0;\n}\n',
  'src/util/skip.ts': '// needle in a skipped file\n',
};

const madeDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    madeDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  madeDirs.push(dir);
  return dir;
}

async function writeTree(dir: string, files: Record<string, string>) {
  await Promise.all(
    Object.entries(files).map(async ([rel, content]) => {
      const full = join(dir, rel);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, content);
    }),
  );
}

interface Fixture {
  root: string;
  outsideFile: string;
}

async function fixture(): Promise<Fixture> {
  const root = await makeDir('fs-bridge-root-');
  const outside = await makeDir('fs-bridge-outside-');
  const outsideFile = join(outside, 'secret.txt');
  await writeTree(outside, { 'secret.txt': 'outside secret\n' });
  await writeTree(root, CHAT_FOLDER);
  await symlink(outsideFile, join(root, 'link-out'));
  return { root, outsideFile };
}

type Reply = Record<string, unknown>;

interface RpcContent {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

interface Row {
  kind: ItemKind;
  payload: Record<string, unknown>;
}

interface ReadResult {
  path: string;
  content: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  truncated: boolean;
}

interface ListResult {
  path: string;
  entries: { name: string; type: string; size: number | null }[];
  truncated: boolean;
}

interface GlobResult {
  cwd: string;
  files: string[];
  truncated: boolean;
}

interface GrepResult {
  path: string;
  matches: { file: string; line: number; text: string }[];
  truncated: boolean;
}

async function post(
  server: McpServerService,
  payload: unknown,
): Promise<Reply> {
  const http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body: unknown = chunks.length
        ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
        : undefined;
      void server.handlePost(
        RUN_ID,
        MEMBER_ID,
        { raw: req, body, headers: req.headers } as unknown as FastifyRequest,
        { raw: res, hijack: () => {} } as unknown as FastifyReply,
      );
    });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  try {
    const res = await fetch(
      `http://127.0.0.1:${port}/v1/mcp/${RUN_ID}/${MEMBER_ID}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(payload),
      },
    );
    return JSON.parse(await res.text()) as Reply;
  } finally {
    http.close();
  }
}

function rpc(method: string, params: unknown): Reply {
  return { jsonrpc: '2.0', id: 1, method, params };
}

function executeCall(server: McpServerService, code: string): Promise<Reply> {
  return post(
    server,
    rpc('tools/call', { name: 'execute', arguments: { code } }),
  );
}

function contentOf(reply: Reply): RpcContent[] {
  return (reply.result as { content: RpcContent[] }).content;
}

function executeAnswerOf(reply: Reply): ExecuteAnswer {
  const text = contentOf(reply).find((part) => part.type === 'text')?.text;
  return JSON.parse(text ?? 'null') as ExecuteAnswer;
}

function listingOf(reply: Reply): { name: string; description: string }[] {
  return (reply.result as { tools: { name: string; description: string }[] })
    .tools;
}

function build(files: boolean) {
  const modes = new GeniroToolsModeService();
  if (files) {
    modes.set('code', { files: true });
  } else {
    modes.set('code');
  }
  const approvals = new ApprovalRegistry();
  const bus = new AgentEventBus();
  const codeMode = new CodeModeBroker();
  const processes = new ProcessRegistry();
  const scripts = new CodeModeService(
    sandbox,
    codeMode,
    approvals,
    NO_TOOL_FLAGS,
    bus,
    new FilesCapability(modes, processes),
  );
  const listed: BaseMcpTool[] = [...FAKE_TOOLS];
  const tools: McpTool[] = [
    new ExecuteTool(scripts, modes, () => listed),
    ...listed.map((tool) => gatedForToolsMode(tool, modes)),
  ];
  const server = new McpServerService(
    tools,
    RUNTIME,
    new HostToolResultLedger(),
    NO_TOOL_FLAGS,
    bus,
    NO_USAGE_REGISTRY,
  );
  return { server, codeMode, approvals };
}

interface FilesSinkOptions {
  decide?: (toolName: string) => boolean | null;
}

function lendFilesSink(
  codeMode: CodeModeBroker,
  root: string,
  options: FilesSinkOptions = {},
) {
  const rows: Row[] = [];
  let seq = 0;
  const sink: CodeModeSink = {
    toolCallDeadlineMs: () => null,
    toolOutputLimitChars: () => null,
    decide: (_caller, name) => (options.decide ?? (() => true))(name),
    folder: () => root,
    persist: (_caller, kind, _role, payload) => {
      rows.push({ kind, payload });
      seq += 1;
      return Promise.resolve(seq);
    },
    announceAwaiting: () => {},
    openExecuteCall: () => EXECUTE_CALL,
    deliverLater: () => Promise.resolve(),
  };
  codeMode.register(RUN_ID, MEMBER_ID, sink);
  return { rows };
}

describe('fs bridge — reading and searching files', () => {
  it('answers fs.read, fs.list, fs.glob, fs.grep and fs.describe with the contract shapes, and a read with offset and limit returns only that slice', async () => {
    const fx = await fixture();
    const realRoot = await realpath(fx.root);
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        const whole = await fs.read('notes.txt');
        const slice = await fs.read('notes.txt', { offset: 2, limit: 3 });
        const list = await fs.list('.');
        const glob = await fs.glob('**/*.ts');
        const grep = await fs.grep('needle', { ignoreCase: true });
        const described = await fs.describe('read');
        return { whole, slice, list, glob, grep, described };
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toBeUndefined();
    const result = answer.result as {
      whole: ReadResult;
      slice: ReadResult;
      list: ListResult;
      glob: GlobResult;
      grep: GrepResult;
      described: string;
    };
    expect(result.whole).toEqual({
      path: join(realRoot, 'notes.txt'),
      content: NOTES,
      startLine: 1,
      endLine: 6,
      totalLines: 6,
      truncated: false,
    });
    expect(result.slice).toEqual({
      path: join(realRoot, 'notes.txt'),
      content: NOTES_LINES.slice(1, 4).join('\n'),
      startLine: 2,
      endLine: 4,
      totalLines: 6,
      truncated: true,
    });
    expect(result.list.path).toBe(realRoot);
    expect(result.list.truncated).toBe(false);
    expect(result.list.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'src', type: 'directory' }),
        { name: 'notes.txt', type: 'file', size: Buffer.byteLength(NOTES) },
        expect.objectContaining({ name: 'link-out', type: 'symlink' }),
      ]),
    );
    expect(result.glob).toEqual({
      cwd: realRoot,
      files: ['main.ts', 'src/index.ts', 'src/util/helpers.ts'],
      truncated: false,
    });
    expect(result.grep.path).toBe(realRoot);
    expect(result.grep.truncated).toBe(false);
    expect(result.grep.matches).toHaveLength(3);
    expect(result.grep.matches).toEqual(
      expect.arrayContaining([
        { file: 'main.ts', line: 1, text: 'export const needle = 1;' },
        { file: 'notes.txt', line: 4, text: 'line 4 with Needle' },
        { file: 'src/index.ts', line: 2, text: '// needle again' },
      ]),
    );
    expect(result.described).toMatch(/^fs\.read\(/);
  });
});

describe('fs bridge — the chat folders', () => {
  it('throws inside the script for a path outside the chat folders and for a symlink that escapes them, and the script goes on to a later call', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        let outsideError = null;
        try {
          await fs.read(${JSON.stringify(fx.outsideFile)});
        } catch (err) {
          outsideError = err.message;
        }
        let linkError = null;
        try {
          await fs.read('link-out');
        } catch (err) {
          linkError = err.message;
        }
        const later = await fs.read('notes.txt', { limit: 1 });
        return { outsideError, linkError, later: later.content };
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      outsideError: expect.stringContaining(OUTSIDE_MESSAGE),
      linkError: expect.stringContaining(OUTSIDE_MESSAGE),
      later: 'line 1',
    });
  });

  it('leaves out what the root and nested .gitignore files ignore, and never lists .git', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        return {
          ts: await fs.glob('**/*.ts'),
          all: await fs.glob('**/*'),
          needles: await fs.grep('needle'),
        };
      `,
    );

    const result = executeAnswerOf(reply).result as {
      ts: GlobResult;
      all: GlobResult;
      needles: GrepResult;
    };
    expect(result.ts.files).toEqual([
      'main.ts',
      'src/index.ts',
      'src/util/helpers.ts',
    ]);
    expect(result.all.files).toEqual(
      expect.arrayContaining(['main.ts', 'notes.txt', 'src/util/helpers.ts']),
    );
    const ignored = ['build/gen.ts', 'debug.log', 'src/util/skip.ts'];
    expect(result.all.files.filter((file) => ignored.includes(file))).toEqual(
      [],
    );
    expect(
      result.all.files.filter((file) => file.split('/')[0] === '.git'),
    ).toEqual([]);
    expect(
      [...new Set(result.needles.matches.map((match) => match.file))].sort(),
    ).toEqual(['main.ts', 'src/index.ts']);
  });
});

describe('fs bridge — approval', () => {
  it('runs reads, listings and searches without a card, even where the chat would ask about a Geniro tool', async () => {
    const fx = await fixture();
    const { server, codeMode, approvals } = build(true);
    const { rows } = lendFilesSink(codeMode, fx.root, {
      decide: () => null,
    });

    const reply = await executeCall(
      server,
      `
        const read = await fs.read('notes.txt', { limit: 1 });
        const listed = await fs.list('.');
        const globbed = await fs.glob('**/*.ts');
        const matched = await fs.grep('needle', { ignoreCase: true });
        return {
          read: read.content,
          listed: listed.entries.length > 0,
          globbed: globbed.files.length,
          matched: matched.matches.length,
        };
      `,
    );

    const answer = executeAnswerOf(reply);
    expect(answer.error).toBeUndefined();
    expect(answer.result).toEqual({
      read: 'line 1',
      listed: true,
      globbed: 3,
      matched: 3,
    });
    expect(rows.some((row) => row.kind === 'approval_request')).toBe(false);
    expect(approvals.listByRun(RUN_ID)).toEqual([]);
  });
});

describe('fs bridge — limits', () => {
  it('ends a script that reads more than the read budget with a thrown error naming the limit', async () => {
    const fx = await fixture();
    const bigFiles = Math.floor(SCRIPT_LIMITS.readBytes / MIB) + 2;
    const chunk = 'x'.repeat(MIB);
    await Promise.all(
      [...Array(bigFiles).keys()].map((i) =>
        writeFile(join(fx.root, `big-${i}.txt`), chunk),
      ),
    );
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        let read = 0;
        try {
          for (let i = 0; i < ${bigFiles}; i += 1) {
            await fs.read('big-' + i + '.txt');
            read += 1;
          }
          return { read, error: null };
        } catch (err) {
          return { read, error: err.message };
        }
      `,
    );

    expect(executeAnswerOf(reply).error).toBeUndefined();
    const result = executeAnswerOf(reply).result as {
      read: number;
      error: string | null;
    };
    expect(result.error).toMatch(/readBytes|limit/i);
    expect(result.read).toBeLessThan(bigFiles);
  }, 60_000);

  it('cuts a grep at maxResults and says it was truncated', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    lendFilesSink(codeMode, fx.root);

    const all = await executeCall(server, "return await fs.grep('hit');");
    const allResult = executeAnswerOf(all).result as GrepResult;
    expect(allResult.matches).toHaveLength(5);
    expect(allResult.truncated).toBe(false);

    const capped = await executeCall(
      server,
      "return await fs.grep('hit', { maxResults: 2 });",
    );
    expect(executeAnswerOf(capped).error).toBeUndefined();
    const cappedResult = executeAnswerOf(capped).result as GrepResult;
    expect(cappedResult.matches).toHaveLength(2);
    expect(cappedResult.truncated).toBe(true);
  });
});

describe('fs bridge — the transcript', () => {
  it('writes each fs call as a Read, LS, Glob or Grep row pair that names the execute call it belongs to', async () => {
    const fx = await fixture();
    const { server, codeMode } = build(true);
    const { rows } = lendFilesSink(codeMode, fx.root);

    const reply = await executeCall(
      server,
      `
        await fs.read('notes.txt', { offset: 2, limit: 2 });
        await fs.list('.');
        await fs.glob('**/*.ts');
        await fs.grep('needle', { ignoreCase: true });
        return 'done';
      `,
    );

    expect(executeAnswerOf(reply)).toMatchObject({ result: 'done' });
    const calls = rows.filter((row) => row.kind === 'tool_call');
    const results = rows.filter((row) => row.kind === 'tool_result');
    expect(rows.map((row) => row.kind)).toEqual(
      [...Array(4)].flatMap(() => ['tool_call', 'tool_result']),
    );
    expect(calls.map((row) => row.payload.name)).toEqual([
      'Read',
      'LS',
      'Glob',
      'Grep',
    ]);
    expect(results.map((row) => row.payload.name)).toEqual(
      calls.map((row) => row.payload.name),
    );
    expect(results.map((row) => row.payload.id)).toEqual(
      calls.map((row) => row.payload.id),
    );
    expect(calls[0]?.payload.input).toMatchObject({
      file_path: expect.stringContaining('notes.txt'),
      offset: 2,
      limit: 2,
    });
    expect(calls[1]?.payload.input).toHaveProperty('path');
    expect(calls[2]?.payload.input).toMatchObject({ pattern: '**/*.ts' });
    expect(calls[2]?.payload.input).toHaveProperty('path');
    expect(calls[3]?.payload.input).toMatchObject({
      pattern: 'needle',
      '-i': true,
    });
    expect(rows.every((row) => row.payload.parentCallId === EXECUTE_CALL)).toBe(
      true,
    );
    expect(results.every((row) => row.payload.isError === false)).toBe(true);
  });
});

describe('fs bridge — the flag', () => {
  it('defines no fs in a script and lists no fs line while the bridge is off, and lists its four functions when it is on', async () => {
    const fx = await fixture();
    const off = build(false);
    lendFilesSink(off.codeMode, fx.root);

    const typeOf = await executeCall(off.server, 'return typeof fs;');
    expect(executeAnswerOf(typeOf).result).toBe('undefined');
    const offExecute = listingOf(
      await post(off.server, rpc('tools/list', {})),
    ).find((tool) => tool.name === 'execute');
    expect(offExecute?.description).not.toMatch(/^fs\./m);

    const on = build(true);
    const onExecute = listingOf(
      await post(on.server, rpc('tools/list', {})),
    ).find((tool) => tool.name === 'execute');
    for (const name of ['read', 'list', 'glob', 'grep']) {
      expect(onExecute?.description).toMatch(
        new RegExp(`^fs\\.${name}\\(`, 'm'),
      );
    }
  });
});
