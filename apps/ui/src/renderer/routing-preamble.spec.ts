import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Route } from './routing';
import { SETTINGS_SECTIONS } from './settings/settings-sections';

/**
 * Every view an address can name, and whether the preamble offers it. Typed as
 * the whole `Route` union, so a view added there is a type error here until it
 * is listed.
 */
const ROUTE_VIEWS: Record<Route['view'], boolean> = {
  chats: true,
  teams: true,
  agents: false,
  tasks: true,
  scheduled: false,
  projects: true,
  knowledge: true,
  mcp: true,
  'command-center': true,
  settings: true,
  stats: true,
  /** A phone page: on the desktop its address opens Chats, so the preamble does not offer it. */
  more: false,
};

const PREAMBLE_START =
  'function classicPreamble(lane: AnswerLane): string {\n  return `';

/**
 * The daemon's host preamble, read from its source: the UI imports no daemon
 * code, so the source text is the one thing both sides share. Its template
 * literal escapes every backtick, so those are unescaped before matching.
 */
function preamble(): string {
  const source = readFileSync(
    join(
      __dirname,
      '../../../daemon/src/v1/agents/utils/agent-instructions.ts',
    ),
    'utf8',
  );
  const start = source.indexOf(PREAMBLE_START);
  const end = source.indexOf('`;\n', start);
  if (start < 0 || end < 0) {
    throw new Error('classicPreamble is not in agent-instructions.ts');
  }
  return source
    .slice(start + PREAMBLE_START.length, end)
    .replaceAll('\\`', '`');
}

describe('the daemon preamble and the renderer agree on the screens an address opens', () => {
  const text = preamble();

  it('names an address for every Route view the preamble offers', () => {
    for (const [view, offered] of Object.entries(ROUTE_VIEWS)) {
      if (offered) {
        expect(text, view).toContain(`#/${view}`);
      }
    }
  });

  it('names no address whose view does not exist', () => {
    const named = [...text.matchAll(/#\/([a-z-]+)/g)].map(
      (match) => match[1] ?? '',
    );
    expect(named.length).toBeGreaterThan(0);
    for (const view of named) {
      expect(ROUTE_VIEWS, view).toHaveProperty(view);
    }
  });

  it('lists every settings section, and only real ones', () => {
    const list = /settings section \(([^)]*)\)/.exec(text);
    expect(list, 'the settings section list').not.toBeNull();
    const named = (list?.[1] ?? '').split(', ');
    expect([...named].sort()).toEqual([...SETTINGS_SECTIONS].sort());
  });
});
