import { describe, expect, it } from 'vitest';

import { accountConfigDir, effectiveConfigDir } from './run-profile';

const PIN = {
  effective: '/profiles/team',
  source: '/repo/.claude/settings.local.json',
};

describe('effectiveConfigDir', () => {
  it('answers the chat’s own profile even when the folder carries a pin', () => {
    // What the CLI reads its CONFIGURATION from, and the pin does not reach
    // it: from one pinned folder on 2.1.247, `CLAUDE_CONFIG_DIR=<A>` loaded
    // profile A's 17 MCP servers and `<B>` profile B's 51 — the folder's own
    // `env.CLAUDE_CONFIG_DIR` never decided that. Point this at the pin and
    // the MCP panel goes back to listing servers the agent has not loaded.
    expect(
      effectiveConfigDir({
        configDir: '/profiles/personal',
        configDirPin: PIN,
      }),
    ).toBe('/profiles/personal');
  });

});

describe('accountConfigDir', () => {
  it('answers the PINNED profile — the account a turn actually ends up on', () => {
    // The correction, as a test, and the one this suite got backwards twice.
    // Measured 2026-08-28 on 2.1.247 with `CLAUDE_CONFIG_DIR` naming a
    // personal `max` profile for the whole run, asking `get_usage` every 12s:
    // from a folder pinning the team profile the reply was `max` at +4s…+25s
    // and `team` from +37s on, while from an UNPINNED folder it stayed `max`
    // for the full two minutes. The pin wins; it just wins late.
    //
    // Revert this to `run.configDir` and the header goes back to naming the
    // profile the user picked over plan limits belonging to another account —
    // which is the defect, reported three times.
    expect(
      accountConfigDir({ configDir: '/profiles/personal', configDirPin: PIN }),
    ).toBe('/profiles/team');
  });

  it('answers the chat’s own pick when nothing pins the folder', () => {
    expect(
      accountConfigDir({ configDir: '/profiles/personal', configDirPin: null }),
    ).toBe('/profiles/personal');
  });

});
