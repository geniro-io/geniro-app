import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { RecommendationsPayload } from '../../agents/chat.types';
import type { ProjectDao } from '../../projects/dao/project.dao';
import { keepInProject } from '../__tests__/based-teams';
import { member, teamOf } from '../__tests__/team-builders';
import { RuleMoveCheckService } from './rule-move-check.service';
import type { TeamChangeLogService } from './team-change-log.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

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
  let store: TeamStoreService;
  let check: ReturnType<RuleMoveCheckService['for']>;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-rule-move-'));
    store = new TeamStoreService({ teamsDir: dir });
    await store.create(
      teamOf([member('reviewer')], { name: 'Dev' }),
      'dev-team',
    );
    const projects = {
      getById: (id: string) =>
        Promise.resolve(
          id === 'p1'
            ? {
                id,
                teamSlug: 'dev-team',
                instructions: null,
                instructionBlocks: JSON.stringify([
                  { id: 'b1', title: 'Checks', text: 'Run the acme checks.' },
                ]),
              }
            : null,
        ),
    } as unknown as ProjectDao;
    const em = { fork: () => ({}) } as unknown as EntityManager;
    check = new RuleMoveCheckService(
      em,
      {
        idsWrittenBy: () => Promise.resolve(new Set(['P-1'])),
      } as unknown as TeamChangeLogService,
      projects,
      new TeamOverlayService(store, projects, em),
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

  it("reads an overlay item's values from the project's team based on the card's team", async () => {
    await keepInProject(store, 'dev-team', 'p1', {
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

  it('answers not held for differences it cannot read, rather than failing the save', async () => {
    const { path } = await keepInProject(store, 'dev-team', 'p1');
    await writeFile(
      path,
      'name: Dev web\nproject: p1\nbasedOn: dev-team\nchanges: {}\nunread: it did not parse\n',
    );

    await expect(
      check.holds(item('overlay', 'effort: low'), 'dev-team'),
    ).resolves.toBe(false);
  });
});
