// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { McpNotesRow } from './mcp-notes-row';
import { isMcpNotesRow } from './system-payload';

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
});

function renderRow(message: string): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<McpNotesRow message={message} />);
  });
  const row = container.querySelector<HTMLElement>(
    '[data-slot="mcp-notes-row"]',
  );
  expect(row).not.toBeNull();
  return row!;
}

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

describe('McpNotesRow', () => {
  it('draws the daemon’s line as one compact service row, with a link to Settings → MCP servers', () => {
    const row = renderRow(
      'Not working this turn: codegraph (not signed in), neo4j-local (command not found).',
    );

    expect(row.querySelector('[data-slot="mcp-notes-row"]')).toBeNull();
    expect(row.textContent).toContain(
      'Not working this turn: codegraph (not signed in), neo4j-local (command not found).',
    );
    const link = row.querySelector('a');
    expect(link?.getAttribute('href')).toBe('#/settings/mcp');
    expect(link?.textContent).toBe('Open MCP servers');
  });

  it('puts the attention colour on the glyph only, and draws no box around the row', () => {
    const row = renderRow('Not working this turn: linear (not signed in).');

    expect(row.querySelector('svg')?.getAttribute('class')).toContain(
      'text-warning',
    );
    const text = row.querySelector('span.min-w-0');
    expect(text?.className).not.toContain('text-warning');
    expect(row.className).not.toContain('border');
    expect(row.className).not.toContain('bg-warning');
  });

  it('keeps one link, a real anchor that opens Settings → MCP servers, however long the line', () => {
    const row = renderRow(
      'Not working this turn: a2-dead (connection refused), a2-hang (no answer in 30 s), a2-slow (slow to answer), a2-none (key missing), a2-stdio (command not found). The CLI’s own copy stays on for a2-dead.',
    );

    expect(row.querySelectorAll('a')).toHaveLength(1);
    const link = row.querySelector('a');
    expect(link?.getAttribute('href')).toBe('#/settings/mcp');
    act(() => {
      link?.click();
    });
    expect(window.location.hash).toBe('#/settings/mcp');
    window.location.hash = '';
  });
});
