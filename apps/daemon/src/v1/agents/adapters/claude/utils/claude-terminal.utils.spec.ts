import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  claudeConversationGrewElsewhere,
  claudeTranscriptSize,
  isClaudeConversationInTerminal,
} from './claude-terminal.utils';

const STARTED = Date.UTC(2027, 0, 2, 4, 40, 57);
const SESSION = 'dad7d653-7b92-45e7-b2b8-cc4b410f7ee5';

let profile: string;

beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'claude-terminal-'));
  mkdirSync(join(profile, 'sessions'));
  mkdirSync(join(profile, 'projects', '-work'), { recursive: true });
});
afterEach(() => rmSync(profile, { recursive: true, force: true }));

/** A record as claude 2.1.354 writes it, its private fields left out. */
function record(pid: number, over: Record<string, unknown> = {}): void {
  writeFileSync(
    join(profile, 'sessions', `${pid}.json`),
    JSON.stringify({
      pid,
      sessionId: SESSION,
      cwd: '/work',
      startedAt: STARTED + 500,
      procStart: 'Sat Jan  2 04:40:57 2027',
      version: '2.1.354',
      kind: 'interactive',
      entrypoint: 'cli',
      status: 'idle',
      ...over,
    }),
  );
}

const inTerminal = (started: [number, number][]): Promise<boolean> =>
  isClaudeConversationInTerminal(
    [profile],
    SESSION,
    async (pids) => new Map(started.filter(([pid]) => pids.includes(pid))),
  );

describe('isClaudeConversationInTerminal', () => {
  it('sees the conversation a running terminal is in', async () => {
    record(100);
    expect(await inTerminal([[100, STARTED]])).toBe(true);
  });

  it('lets go of a record its killed terminal left behind', async () => {
    record(100);
    expect(await inTerminal([])).toBe(false);
  });

  it('lets go of a record whose pid another process took after a restart of the Mac', async () => {
    record(100);
    expect(await inTerminal([[100, STARTED + 3_600_000]])).toBe(false);
  });

  it('never takes Geniro’s own process, or a terminal in another conversation, for it', async () => {
    record(100, { entrypoint: 'sdk-cli' });
    record(101, { sessionId: 'another' });
    expect(
      await inTerminal([
        [100, STARTED],
        [101, STARTED],
      ]),
    ).toBe(false);
  });

  it('reads past a record it cannot parse and a profile with no records', async () => {
    writeFileSync(join(profile, 'sessions', '99.json'), '{"pid":');
    record(100);
    expect(await inTerminal([[100, STARTED]])).toBe(true);
    rmSync(join(profile, 'sessions'), { recursive: true });
    expect(await inTerminal([[100, STARTED]])).toBe(false);
  });
});

describe('claudeConversationGrewElsewhere', () => {
  const line = (entrypoint: string, text = 'hello'): string =>
    `${JSON.stringify({ type: 'user', message: { content: text }, entrypoint })}\n`;
  const write = (...lines: string[]): void =>
    writeFileSync(
      join(profile, 'projects', '-work', `${SESSION}.jsonl`),
      lines.join(''),
    );
  const grew = (from: number): Promise<boolean> =>
    claudeConversationGrewElsewhere([profile], SESSION, '/work', from);

  it('tells what was written in a terminal from Geniro’s own turns', async () => {
    write(line('sdk-cli'));
    const size = await claudeTranscriptSize([profile], SESSION, '/work');
    write(line('sdk-cli'), line('sdk-cli'));
    expect(await grew(size)).toBe(false);
    write(line('sdk-cli'), line('cli'), line('sdk-cli'));
    expect(await grew(size)).toBe(true);
  });

  it('does not count what the terminal wrote before the last turn began', async () => {
    write(line('cli'));
    const size = await claudeTranscriptSize([profile], SESSION, '/work');
    write(line('cli'), line('sdk-cli'));
    expect(await grew(size)).toBe(false);
  });

  it('is not misled by a message that quotes such a line', async () => {
    write(line('sdk-cli', line('cli')));
    expect(await grew(0)).toBe(false);
  });

  it('finds the terminal’s line where two reads of a long transcript meet', async () => {
    const own = line('sdk-cli', 'x'.repeat(1024 * 1024 - 120));
    for (let shift = 0; shift < 60; shift += 7) {
      write(own, line('cli', 'y'.repeat(shift)));
      expect(await grew(0)).toBe(true);
    }
  });
});
