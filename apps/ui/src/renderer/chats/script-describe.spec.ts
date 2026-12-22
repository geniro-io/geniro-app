import { describe, expect, it } from 'vitest';

import {
  answerValueOf,
  clip,
  DEEPER,
  formatScriptDuration,
  MASKED_VALUE,
  maskSecrets,
  RESPONSE_PREVIEW_CHARS,
  responsePreview,
  summarizeCall,
  summarizeScript,
} from './script-describe';
import type { ScriptCallView, ScriptView } from './script-payload';

function call(
  tool: string,
  input: unknown,
  text: string | null = null,
  state: ScriptCallView['state'] = 'done',
): ScriptCallView {
  const pair = {
    call: {
      id: tool,
      runId: 'run-1',
      memberId: null,
      seq: 1,
      kind: 'tool_call' as const,
      role: null,
      payload: { id: tool, name: tool, input },
      createdAt: '2026-12-09T10:00:00.000Z',
    },
    result: null,
  };
  return { key: tool, pair, tool, state, input, text };
}

function view(
  calls: ScriptCallView[],
  description: string | null = null,
): ScriptView {
  return {
    status: 'done',
    code: 'return 1;',
    description,
    durationMs: null,
    calls,
    answer: null,
    text: null,
  };
}

const CREATED_CARD = `Created GEN-468 in Geniro.\n\n${JSON.stringify(
  { key: 'GEN-468', id: 'task-1', project: { id: 'proj-1' }, title: 'Fix it' },
  null,
  2,
)}`;

describe('answerValueOf', () => {
  it('reads a whole JSON answer', () => {
    expect(answerValueOf('{"a":1}')).toEqual({ a: 1 });
  });

  it('reads the JSON that runs to the end after a note', () => {
    expect(answerValueOf(CREATED_CARD)).toMatchObject({ key: 'GEN-468' });
  });

  it('reads nothing from plain text', () => {
    expect(answerValueOf('refused: no such project')).toBeNull();
  });
});

describe('maskSecrets', () => {
  it('masks every field named like a secret, at any depth', () => {
    expect(
      maskSecrets({
        token: 't',
        nested: { password: 'p', apiKey: 'k', secretKey: 's', Cookie: 'c' },
        list: [{ authorization: 'Bearer z', accessToken: 'a' }],
        title: 'kept',
      }),
    ).toEqual({
      token: MASKED_VALUE,
      nested: {
        password: MASKED_VALUE,
        apiKey: MASKED_VALUE,
        secretKey: MASKED_VALUE,
        Cookie: MASKED_VALUE,
      },
      list: [{ authorization: MASKED_VALUE, accessToken: MASKED_VALUE }],
      title: 'kept',
    });
  });

  it("keeps a board card's key and token counts readable", () => {
    expect(
      maskSecrets({ key: 'GEN-468', inputTokens: 1200, maxTokens: 64 }),
    ).toEqual({ key: 'GEN-468', inputTokens: 1200, maxTokens: 64 });
  });

  it('shows a structure nested past the depth it reads as "…", never unmasked', () => {
    let deep: unknown = { token: 'leak' };
    for (let level = 0; level < 8; level += 1) {
      deep = { inner: deep };
    }
    expect(JSON.stringify(maskSecrets(deep))).not.toContain('leak');
    expect(JSON.stringify(maskSecrets(deep))).toContain(DEEPER);
  });
});

describe('clip', () => {
  it('cuts a long value with an ellipsis on one line', () => {
    const cut = clip(`${'a'.repeat(70)}\nb`, 60);
    expect(cut).toHaveLength(60);
    expect(cut.endsWith('…')).toBe(true);
  });
});

describe('responsePreview', () => {
  it('caps a long answer', () => {
    const preview = responsePreview('x'.repeat(RESPONSE_PREVIEW_CHARS + 50));
    expect(preview).toHaveLength(RESPONSE_PREVIEW_CHARS + 1);
    expect(preview?.endsWith('…')).toBe(true);
  });

  it('masks a JSON answer', () => {
    expect(responsePreview('{"token":"abc"}')).toContain(MASKED_VALUE);
  });

  it('keeps the words before a JSON tail, and masks the tail', () => {
    expect(
      responsePreview('The user responded: use this\n{"token":"abc"}'),
    ).toBe(`The user responded: use this\n{\n  "token": "${MASKED_VALUE}"\n}`);
  });
});

describe('formatScriptDuration', () => {
  it('reads seconds under a minute and minutes past it', () => {
    expect(formatScriptDuration(1400)).toBe('1.4s');
    expect(formatScriptDuration(65_000)).toBe('1m 5s');
    expect(formatScriptDuration(59_950)).toBe('1m 0s');
    expect(formatScriptDuration(59_940)).toBe('59.9s');
  });
});

describe('summarizeCall', () => {
  it('names the card a create_task call made and links it', () => {
    const told = summarizeCall(
      call('create_task', { title: 'Fix it' }, CREATED_CARD),
    );
    expect(told.kind).toBe('create');
    expect(told.phrase).toBe('Created card GEN-468');
    expect(told.refs).toEqual([
      {
        kind: 'task',
        key: 'task:GEN-468',
        label: 'GEN-468',
        projectId: 'proj-1',
        taskId: 'task-1',
      },
    ]);
  });

  it('links every thread tell_threads reached', () => {
    const told = summarizeCall(
      call(
        'tell_threads',
        {},
        JSON.stringify({
          sent: [
            { to: 't1', runId: 'run-1', title: 'Review PR', outcome: 'woken' },
            { to: 't2', runId: 'run-2', title: 'Ship it', outcome: 'joined' },
          ],
          unresolved: [],
        }),
      ),
    );
    expect(told.phrase).toBe('Messaged 2 threads');
    expect(told.refs.map((ref) => ref.label)).toEqual(['Review PR', 'Ship it']);
  });

  it('counts what a read returned', () => {
    const told = summarizeCall(
      call(
        'read_command_center',
        {},
        JSON.stringify({ threads: [{}, {}, {}] }),
      ),
    );
    expect(told.phrase).toBe('Read the command center roster');
    expect(told.note).toBe('3 threads');
  });

  it('finds a pull request link anywhere in the answer', () => {
    const told = summarizeCall(
      call(
        'get_task',
        { task: 'GEN-1' },
        JSON.stringify({
          key: 'GEN-1',
          pr: { url: 'https://github.com/a/b/pull/9764' },
        }),
      ),
    );
    expect(told.refs).toContainEqual(
      expect.objectContaining({ kind: 'pr', label: 'PR #9764' }),
    );
  });

  it('names an unknown tool by its name and masks its arguments', () => {
    const told = summarizeCall(
      call('list_monitors', { token: 'abc', all: true }),
    );
    expect(told.phrase).toBe('Called list monitors');
    expect(told.args).toBe(`token: ${MASKED_VALUE} · all: true`);
  });

  it('reads no answer from a call that failed', () => {
    const told = summarizeCall(
      call('create_task', { title: 'Fix it' }, CREATED_CARD, 'failed'),
    );
    expect(told.phrase).toBe('Created card: Fix it');
    expect(told.refs).toEqual([]);
  });
});

describe('summarizeCall — the file rows a code-mode script runs', () => {
  const entries = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      name: `f${i}.ts`,
      type: 'file',
      size: 1,
    }));

  const readOf = (startLine: number, endLine: number, totalLines: number) =>
    JSON.stringify({
      path: '/work/src/app.ts',
      content: '…',
      startLine,
      endLine,
      totalLines,
      truncated: endLine < totalLines,
    });

  it('names the file a Read call read, by its name and how many lines it has', () => {
    const told = summarizeCall(
      call('Read', { file_path: '/work/src/app.ts' }, readOf(1, 120, 120)),
    );
    expect(told.kind).toBe('read');
    expect(told.phrase).toBe('Read file: app.ts');
    expect(told.note).toBe('120 lines');
  });

  it('names the window of lines a Read call read out of the whole file', () => {
    expect(
      summarizeCall(
        call(
          'Read',
          { file_path: 'app.ts', offset: 10, limit: 5 },
          readOf(10, 14, 3000),
        ),
      ).note,
    ).toBe('lines 10–14 of 3000');
    expect(
      summarizeCall(
        call('Read', { file_path: 'big.log' }, readOf(1, 2000, 90000)),
      ).note,
    ).toBe('lines 1–2000 of 90000');
  });

  it('says a Read window past the end of the file found no lines', () => {
    expect(
      summarizeCall(
        call('Read', { file_path: 'app.ts', offset: 50 }, readOf(50, 49, 40)),
      ).note,
    ).toBe('no lines from 50 of 40');
  });

  it('names the folder a LS call listed, with its entries', () => {
    const told = summarizeCall(
      call(
        'LS',
        { path: 'src' },
        JSON.stringify({
          path: '/work/src',
          entries: entries(14),
          truncated: false,
        }),
      ),
    );
    expect(told.kind).toBe('read');
    expect(told.phrase).toBe('Listed folder: src');
    expect(told.note).toBe('14 entries');
  });

  it('marks a LS answer that was cut short', () => {
    const told = summarizeCall(
      call(
        'LS',
        { path: 'src' },
        JSON.stringify({
          path: '/work/src',
          entries: entries(3),
          truncated: true,
        }),
      ),
    );
    expect(told.note).toBe('3 entries (truncated)');
  });

  it('names the pattern a Glob call matched, with its files', () => {
    const told = summarizeCall(
      call(
        'Glob',
        { pattern: '**/*.ts', path: 'src' },
        JSON.stringify({
          cwd: '/work',
          files: ['a.ts', 'b.ts', 'c.ts'],
          truncated: false,
        }),
      ),
    );
    expect(told.kind).toBe('read');
    expect(told.phrase).toBe('Found files: **/*.ts');
    expect(told.note).toBe('3 files');
  });

  it('names the command a Bash call ran, with its exit code', () => {
    const told = summarizeCall(
      call(
        'Bash',
        { command: 'pnpm test' },
        JSON.stringify({
          exitCode: 1,
          stdout: 'x',
          stderr: '',
          truncated: true,
          timedOut: false,
        }),
      ),
    );
    expect(told.kind).toBe('generic');
    expect(told.phrase).toBe('Ran command: pnpm test');
    expect(told.note).toBe('exit 1 (output truncated)');
  });

  it('says nothing of a Bash call that exited 0', () => {
    const told = summarizeCall(
      call(
        'Bash',
        { command: 'git status' },
        JSON.stringify({
          exitCode: 0,
          stdout: '',
          stderr: '',
          truncated: false,
          timedOut: false,
        }),
      ),
    );
    expect(told.phrase).toBe('Ran command: git status');
    expect(told.note).toBeNull();
  });

  it('says only that the output was cut for a Bash call that exited 0', () => {
    const told = summarizeCall(
      call(
        'Bash',
        { command: 'pnpm build' },
        JSON.stringify({
          exitCode: 0,
          stdout: 'x',
          stderr: '',
          truncated: true,
          timedOut: false,
        }),
      ),
    );
    expect(told.note).toBe('output truncated');
  });

  it('still names the exit code of a Bash call that failed', () => {
    const told = summarizeCall(
      call(
        'Bash',
        { command: 'pnpm lint' },
        JSON.stringify({
          exitCode: 2,
          stdout: '',
          stderr: 'error',
          truncated: false,
          timedOut: false,
        }),
      ),
    );
    expect(told.note).toBe('exit 2');
  });

  it.each([
    ['its time limit stopped', true, 'stopped at its time limit'],
    ['Stop cut off', false, 'stopped before it ended'],
  ])('says why a Bash call %s ended unknown', (_case, timedOut, note) => {
    const told = summarizeCall(
      call(
        'Bash',
        { command: 'sleep 9' },
        JSON.stringify({
          exitCode: null,
          stdout: 'partial',
          stderr: '',
          truncated: false,
          timedOut,
        }),
        'unknown',
      ),
    );
    expect(told.phrase).toBe('Ran command: sleep 9');
    expect(told.note).toBe(note);
  });

  it('says a Bash call was stopped at its time limit', () => {
    const told = summarizeCall(
      call(
        'Bash',
        { command: 'sleep 9' },
        JSON.stringify({
          exitCode: null,
          stdout: '',
          stderr: '',
          truncated: false,
          timedOut: true,
        }),
      ),
    );
    expect(told.note).toBe('stopped at its time limit');
  });

  it('names the pattern a Grep call searched for, with its matches', () => {
    const told = summarizeCall(
      call(
        'Grep',
        { pattern: 'TODO', path: 'src', '-i': true },
        JSON.stringify({
          path: '/work/src',
          matches: Array.from({ length: 7 }, (_, i) => ({
            file: `f${i}.ts`,
            line: 1,
            text: 'TODO',
          })),
          truncated: true,
        }),
      ),
    );
    expect(told.kind).toBe('read');
    expect(told.phrase).toBe('Searched files: TODO');
    expect(told.note).toBe('7 matches (truncated)');
  });

  it('names a file call still running, with no count yet', () => {
    const told = summarizeCall(
      call('Grep', { pattern: 'TODO' }, null, 'running'),
    );
    expect(told.phrase).toBe('Searched files: TODO');
    expect(told.note).toBeNull();
  });
});

describe('summarizeScript', () => {
  it("takes the agent's own description first", () => {
    expect(
      summarizeScript(view([call('list_tasks', {})], 'Find stale cards')).title,
    ).toBe('Find stale cards');
  });

  it('leads with the first call that changes something', () => {
    const summary = summarizeScript(
      view([
        call('read_command_center', {}, '{"threads":[]}'),
        call('start_thread', {
          title: 'Review PR #9764',
          project: 'ManifestOS',
        }),
      ]),
    );
    expect(summary.title).toBe('Started thread: Review PR #9764 and 1 more');
    expect(summary.kind).toBe('create');
  });

  it('leads with a change that was made, not an edit the script was refused', () => {
    const summary = summarizeScript(
      view([
        call(
          'Edit',
          { file_path: '/chat/notes.ts', old_string: 'a', new_string: 'b' },
          null,
          'denied',
        ),
        call(
          'Read',
          { file_path: '/chat/app.ts' },
          '{"path":"/chat/app.ts","startLine":1,"endLine":3,"totalLines":3}',
        ),
      ]),
    );
    expect(summary.title).toBe('Read file: app.ts and 1 more');
    expect(summary.kind).toBe('read');
  });

  it('leads with an edit that was made when another edit was refused', () => {
    const summary = summarizeScript(
      view([
        call(
          'Edit',
          { file_path: '/chat/notes.ts', old_string: 'a', new_string: 'b' },
          null,
          'denied',
        ),
        call(
          'Edit',
          { file_path: '/chat/app.ts', old_string: 'a', new_string: 'b' },
          '{"path":"/chat/app.ts","replacements":1}',
        ),
      ]),
    );
    expect(summary.title).toBe('Edited file: app.ts and 1 more');
    expect(summary.kind).toBe('change');
  });

  it('is a script when it made no call', () => {
    expect(summarizeScript(view([])).title).toBe('Script');
  });
});

describe('summarizeCall — a phrase for each tool the card knows', () => {
  it.each([
    ['update_task', { task: 'GEN-7' }, null, 'change', 'Updated card GEN-7'],
    ['delete_task', { task: 'GEN-7' }, null, 'delete', 'Deleted card GEN-7'],
    [
      'list_tasks',
      {},
      '[{"key":"GEN-1"},{"key":"GEN-2"}]',
      'read',
      'Listed cards',
    ],
    [
      'message_thread',
      { thread: 't33', text: 'hi' },
      null,
      'send',
      'Sent message to t33',
    ],
    [
      'archive_threads',
      {},
      '{"archived":[{"runId":"r1","title":"Old"}],"unresolved":[]}',
      'change',
      'Archived 1 thread',
    ],
    [
      'restore_threads',
      {},
      '{"restored":[{"runId":"r1","title":"Old"},{"runId":"r2","title":"Older"}],"unresolved":[]}',
      'change',
      'Restored 2 threads',
    ],
    [
      'list_threads',
      {},
      '{"threads":[{}],"nextPage":null}',
      'read',
      'Listed threads',
    ],
    ['call_agent', { agent: 'qa' }, null, 'send', 'Called agent: qa'],
    [
      'memory_search',
      { query: 'stand boot' },
      null,
      'read',
      'Searched memory: stand boot',
    ],
    [
      'memory_save',
      { title: 'A fact' },
      null,
      'create',
      'Saved to memory: A fact',
    ],
    [
      'memory_forget',
      { id: 'm12' },
      null,
      'delete',
      'Forgot memory entry: m12',
    ],
    [
      'knowledge_save',
      { title: 'Guide' },
      null,
      'create',
      'Saved knowledge: Guide',
    ],
    [
      'team_note',
      { title: 'Pitfall' },
      null,
      'create',
      'Wrote team note: Pitfall',
    ],
    [
      'milestone',
      { text: 'Found it' },
      null,
      'generic',
      'Marked a step: Found it',
    ],
    ['notify_user', { title: 'Done' }, null, 'send', 'Notified you: Done'],
    [
      'save_project',
      { name: 'Geniro' },
      null,
      'change',
      'Saved project: Geniro',
    ],
    ['delete_group', { name: 'Old' }, null, 'delete', 'Deleted group: Old'],
  ])('%s', (tool, input, answer, kind, phrase) => {
    const told = summarizeCall(call(tool, input, answer));
    expect(told.kind).toBe(kind);
    expect(told.phrase).toBe(phrase);
  });

  it('counts a bare-array answer', () => {
    expect(
      summarizeCall(call('list_tasks', {}, '[{"key":"GEN-1"},{"key":"GEN-2"}]'))
        .note,
    ).toBe('2 cards');
  });

  it('links the threads archive_threads reached', () => {
    expect(
      summarizeCall(
        call(
          'archive_threads',
          {},
          '{"archived":[{"runId":"r1","title":"Old"}]}',
        ),
      ).refs,
    ).toEqual([
      { kind: 'thread', key: 'thread:r1', label: 'Old', runId: 'r1' },
    ]);
  });
});

describe('summarizeCall — the file edits a code-mode script makes', () => {
  const PATH = '/chat/notes.ts';

  it('names the file an Edit changed, with no note for a single replacement', () => {
    const told = summarizeCall(
      call(
        'Edit',
        { file_path: PATH, old_string: 'a', new_string: 'b' },
        `{"path":"${PATH}","replacements":1}`,
      ),
    );

    expect(told).toMatchObject({
      kind: 'change',
      phrase: 'Edited file: notes.ts',
      note: null,
    });
  });

  it('counts the replacements an Edit made when there were several', () => {
    expect(
      summarizeCall(
        call(
          'Edit',
          {
            file_path: PATH,
            old_string: 'a',
            new_string: 'b',
            replace_all: true,
          },
          `{"path":"${PATH}","replacements":3}`,
        ),
      ).note,
    ).toBe('3 replacements');
  });

  it('shows only the path of an Edit, never the text it replaced', () => {
    expect(
      summarizeCall(
        call(
          'Edit',
          {
            file_path: PATH,
            old_string: 'const token = "old"',
            new_string: 'const token = "new"',
          },
          `{"path":"${PATH}","replacements":1}`,
        ),
      ).args,
    ).toBe(`file_path: ${PATH}`);
  });

  it('reads a Write that created a file as a creation, with its size', () => {
    expect(
      summarizeCall(
        call(
          'Write',
          { file_path: '/chat/docs/a.md', content: '# hi' },
          '{"path":"/chat/docs/a.md","created":true,"bytes":512}',
        ),
      ),
    ).toMatchObject({
      kind: 'create',
      phrase: 'Created file: a.md',
      note: '512 B',
    });
  });

  it('reads a Write over an existing file as a change, with its size in KB', () => {
    expect(
      summarizeCall(
        call(
          'Write',
          { file_path: '/chat/docs/a.md', content: 'x' },
          '{"path":"/chat/docs/a.md","created":false,"bytes":2048}',
        ),
      ),
    ).toMatchObject({
      kind: 'change',
      phrase: 'Wrote file: a.md',
      note: '2.0 KB',
    });
  });

  it('words an Edit the script was refused as refused, never as a change', () => {
    expect(
      summarizeCall(
        call(
          'Edit',
          { file_path: PATH, old_string: 'a', new_string: 'b' },
          null,
          'denied',
        ),
      ),
    ).toMatchObject({
      kind: 'generic',
      phrase: 'Edit refused: notes.ts',
      note: null,
    });
  });

  it('words an Edit that failed as failed, naming the file', () => {
    expect(
      summarizeCall(
        call(
          'Edit',
          { file_path: PATH, old_string: 'a', new_string: 'b' },
          null,
          'failed',
        ),
      ),
    ).toMatchObject({
      kind: 'generic',
      phrase: 'Edit failed: notes.ts',
    });
  });

  it('words an Edit nothing says the end of as unconfirmed, never as a change', () => {
    expect(
      summarizeCall(
        call(
          'Edit',
          { file_path: PATH, old_string: 'a', new_string: 'b' },
          null,
          'unknown',
        ),
      ),
    ).toMatchObject({
      kind: 'generic',
      phrase: 'Edit unconfirmed: notes.ts',
      note: null,
    });
  });

  it('words a Write that failed as failed, naming the file', () => {
    expect(
      summarizeCall(
        call(
          'Write',
          { file_path: '/chat/docs/a.md', content: '# hi' },
          null,
          'failed',
        ),
      ),
    ).toMatchObject({
      kind: 'generic',
      phrase: 'Write failed: a.md',
    });
  });

  it('names an edit still running without an answer', () => {
    expect(
      summarizeCall(
        call(
          'Edit',
          { file_path: PATH, old_string: 'a', new_string: 'b' },
          null,
          'running',
        ),
      ),
    ).toMatchObject({
      kind: 'change',
      phrase: 'Edited file: notes.ts',
      note: null,
    });
  });
});
