import { describe, expect, it } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import type { Team, TeamMember } from '../teams.types';
import {
  configDirToken,
  firstLineOf,
  nameConfigDirLines,
  redactConfigDirs,
  redactConfigDirText,
} from './config-dir-redaction';

const WORK = '/Users/me/.claude-work';
const SPARE = '/Users/me/.claude-spare';
const CODEX = '/Users/me/.codex-b';
/** On no account the agent runs on now. */
const AWAY = '/Users/me/.codex-away';

const CURRENT: Team = teamOf([
  member('coder', {
    approval: 'ask',
    configDir: WORK,
    pool: [
      { agent: 'claude', configDir: SPARE },
      { agent: 'codex', configDir: CODEX },
    ],
    mcpByAccount: [
      { agent: 'claude', configDir: SPARE, mcpDisabled: ['github'] },
      { agent: 'codex', configDir: AWAY, mcpRegistryDisabled: ['global/x'] },
    ],
  }),
]);

const coderOf = (team: Team): TeamMember => team.members[0]!;

describe('config-dir redaction', () => {
  it('shows every agent and pool-member profile as the token naming its path', () => {
    const shown = redactConfigDirs(CURRENT);

    expect(JSON.stringify(shown)).not.toContain('/Users/me');
    expect(coderOf(shown)).toMatchObject({
      configDir: configDirToken(WORK),
      pool: [
        { configDir: configDirToken(SPARE) },
        { configDir: configDirToken(CODEX) },
      ],
      mcpByAccount: [
        { configDir: configDirToken(SPARE), mcpDisabled: ['github'] },
        { configDir: configDirToken(AWAY) },
      ],
    });
    expect(configDirToken(WORK)).toMatch(/^<set:[0-9a-f]{8}>$/);
    expect(configDirToken(WORK)).not.toBe(configDirToken(SPARE));
  });

  it('names the profile on each configDir line of an overlay diff, and leaves every other line', () => {
    const diff = [
      '@@ -1,3 +1,5 @@',
      ' allMembers:',
      '   claude:',
      `-    configDir: ${WORK}`,
      `+    configDir: "${SPARE}"`,
      `+      - configDir: ${CODEX}`,
      `+    extraInstructions: keep ${WORK}`,
    ].join('\n');

    expect(nameConfigDirLines(diff, (path) => `<${path.slice(-5)}>`)).toBe(
      [
        '@@ -1,3 +1,5 @@',
        ' allMembers:',
        '   claude:',
        '-    configDir: <-work>',
        '+    configDir: <spare>',
        '+      - configDir: <dex-b>',
        `+    extraInstructions: keep ${WORK}`,
      ].join('\n'),
    );
  });

  it('shows each path of a refusal as its token', () => {
    expect(
      redactConfigDirText(`Config directory does not exist: ${SPARE}`, CURRENT),
    ).toBe(`Config directory does not exist: ${configDirToken(SPARE)}`);
    expect(redactConfigDirText(AWAY, CURRENT)).toBe(configDirToken(AWAY));
  });

  it("keeps only a YAML error's first line, never the file lines it quotes", () => {
    const message =
      'A block sequence may not be used as an implicit map key at line 5, column 1:\n\n    configDir: /Users/u/.claude-work\n- bad: 1\n^\n';

    expect(firstLineOf(message)).toBe(
      'A block sequence may not be used as an implicit map key at line 5, column 1',
    );
  });
});
