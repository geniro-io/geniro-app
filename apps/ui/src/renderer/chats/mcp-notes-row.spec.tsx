// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { McpNotesRow } from './mcp-notes-row';
import {
  isMcpNotesRow,
  type McpNotesPlaces,
  mcpNotesPlaces,
} from './system-payload';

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

const GLOBAL_ONLY: McpNotesPlaces = { projects: [], global: true };

function renderRow(
  message: string,
  places: McpNotesPlaces = GLOBAL_ONLY,
): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(<McpNotesRow message={message} places={places} />);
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

describe('mcpNotesPlaces', () => {
  it('names each project whose own server a note names, once, and global when a note names a global server', () => {
    const project = { id: 'p-1', name: 'ManifestOS' };

    expect(
      mcpNotesPlaces({
        message: 'm',
        mcpNotes: [
          {
            server: 'codegraph',
            copy: null,
            reason: 'command not found',
            project,
          },
          {
            server: 'datadog-mcp',
            copy: 'datadog-mcp',
            reason: 'not signed in yet',
            project,
          },
          { server: 'linear', copy: null, reason: 'not signed in' },
        ],
      }),
    ).toEqual({ projects: [project], global: true });
  });

  it('reads an old row, with no project on any note, as global only', () => {
    expect(
      mcpNotesPlaces({
        message: 'm',
        mcpNotes: [{ server: 'linear', copy: null, reason: 'not signed in' }],
      }),
    ).toEqual({ projects: [], global: true });
  });

  it('reads a malformed project as none', () => {
    for (const project of [
      { id: 'p-1' },
      'ManifestOS',
      { id: 'p-1', name: '' },
    ]) {
      expect(
        mcpNotesPlaces({
          message: 'm',
          mcpNotes: [{ server: 'codegraph', copy: null, reason: 'x', project }],
        }),
      ).toEqual({ projects: [], global: true });
    }
  });

  it('names nothing for a row with no notes', () => {
    expect(mcpNotesPlaces({ message: 'm' })).toEqual({
      projects: [],
      global: false,
    });
    expect(mcpNotesPlaces(null)).toEqual({ projects: [], global: false });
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

  it('links a project server to its project’s Settings tab, labelled with the project', () => {
    const row = renderRow(
      'Not working this turn: codegraph in ManifestOS (command not found).',
      { projects: [{ id: 'p-1', name: 'ManifestOS' }], global: false },
    );

    const links = row.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('#/projects/p-1/settings');
    expect(links[0]?.textContent).toBe('Open ManifestOS MCP servers');
    act(() => {
      links[0]?.click();
    });
    expect(window.location.hash).toBe('#/projects/p-1/settings');
    window.location.hash = '';
  });

  it('encodes the project id in the link', () => {
    const row = renderRow('Not working this turn: codegraph in a/b c.', {
      projects: [{ id: 'a/b c', name: 'a/b c' }],
      global: false,
    });

    expect(row.querySelector('a')?.getAttribute('href')).toBe(
      '#/projects/a%2Fb%20c/settings',
    );
  });

  it('draws the project’s link first and the global one after it, when a row names both', () => {
    const row = renderRow(
      'Not working this turn: linear (not signed in), codegraph in ManifestOS (command not found).',
      { projects: [{ id: 'p-1', name: 'ManifestOS' }], global: true },
    );

    const links = row.querySelectorAll('a');
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe('#/projects/p-1/settings');
    expect(links[1]?.getAttribute('href')).toBe('#/settings/mcp');
    expect(links[1]?.textContent).toBe('Open MCP servers');
  });

  it('gives every link a hover tone and a focus ring, the global one and each project’s alike', () => {
    const row = renderRow(
      'Not working this turn: linear (not signed in), codegraph in ManifestOS (command not found).',
      { projects: [{ id: 'p-1', name: 'ManifestOS' }], global: true },
    );

    const links = [...row.querySelectorAll('a')];
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link.className).toContain('is-hover:decoration-primary');
      expect(link.className).toContain('decoration-primary/40');
      expect(link.className).toContain('focus-outline');
    }
  });

  it('cuts a long project name to one line, its full label in the title', () => {
    const name = 'A very long project name that would widen the row on a phone';
    const row = renderRow('Not working this turn: codegraph in A very long.', {
      projects: [{ id: 'p-1', name }],
      global: false,
    });

    const link = row.querySelector('a');
    expect(link?.getAttribute('title')).toBe(`Open ${name} MCP servers`);
    expect(link?.className).toContain('truncate');
    expect(link?.className).toContain('whitespace-nowrap');
  });
});
