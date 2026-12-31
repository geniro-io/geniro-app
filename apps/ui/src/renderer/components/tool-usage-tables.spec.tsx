// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { ToolUsageTables } from './tool-usage-tables';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

const openRoot = mountRoots();

const rows = (el: HTMLElement, label: string): string[][] =>
  [
    ...el.querySelectorAll(
      `[role="table"][aria-label="${label}"] [role="rowgroup"]:last-child [role="row"]`,
    ),
  ].map((row) =>
    [...row.querySelectorAll('[role="cell"]')].map((c) => c.textContent ?? ''),
  );

const headers = (el: HTMLElement, label: string): string[] =>
  [
    ...el.querySelectorAll(
      `[role="table"][aria-label="${label}"] [role="columnheader"]`,
    ),
  ].map((h) => h.textContent ?? '');

describe('ToolUsageTables', () => {
  const tools = [
    {
      tool: 'Bash',
      mcpServer: null,
      calls: 200,
      errors: 5,
      avgMs: 10,
      totalMs: 33_120_000,
    },
    {
      tool: 'Edit',
      mcpServer: null,
      calls: 3,
      errors: 0,
      avgMs: null,
      totalMs: null,
    },
    {
      tool: 'Read',
      mcpServer: null,
      calls: 1000,
      errors: 1,
      avgMs: 1,
      totalMs: 60_000,
    },
  ];
  const servers = [
    { server: 'geniro', calls: 10, errors: 10, tools: 2, totalMs: 90_000 },
  ];

  it('draws errors as a share of calls, "<1%" for a real but tiny one', () => {
    const el = render(
      <ToolUsageTables tools={tools} mcpServers={servers} emptyLabel="none" />,
    );

    expect(rows(el, 'Tools').map((row) => row[2])).toEqual(['3%', '0%', '<1%']);
    expect(rows(el, 'MCP servers')[0]![2]).toBe('100%');
  });

  it('shows a long name whole on a phone, where no hover text can', () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('639'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      const el = render(
        <ToolUsageTables
          tools={tools}
          mcpServers={servers}
          emptyLabel="none"
        />,
      );
      const [name, calls] = el.querySelectorAll('[role="cell"]');
      expect(name!.classList.contains('truncate')).toBe(false);
      expect(name!.classList.contains('wrap-anywhere')).toBe(true);
      expect(calls!.classList.contains('truncate')).toBe(true);
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  it('draws the total time of every recorded call, a dash where the daemon reported none', () => {
    const el = render(
      <ToolUsageTables tools={tools} mcpServers={servers} emptyLabel="none" />,
    );

    expect(rows(el, 'Tools').map((row) => row[3])).toEqual([
      '9h 12m',
      '—',
      '1m',
    ]);
    expect(rows(el, 'MCP servers')[0]![3]).toBe('2m');
  });

  it('cuts a long list at twelve tools and counts the rest', () => {
    const many = Array.from({ length: 15 }, (_, index) => ({
      tool: `tool-${index}`,
      mcpServer: null,
      calls: 1,
      errors: 0,
      avgMs: null,
      totalMs: null,
    }));
    const el = render(
      <ToolUsageTables tools={many} mcpServers={[]} emptyLabel="none" />,
    );

    expect(rows(el, 'Tools').length).toBe(12);
    expect(el.textContent).toContain('+3 more tools');
  });

  it('drops the Time column on a phone', () => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('639'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      const el = render(
        <ToolUsageTables
          tools={tools}
          mcpServers={servers}
          emptyLabel="none"
        />,
      );
      expect(headers(el, 'Tools')).toEqual(['Name', 'Calls', 'Errors']);
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });
});
