import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentKind } from '../../runs/runs.types';
import { CodexAdapter } from '../adapters/codex/codex.adapter';
import { CursorAcpAdapter } from '../adapters/cursor-acp/cursor-acp.adapter';
import { CLI_PATHS_ENV } from '../utils/agent-binary';
import { AgentAdapterRegistry } from './agent-adapter.registry';
import type { AgentMcpService } from './agent-mcp.service';
import { AgentVersionService } from './agent-version.service';
import { AgentVocabularyService } from './agent-vocabulary.service';
import { CacheResetService } from './cache-reset.service';
import { ContextWindowsService } from './context-windows.service';
import { EffortsService } from './efforts.service';
import { ModelParametersService } from './model-parameters.service';
import { ModelPriceService } from './model-price.service';
import { ModelVocabularyStore } from './model-vocabulary.store';
import { ModelsService } from './models.service';
import { ProcessRegistry } from './process-registry';
import type { SkillsService } from './skills.service';

// The renderer's PICKER_REFRESH_MS.
const POLL_SECONDS = 30;
const HALF_AN_HOUR_OF_POLLS = 60;
const START = Date.UTC(2026, 0, 1);

const LINES = (...messages: unknown[]): string =>
  messages.map((message) => `${JSON.stringify(message)}\n`).join('');

const CLIS = [
  {
    kind: AgentKind.Codex,
    answer: LINES(
      { id: 1, result: { userAgent: 'codex' } },
      { id: 2, result: { data: [{ id: 'gpt-next', displayName: 'Next' }] } },
    ),
  },
  {
    kind: AgentKind.CursorAgent,
    answer: LINES(
      { jsonrpc: '2.0', id: 1, result: { protocolVersion: 1 } },
      {
        jsonrpc: '2.0',
        id: 2,
        result: {
          sessionId: 's',
          models: {
            currentModelId: 'gpt-next',
            availableModels: [{ modelId: 'gpt-next', name: 'Next' }],
          },
        },
      },
    ),
  },
];

function scriptedCli(kind: AgentKind, answer: string) {
  const dir = mkdtempSync(join(tmpdir(), 'geniro-silent-cli-'));
  const binary = join(dir, kind);
  const file = (name: string) => join(dir, name);
  writeFileSync(file('version'), '1.0.0\n');
  writeFileSync(
    binary,
    [
      '#!/bin/sh',
      `if [ "$1" = "--version" ]; then cat '${file('version')}'; exit 0; fi`,
      `while read -r frame; do case "$frame" in *'"id":2'*) break ;; esac; done`,
      `reply=$(cat '${file('reply')}' 2>/dev/null)`,
      `echo start >> '${file('starts')}'`,
      `while [ -f '${file('hold')}' ]; do sleep 0.05; done`,
      `if [ -n "$reply" ]; then printf '%s\\n' "$reply"; fi`,
      '',
    ].join('\n'),
  );
  chmodSync(binary, 0o755);
  return {
    dir,
    binary,
    starts: (): number =>
      existsSync(file('starts'))
        ? readFileSync(file('starts'), 'utf8').trim().split('\n').length
        : 0,
    answers: () => writeFileSync(file('reply'), answer),
    goesSilent: () => rmSync(file('reply'), { force: true }),
    update: () => writeFileSync(file('version'), '1.1.0\n'),
    hold: () => writeFileSync(file('hold'), ''),
    release: () => rmSync(file('hold'), { force: true }),
  };
}

function daemon(kind: AgentKind, answer: string) {
  const cli = scriptedCli(kind, answer);
  vi.stubEnv(CLI_PATHS_ENV, JSON.stringify({ [kind]: cli.binary }));
  const store = new ModelVocabularyStore({ file: join(cli.dir, 'v.json') });
  const versions = new AgentVersionService();
  const processes = new ProcessRegistry();
  const shared = { versions, homeDir: cli.dir, probeRootDir: cli.dir };
  const adapters = new AgentAdapterRegistry([
    kind === AgentKind.Codex
      ? new CodexAdapter(shared)
      : new CursorAcpAdapter({
          ...shared,
          profileDir: cli.dir,
          vocabularyStore: store,
        }),
  ]);
  const models = new ModelsService(adapters, processes, versions, store);
  const efforts = new EffortsService(adapters, processes, versions);
  const windows = new ContextWindowsService(adapters, processes, versions);
  const parameters = new ModelParametersService(adapters, processes, versions);
  const vocabulary = new AgentVocabularyService(
    models,
    efforts,
    windows,
    parameters,
    new ModelPriceService(adapters),
  );
  const nothing = { clearCache: () => 0, forgetAgent: () => 0 };
  const reset = new CacheResetService(
    adapters,
    store,
    models,
    efforts,
    windows,
    parameters,
    nothing as unknown as AgentMcpService,
    nothing as unknown as SkillsService,
  );

  // A stale list is refreshed behind the answer, so a poll waits for that ask.
  const asks: Promise<unknown>[] = [];
  const adapter = adapters.for(kind);
  const listModels = adapter.listModels.bind(adapter);
  vi.spyOn(adapter, 'listModels').mockImplementation((input, options) => {
    const ask = listModels(input, options);
    asks.push(ask);
    return ask;
  });

  let second = 0;
  const startedAt: number[] = [];
  const poll = async (configDir: string | null = null): Promise<string[]> => {
    vi.setSystemTime(START + second * 1000);
    const before = cli.starts();
    const answerNow = await vocabulary.read(kind, null, configDir);
    await Promise.all(asks);
    for (let start = before; start < cli.starts(); start += 1) {
      startedAt.push(second);
    }
    second += POLL_SECONDS;
    return (answerNow.models ?? []).map((model) => model.id);
  };
  const pollTimes = async (count: number): Promise<string[]> => {
    let listed: string[] = [];
    for (let i = 0; i < count; i += 1) {
      listed = await poll();
    }
    return listed;
  };
  const at = (seconds: number): void => {
    second = seconds;
  };
  return { cli, poll, pollTimes, startedAt, reset, at };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each(CLIS)(
  'a $kind that does not answer its model list',
  { timeout: 60_000 },
  ({ kind, answer }) => {
    it('is started further and further apart while the picker stays open', async () => {
      const { pollTimes, startedAt } = daemon(kind, answer);

      await pollTimes(HALF_AN_HOUR_OF_POLLS);

      expect(startedAt).toEqual([0, 30, 90, 210, 450, 930]);
    });

    it('does not hold back a second account', async () => {
      const { cli, poll, pollTimes, startedAt } = daemon(kind, answer);
      await pollTimes(HALF_AN_HOUR_OF_POLLS);
      const second = mkdtempSync(join(cli.dir, 'profile-'));

      await poll(second);

      expect(startedAt.at(-1)).toBe(1800);
    });

    it('lists the models once it answers again, and a later silence starts from the short wait', async () => {
      const { cli, pollTimes, startedAt } = daemon(kind, answer);
      await pollTimes(HALF_AN_HOUR_OF_POLLS);

      cli.answers();
      expect(await pollTimes(4)).toContain('gpt-next');
      expect(startedAt.at(-1)).toBe(1890);

      cli.goesSilent();
      const before = startedAt.length;
      expect(await pollTimes(70)).toContain('gpt-next');

      const [first, second] = startedAt.slice(before);
      expect(second! - first!).toBe(POLL_SECONDS);
    });

    it.each([
      [
        'a sign-in',
        (world: ReturnType<typeof daemon>) =>
          void world.reset.forgetAgent(kind),
        0,
      ],
      [
        'Clear Agent Cache',
        (world: ReturnType<typeof daemon>) => void world.reset.clearAll(),
        // The running ask's empty answer is still served until the next poll.
        2 * POLL_SECONDS,
      ],
    ])(
      'is not held back by an ask that %s overtook',
      async (_name, change, after) => {
        const world = daemon(kind, answer);
        await world.pollTimes(3);
        world.cli.hold();
        const overtaken = world.poll();
        await vi.waitFor(() => expect(world.cli.starts()).toBe(3));

        change(world);
        world.cli.answers();
        world.cli.release();
        await overtaken;
        world.at(90 + after);

        expect(await world.poll()).toContain('gpt-next');
      },
    );

    it.each([
      [
        'Clear Agent Cache',
        (world: ReturnType<typeof daemon>) => void world.reset.clearAll(),
      ],
      [
        'a sign-in',
        (world: ReturnType<typeof daemon>) =>
          void world.reset.forgetAgent(kind),
      ],
      [
        'an update of the CLI',
        (world: ReturnType<typeof daemon>) => world.cli.update(),
      ],
    ])('is asked at once after %s', async (_name, change) => {
      const world = daemon(kind, answer);
      await world.pollTimes(HALF_AN_HOUR_OF_POLLS);
      world.cli.answers();

      change(world);

      // An updated version is noticed within the minute it is remembered for.
      expect(await world.pollTimes(3)).toContain('gpt-next');
      expect(world.startedAt.at(-1)).toBeLessThan(1890);
    });
  },
);
