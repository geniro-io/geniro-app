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
        message: 'Geniro’s linear is left out of this turn.',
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
        <McpNotesRow message="Geniro's linear is left out of this turn: Not signed in. Fix it in Settings → MCP servers." />,
      );
    });

    const row = container.querySelector('[data-slot="mcp-notes-row"]');
    expect(row?.textContent).toContain(
      "Geniro's linear is left out of this turn",
    );
    const link = row?.querySelector('a');
    expect(link?.getAttribute('href')).toBe('#/settings/mcp');
    expect(link?.textContent).toBe('Open MCP servers');
  });
});
