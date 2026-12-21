import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { RecommendationsPayload } from '../../agents/chat.types';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { RuleMoveCheckService } from './rule-move-check.service';
import type { TeamChangeLogService } from './team-change-log.service';
import { TeamOverlayStoreService } from './team-overlay-store.service';

type Item = RecommendationsPayload['items'][number];

const item = (target: 'project' | 'overlay', change: string): Item =>
  ({
    id: target === 'project' ? 'P-1' : 'O-1',
    target,
    location: 'p1',
    change,
    movesWith: 'W-1',
  }) as Item;

describe('RuleMoveCheckService', () => {
  let dir: string;
  let overlays: TeamOverlayStoreService;
  let check: ReturnType<RuleMoveCheckService['for']>;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-rule-move-'));
    overlays = new TeamOverlayStoreService({ teamsDir: dir });
    check = new RuleMoveCheckService(
      { fork: () => ({}) } as unknown as EntityManager,
      {
        idsWrittenBy: () => Promise.resolve(new Set(['P-1'])),
      } as unknown as TeamChangeLogService,
      {
        getById: (id: string) =>
          Promise.resolve(
            id === 'p1'
              ? {
                  instructions: null,
                  instructionBlocks: JSON.stringify([
                    { id: 'b1', title: 'Checks', text: 'Run the acme checks.' },
                  ]),
                }
              : null,
          ),
      } as unknown as ProjectDao,
      overlays,
    ).for('analysis');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads a project item's text from that project's blocks as they stand", async () => {
    await expect(
      check.holds(item('project', 'Run the acme checks.'), 'dev-team'),
    ).resolves.toBe(true);
    await expect(
      check.holds(item('project', 'Run every check.'), 'dev-team'),
    ).resolves.toBe(false);
    await expect(
      check.holds(
        { ...item('project', 'Run the acme checks.'), location: 'gone' },
        'dev-team',
      ),
    ).resolves.toBe(false);
  });

  it("reads an overlay item's values from the card team's overlay for that project", async () => {
    await overlays.save('dev-team', 'p1', {
      members: { reviewer: { settings: { effort: 'low' } } },
    });

    await expect(
      check.holds(item('overlay', 'effort: low'), 'dev-team'),
    ).resolves.toBe(true);
    await expect(
      check.holds(item('overlay', 'effort: low'), 'other-team'),
    ).resolves.toBe(false);
    await expect(
      check.holds(item('overlay', 'effort: low'), null),
    ).resolves.toBe(false);
  });

  it('answers not held for an overlay file it cannot read, rather than failing the save', async () => {
    const path = overlays.pathOf('dev-team', 'p1');
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, 'members: [unclosed');

    await expect(
      check.holds(item('overlay', 'effort: low'), 'dev-team'),
    ).resolves.toBe(false);
  });

  it('passes the log reading through', async () => {
    await expect(check.written('analysis', 3)).resolves.toEqual(
      new Set(['P-1']),
    );
  });
});
