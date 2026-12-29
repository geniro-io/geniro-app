import { describe, expect, it } from 'vitest';

import type { AcpToolCall } from '../../acp/acp.types';
import { readCursorPermission } from './cursor-permission.utils';

function asked(fields: Partial<AcpToolCall>): AcpToolCall {
  return {
    toolCallId: 't-1',
    name: '',
    status: 'pending',
    kind: 'other',
    rawInput: null,
    rawOutput: null,
    locations: null,
    ...fields,
  };
}

const text = (value: string): unknown => [
  { type: 'content', content: { type: 'text', text: value } },
];

/** An MCP request's text as cursor-agent 2026.12.23's `formatOperation` writes it. */
const fenced = (args: unknown): unknown =>
  text(`\`\`\`json\n${JSON.stringify(args, null, 2)}\n\`\`\``);

describe('readCursorPermission', () => {
  it('reads an MCP call’s arguments whole, a code fence inside one of them included', () => {
    const args = {
      title: 'Caption timing',
      body: 'Run:\n```json\n{"a": 1}\n```\nthen stop',
      labels: ['ui', 'phone'],
    };

    expect(
      readCursorPermission(
        asked({ name: 'linear-create_issue: create_issue' }),
        fenced(args),
      ),
    ).toEqual({ input: args });
  });

  it('says a call has no arguments instead of showing none without a word', () => {
    const shown = readCursorPermission(
      asked({ name: 'linear-list_teams: list_teams' }),
      fenced({}),
    );

    expect(shown?.input).toBeNull();
    expect(shown?.inputNote).toEqual(expect.any(String));
  });

  it.each([
    ['text that is not JSON', text('```json\nundefined\n```')],
    ['JSON cut short', text('```json\n{"title": "Cap')],
    ['a value that is no set of arguments', fenced(['a'])],
    [
      'two texts at once',
      [...(fenced({ a: 1 }) as unknown[]), ...(fenced({ b: 2 }) as unknown[])],
    ],
    ['no text at all', undefined],
  ])('shows no arguments and says so for %s', (_case, content) => {
    const shown = readCursorPermission(
      asked({ name: 'linear-create_issue: create_issue' }),
      content,
    );

    expect(shown?.input).toBeNull();
    expect(shown?.inputNote).toEqual(expect.any(String));
  });

  it('reads an edit as the file and both sides of the change', () => {
    expect(
      readCursorPermission(asked({ name: 'Edit `src/a.ts`', kind: 'edit' }), [
        { type: 'diff', path: 'src/a.ts', oldText: 'old', newText: 'new' },
      ]),
    ).toEqual({
      name: 'Edit',
      input: { file_path: 'src/a.ts', old_string: 'old', new_string: 'new' },
    });
  });

  it('reads a new file as the file and its contents', () => {
    expect(
      readCursorPermission(asked({ name: 'Write src/b.ts', kind: 'edit' }), [
        { type: 'diff', path: 'src/b.ts', oldText: null, newText: 'new' },
      ]),
    ).toEqual({
      name: 'Write',
      input: { file_path: 'src/b.ts', content: 'new' },
    });
  });

  it.each([
    [
      'execute',
      '`echo \\`date\\` && rm a`',
      { command: 'echo `date` && rm a' },
    ],
    ['edit', 'Delete `/repo/a b.ts`', { path: '/repo/a b.ts' }],
    ['read', 'Read `/etc/hosts`', { path: '/etc/hosts' }],
    ['fetch', 'Fetch https://example.com/a', { url: 'https://example.com/a' }],
    ['search', 'Web search: caption timing', { query: 'caption timing' }],
  ])('reads what a %s request names in its title %s', (kind, name, input) => {
    expect(
      readCursorPermission(asked({ name, kind }), text('Not in the allowlist')),
    ).toEqual({ input });
  });

  it.each([
    [
      'Allow web search?',
      'Search query: caption timing',
      { query: 'caption timing' },
    ],
    [
      'Allow web fetch?',
      'URL: https://example.com/a',
      { url: 'https://example.com/a' },
    ],
  ])('reads what a sub-agent’s "%s" asks about', (name, words, input) => {
    expect(readCursorPermission(asked({ name }), text(words))).toEqual({
      input,
    });
  });

  it('leaves a request that names no call to what was announced for it', () => {
    expect(
      readCursorPermission(asked({ kind: null, name: '' }), undefined),
    ).toBeNull();
  });
});
