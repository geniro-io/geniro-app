import { describe, expect, it } from 'vitest';

import {
  answerValueOf,
  DEEPER,
  MASKED_VALUE,
  maskSecrets,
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
  it('reads the JSON that runs to the end after a note', () => {
    expect(answerValueOf(CREATED_CARD)).toMatchObject({ key: 'GEN-468' });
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

describe('responsePreview', () => {
  it('masks a JSON answer', () => {
    expect(responsePreview('{"token":"abc"}')).toContain(MASKED_VALUE);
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
  ])('%s', (tool, input, answer, kind, phrase) => {
    const told = summarizeCall(call(tool, input, answer));
    expect(told.kind).toBe(kind);
    expect(told.phrase).toBe(phrase);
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
});

describe('a script call of knowledge_read under another name for the handle', () => {
  it('names the document', () => {
    expect(
      summarizeCall(call('knowledge_read', { slug: 'release-checklist' }))
        .phrase,
    ).toBe('Read knowledge: release-checklist');
  });
});
