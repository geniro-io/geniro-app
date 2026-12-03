import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TEAM_MODE_KEY_ID, teamModeKey } from './m0006-team-mode-key';
import { migrationBackups } from './migration-backups';

const team = (mode: string): string => `# kept as written
name: Crew
mode: ${mode}
members:
  - id: a # the only one
    name: A
    agent: claude
`;

const WITHOUT_MODE = `# kept as written
name: Crew
members:
  - id: a # the only one
    name: A
    agent: claude
`;

describe('0006-team-mode-key', () => {
  let userDataDir: string;
  let teams: string;

  beforeEach(() => {
    userDataDir = mkdtempSync(join(tmpdir(), 'geniro-m0006-'));
    teams = join(userDataDir, 'teams');
    mkdirSync(teams);
  });

  afterEach(() => {
    rmSync(userDataDir, { recursive: true, force: true });
  });

  const up = async (at = new Date('2026-12-01T10:00:00Z')): Promise<void> => {
    const backups = migrationBackups(userDataDir, TEAM_MODE_KEY_ID, at);
    await teamModeKey.up({ userDataDir, backup: backups.backup });
  };
  const read = (name: string): string =>
    readFileSync(join(teams, name), 'utf8');
  const backupFolders = (): string[] =>
    existsSync(join(userDataDir, 'backups'))
      ? readdirSync(join(userDataDir, 'backups')).filter((name) =>
          name.startsWith(TEAM_MODE_KEY_ID),
        )
      : [];
  const backupOf = (name: string): string =>
    readFileSync(
      join(userDataDir, 'backups', backupFolders()[0]!, 'teams', name),
      'utf8',
    );

  it('removes mode from a relay file and a lead file, keeping comments and the other keys, and backs both up', async () => {
    writeFileSync(join(teams, 'relay.team.yaml'), team('relay'));
    writeFileSync(join(teams, 'lead.team.yaml'), team('lead'));

    await up();

    expect(read('relay.team.yaml')).toBe(WITHOUT_MODE);
    expect(read('lead.team.yaml')).toBe(WITHOUT_MODE);
    expect(backupOf('relay.team.yaml')).toBe(team('relay'));
    expect(backupOf('lead.team.yaml')).toBe(team('lead'));
  });

  it('leaves a file without mode, an unparseable one and a non-map one as they are, and backs none up', async () => {
    writeFileSync(join(teams, 'plain.team.yaml'), WITHOUT_MODE);
    writeFileSync(join(teams, 'broken.team.yaml'), 'mode: [unclosed');
    writeFileSync(join(teams, 'list.team.yaml'), '- mode: lead\n');

    await up();

    expect(read('plain.team.yaml')).toBe(WITHOUT_MODE);
    expect(read('broken.team.yaml')).toBe('mode: [unclosed');
    expect(read('list.team.yaml')).toBe('- mode: lead\n');
    expect(backupFolders()).toEqual([]);
  });

  it('leaves files outside the top level of the library alone, and does nothing on a second run or without a library', async () => {
    mkdirSync(join(teams, '.backups'));
    writeFileSync(join(teams, '.backups', 'old.team.yaml'), team('lead'));
    writeFileSync(join(teams, 'relay.team.yaml'), team('relay'));
    await up();
    const converted = read('relay.team.yaml');

    await up(new Date('2026-12-01T11:00:00Z'));

    expect(readFileSync(join(teams, '.backups', 'old.team.yaml'), 'utf8')).toBe(
      team('lead'),
    );
    expect(read('relay.team.yaml')).toBe(converted);
    expect(backupFolders()).toHaveLength(1);
    rmSync(teams, { recursive: true });
    await expect(up()).resolves.toBeUndefined();
  });

  it('down puts the original back', async () => {
    writeFileSync(join(teams, 'relay.team.yaml'), team('relay'));
    await up();

    await teamModeKey.down({ userDataDir, backup: () => '' });

    expect(read('relay.team.yaml')).toBe(team('relay'));
  });

  it('down puts back the earliest copy when several runs backed the file up', async () => {
    writeFileSync(join(teams, 'crew.team.yaml'), team('relay'));
    await up(new Date('2026-12-01T10:00:00Z'));
    writeFileSync(join(teams, 'crew.team.yaml'), team('lead'));
    await up(new Date('2026-12-01T11:00:00Z'));
    expect(backupFolders()).toHaveLength(2);

    await teamModeKey.down({ userDataDir, backup: () => '' });

    expect(read('crew.team.yaml')).toBe(team('relay'));
  });
});
