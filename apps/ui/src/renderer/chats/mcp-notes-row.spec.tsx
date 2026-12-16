// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { McpNotesRow } from './mcp-notes-row';
import { isMcpNotesRow, readMcpNotes } from './system-payload';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
  window.location.hash = '';
});

const MANIFEST = { id: 'p-1', name: 'ManifestOS' };

function note(
  server: string,
  reason: string,
  extra: { copy?: string; project?: { id: string; name: string } } = {},
): Record<string, unknown> {
  return { server, reason, copy: null, ...extra };
}

function renderRow(notes: unknown[], message = 'm'): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <McpNotesRow
        message={message}
        notes={readMcpNotes({ message, mcpNotes: notes })}
      />,
    );
  });
  const row = container.querySelector<HTMLElement>(
    '[data-slot="mcp-notes-row"]',
  );
  expect(row).not.toBeNull();
  return row!;
}

const places = (row: HTMLElement): HTMLElement[] => [
  ...row.querySelectorAll<HTMLElement>('[data-slot="mcp-notes-place"]'),
];

describe('isMcpNotesRow', () => {
  it('recognises the note a turn writes for a Geniro server it left out or kept beside the CLI copy', () => {
    expect(
      isMcpNotesRow({
        message: 'linear skipped this turn: not signed in.',
        severity: 'warning',
        mcpNotes: [{ server: 'linear', copy: null, reason: 'Not signed in' }],
      }),
    ).toBe(true);
  });

  it('is false for a row with no notes, an empty list, or no payload object', () => {
    expect(isMcpNotesRow({ message: 'm' })).toBe(false);
    expect(isMcpNotesRow({ message: 'm', mcpNotes: [] })).toBe(false);
    expect(isMcpNotesRow(null)).toBe(false);
    expect(isMcpNotesRow('mcpNotes')).toBe(false);
  });
});

describe('readMcpNotes', () => {
  it('groups the servers by the list they are in, projects first, each server once with its first reason', () => {
    expect(
      readMcpNotes({
        message: 'm',
        mcpNotes: [
          note('linear', 'not signed in'),
          note('codegraph', 'command not found', { project: MANIFEST }),
          note('datadog-mcp', 'not signed in yet', {
            project: MANIFEST,
            copy: 'datadog-mcp',
          }),
          note('linear', 'not signed in', { copy: 'linear-work' }),
          note('linear', 'not signed in', { copy: 'linear' }),
        ],
      }),
    ).toEqual({
      places: [
        {
          project: MANIFEST,
          servers: [
            'codegraph (command not found)',
            'datadog-mcp (not signed in yet)',
          ],
        },
        { project: null, servers: ['linear (not signed in)'] },
      ],
      kept: ['datadog-mcp', 'linear'],
    });
  });

  it('reads an old row, with no project on any note, as global, and names a reasonless server alone', () => {
    expect(
      readMcpNotes({ message: 'm', mcpNotes: [note('linear', '')] }),
    ).toEqual({
      places: [{ project: null, servers: ['linear'] }],
      kept: [],
    });
  });

  it('reads a malformed project as none', () => {
    for (const project of [
      { id: 'p-1' },
      'ManifestOS',
      { id: 'p-1', name: '' },
    ]) {
      expect(
        readMcpNotes({
          message: 'm',
          mcpNotes: [{ server: 'codegraph', copy: null, reason: 'x', project }],
        }).places,
      ).toEqual([{ project: null, servers: ['codegraph (x)'] }]);
    }
  });

  it('names nothing for a row with no notes, or with notes that name no server', () => {
    const none = { places: [], kept: [] };
    expect(readMcpNotes({ message: 'm' })).toEqual(none);
    expect(readMcpNotes(null)).toEqual(none);
    expect(readMcpNotes({ message: 'm', mcpNotes: [{}, 'x'] })).toEqual(none);
  });
});

describe('McpNotesRow', () => {
  it('says which list each server is in, with that list’s link on the same line', () => {
    const row = renderRow([
      note('playwright', 'no answer in 30 s', { copy: 'playwright' }),
      note('google-docs', 'no answer in 30 s', {
        copy: 'google-docs',
        project: MANIFEST,
      }),
    ]);

    expect(row.textContent).toContain('Not working this turn:');
    const [project, global] = places(row);
    expect(project?.textContent).toBe(
      'ManifestOS project: google-docs (no answer in 30 s). Open ManifestOS MCP servers',
    );
    expect(global?.textContent).toBe(
      'Global: playwright (no answer in 30 s). Open global MCP servers',
    );
    expect(project?.querySelector('a')?.getAttribute('href')).toBe(
      '#/projects/p-1/settings',
    );
    expect(global?.querySelector('a')?.getAttribute('href')).toBe(
      '#/settings/mcp',
    );
    expect(row.textContent).toContain(
      'The CLI’s own copy stays on for playwright, google-docs.',
    );
    act(() => {
      global?.querySelector('a')?.click();
    });
    expect(window.location.hash).toBe('#/settings/mcp');
  });

  it('says nothing of the CLI copy when none stays on', () => {
    const row = renderRow([note('linear', 'not signed in')]);

    expect(row.textContent).not.toContain('stays on');
    expect(places(row)).toHaveLength(1);
  });

  it('keeps each link in the sentence’s flow, wrapping by words, never on a line of its own or cut', () => {
    const long = 'A very long project name that would widen the row on a phone';
    const row = renderRow([
      note('codegraph', 'command not found', {
        project: { id: 'a/b c', name: long },
      }),
      note('linear', 'not signed in'),
    ]);

    const links = [...row.querySelectorAll('a')];
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe(
      '#/projects/a%2Fb%20c/settings',
    );
    for (const link of links) {
      expect(link.className).not.toMatch(
        /\bblock\b|whitespace-nowrap|truncate/,
      );
      expect(link.className).toContain('is-hover:decoration-primary');
      expect(link.className).toContain('focus-outline');
    }
  });

  it('draws the daemon’s own line when the notes name no server', () => {
    const row = renderRow([{}], 'Some servers need you.');

    expect(row.textContent).toBe('Some servers need you.');
    expect(row.querySelector('a')).toBeNull();
  });

  it('puts the attention colour on the glyph only, and draws no box around the row', () => {
    const row = renderRow([note('linear', 'not signed in')]);

    expect(row.querySelector('svg')?.getAttribute('class')).toContain(
      'text-warning',
    );
    const text = row.querySelector('span.min-w-0');
    expect(text?.className).not.toContain('text-warning');
    expect(row.className).not.toContain('border');
    expect(row.className).not.toContain('bg-warning');
  });
});
