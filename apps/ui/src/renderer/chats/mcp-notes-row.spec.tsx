// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { isMcpNotesRow, McpNotesRow } from './mcp-notes-row';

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
  it('shows the sentence with a link to Settings → MCP servers', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <McpNotesRow message="linear skipped this turn: not signed in." />,
      );
    });

    const row = container.querySelector('[data-slot="mcp-notes-row"]');
    expect(row?.textContent).toContain(
      'linear skipped this turn: not signed in.',
    );
    const link = row?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('#/settings/mcp');
    expect(link?.textContent).toBe('Open MCP servers');
  });

  it('keeps one link, a real anchor that opens Settings → MCP servers, however long the line', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        <McpNotesRow message="Not working this turn: a2-dead, a2-hang, a2-slow, a2-none, a2-stdio. The CLI’s own copy stays on for a2-dead." />,
      );
    });

    expect(container.querySelectorAll('a')).toHaveLength(1);
    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('#/settings/mcp');
    act(() => {
      link?.click();
    });
    expect(window.location.hash).toBe('#/settings/mcp');
    window.location.hash = '';
  });
});
