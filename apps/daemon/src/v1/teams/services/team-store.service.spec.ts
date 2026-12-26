import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { member, teamOf } from '../__tests__/team-builders';
import type { Team } from '../teams.types';
import type { AvatarStoreService } from './avatar-store.service';
import { TeamLibraryEventBus } from './team-library-events.bus';
import { TeamStoreService } from './team-store.service';

const WF: Team = teamOf(
  [
    member('coder'),
    member('reviewer', { agent: 'cursor-agent', approval: 'ask' }),
  ],
  { name: 'Review Team' },
);

const SOLO_YAML = (name: string, extra = ''): string =>
  `name: ${name}\nmembers:\n  - id: solo\n    name: solo\n    agent: claude\n${extra}triggers:\n  - kind: first-message\n    member: solo\n`;

describe('TeamStoreService', () => {
  let dir: string;
  let store: TeamStoreService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-teams-'));
    store = new TeamStoreService({ teamsDir: dir });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('creates a team deriving the slug from its name', async () => {
    const created = await store.create(WF);
    expect(created.slug).toBe('review-team');
    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      slug: 'review-team',
      name: 'Review Team',
      memberCount: 2,
      stageCount: 0,
    });
  });

  it('refuses a save whose stages loop back, and keeps one whose responsible member was deleted', async () => {
    await store.create(WF, 'review-team');
    await expect(
      store.save('review-team', {
        ...WF,
        stages: [
          { id: 'build', title: 'Build', goal: 'built', next: ['check'] },
          { id: 'check', title: 'Check', goal: 'ok', next: ['fix'] },
          { id: 'fix', title: 'Fix', goal: 'fixed', next: ['check'] },
        ],
      }),
    ).rejects.toMatchObject({ errorCode: 'STAGE_CYCLE' });

    await store.save('review-team', {
      ...WF,
      stages: [
        { id: 'build', title: 'Build', goal: 'built', responsible: ['gone'] },
      ],
    });
    expect(
      (await store.get('review-team')).team.stages?.[0]?.responsible,
    ).toEqual(['gone']);
  });

  it('refuses a save made from a copy older than the file, and accepts one from the current copy', async () => {
    const created = await store.create(WF, 'review-team');
    const elsewhere = await store.save('review-team', {
      ...WF,
      description: 'changed by an analysis',
    });

    await expect(
      store.save('review-team', { ...WF, name: 'Stale copy' }, created.hash),
    ).rejects.toMatchObject({ errorCode: 'TEAM_CHANGED' });
    expect((await store.get('review-team')).team.description).toBe(
      'changed by an analysis',
    );

    const saved = await store.save(
      'review-team',
      { ...WF, name: 'Fresh copy' },
      elsewhere.hash,
    );
    expect(saved.hash).toBe((await store.get('review-team')).hash);
    expect(saved.hash).not.toBe(elsewhere.hash);
  });

  it('lets only one of two saves from the same version win, even at the same moment', async () => {
    const created = await store.create(WF, 'review-team');

    const results = await Promise.allSettled([
      store.save('review-team', { ...WF, name: 'Builder' }, created.hash),
      store.save('review-team', { ...WF, name: 'Analysis' }, created.hash),
    ]);

    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect((await store.get('review-team')).team.name).toBe('Builder');
  });

  it('refuses a save quoting a version of a file deleted since, and does not re-create it', async () => {
    const created = await store.create(WF, 'review-team');
    await store.delete('review-team');

    await expect(
      store.save('review-team', WF, created.hash),
    ).rejects.toMatchObject({ errorCode: 'TEAM_CHANGED' });
    expect(await store.list()).toEqual([]);
  });

  it('summarizes the per-agent-kind breakdown in a stable order', async () => {
    // The card badges read agentCounts directly — assert it is a real tally
    // (three same-kind members count as 3, not deduped to 1) and that the order
    // follows TEAM_AGENT_KINDS (claude first) regardless of declaration
    // order, so a card's badges don't reshuffle between listings.
    await store.create(
      teamOf(
        [
          member('a', { agent: 'cursor-agent' }),
          member('b'),
          member('c'),
          member('d'),
        ],
        { name: 'Mixed Team' },
      ),
    );
    const [summary] = await store.list();
    expect(summary?.agentCounts).toEqual([
      { kind: 'claude', count: 3 },
      { kind: 'cursor-agent', count: 1 },
    ]);
    expect(summary?.memberCount).toBe(4);
  });

  it('counts the stages of a team in stageCount', async () => {
    await store.create({
      ...WF,
      stages: [
        { id: 'build', title: 'Build', goal: 'built', next: ['check'] },
        { id: 'check', title: 'Check', goal: 'ok' },
      ],
    });
    const [summary] = await store.list();
    expect(summary).toMatchObject({ memberCount: 2, stageCount: 2 });
  });

  it('draws the first six members, in team order, on the library card', async () => {
    const picture = {
      kind: 'picture' as const,
      value: `${'a'.repeat(64)}.png`,
    };
    await store.create(
      teamOf(
        [
          member('m1', { avatar: picture }),
          ...['m2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'].map((id) => member(id)),
        ],
        { name: 'Big Team' },
      ),
    );

    const [summary] = await store.list();

    expect(summary?.memberCount).toBe(8);
    expect(summary?.portrait.map((m) => m.id)).toEqual([
      'm1',
      'm2',
      'm3',
      'm4',
      'm5',
      'm6',
    ]);
    expect(summary?.portrait[0]).toMatchObject({ name: 'm1', avatar: picture });
  });

  describe('library change events', () => {
    it('announces every create, derived-slug create, save, import and delete, and nothing for a refused save', async () => {
      const events = new TeamLibraryEventBus();
      const seen: string[] = [];
      events.allChanges().subscribe(({ slug }) => seen.push(slug));
      const announced = new TeamStoreService(
        { teamsDir: dir },
        undefined,
        events,
      );

      const named = await announced.create(WF, 'named-team');
      await announced.create(WF);
      await announced.save('named-team', WF, named.hash);
      await expect(
        announced.save('named-team', WF, 'stale-hash'),
      ).rejects.toMatchObject({ errorCode: 'TEAM_CHANGED' });
      const external = join(dir, 'outside.team.yaml');
      await writeFile(external, SOLO_YAML('Outside'));
      const imported = await announced.importFrom(external);
      await announced.delete('named-team');

      expect(seen).toEqual([
        'named-team',
        'review-team',
        'named-team',
        imported.slug,
        'named-team',
      ]);
    });
  });

  describe('avatar sweep', () => {
    function storeWithSweep() {
      const sweep = vi.fn(async () => 0);
      const swept = new TeamStoreService({ teamsDir: dir }, {
        sweep,
      } as unknown as AvatarStoreService);
      return { swept, sweep };
    }

    const PICTURE = `${'a'.repeat(64)}.png`;
    const withPicture = (team: typeof WF): typeof WF => ({
      ...team,
      members: team.members.map((member, index) =>
        index === 0
          ? { ...member, avatar: { kind: 'picture', value: PICTURE } }
          : member,
      ),
    });

    it('hands the sweep only the pictures a save dropped', async () => {
      const { swept, sweep } = storeWithSweep();
      const created = await swept.create(withPicture(WF), 'review-team');

      const kept = await swept.save(
        'review-team',
        withPicture(WF),
        created.hash,
      );
      expect(sweep).toHaveBeenLastCalledWith(new Set());

      await swept.save('review-team', WF, kept.hash);
      expect(sweep).toHaveBeenLastCalledWith(new Set([PICTURE]));
    });

    it('does not sweep for a refused save, nor for a deleted team, whose copy keeps its pictures', async () => {
      const { swept, sweep } = storeWithSweep();
      await swept.create(withPicture(WF), 'review-team');

      await expect(
        swept.save('review-team', WF, 'stale-hash'),
      ).rejects.toMatchObject({ errorCode: 'TEAM_CHANGED' });
      expect(sweep).not.toHaveBeenCalled();

      await swept.delete('review-team');
      expect(sweep).not.toHaveBeenCalled();
    });

    it('does not run when the delete finds no team', async () => {
      const { swept, sweep } = storeWithSweep();

      await expect(swept.delete('nobody')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(sweep).not.toHaveBeenCalled();
    });
  });

  it('lists teams newest-updated first', async () => {
    // Deliberately make the ALPHABETICALLY-FIRST slug the OLDER file: an
    // alphabetical sort would return ['alpha', 'beta'], so this only passes
    // when the ordering truly follows the modification time.
    await store.create({ ...WF, name: 'Alpha' });
    await store.create({ ...WF, name: 'Beta' });
    await utimes(
      join(dir, 'alpha.team.yaml'),
      new Date(),
      new Date('2026-01-01T00:00:00Z'),
    );
    await utimes(
      join(dir, 'beta.team.yaml'),
      new Date(),
      new Date('2026-06-01T00:00:00Z'),
    );

    const slugs = (await store.list()).map((s) => s.slug);
    expect(slugs).toEqual(['beta', 'alpha']);
  });

  it('validates a team on create and on save with the team rules', async () => {
    const noTrigger = { ...WF, triggers: [] };
    const unknownTrigger: Team = {
      ...WF,
      triggers: [{ kind: 'first-message', member: 'ghost' }],
    };
    const twice = teamOf([member('coder'), member('coder')]);

    await expect(store.create(noTrigger)).rejects.toMatchObject({
      errorCode: 'TEAM_TRIGGER_COUNT',
    });
    await expect(store.create(unknownTrigger)).rejects.toMatchObject({
      errorCode: 'TEAM_TRIGGER_UNKNOWN',
    });
    await expect(store.save('team', twice)).rejects.toMatchObject({
      errorCode: 'TEAM_DUPLICATE_MEMBER',
    });
    expect(await readdir(dir)).toEqual([]);
  });

  it('suffixes the slug when the name collides', async () => {
    await store.create(WF);
    const second = await store.create(WF);
    expect(second.slug).toBe('review-team-2');
  });

  it('names the slug a create would derive without writing a file', async () => {
    await expect(store.freeDerivedSlug('Review Team')).resolves.toBe(
      'review-team',
    );
    await expect(readdir(dir)).resolves.toEqual([]);
    await store.create(WF);
    await expect(store.freeDerivedSlug('Review Team')).resolves.toBe(
      'review-team-2',
    );
    await expect(store.freeDerivedSlug('Runs')).resolves.toBe('runs-1');
    expect((await store.list()).map((w) => w.slug)).toEqual(['review-team']);
  });

  it('never lets concurrent creates with the same name silently share one file', async () => {
    // Rapid concurrent creates (e.g. a double-clicked "New team" button)
    // race through the derive-slug → exists-check → write sequence. Every
    // create must either succeed owning a distinct file that still holds the
    // team it was given, or reject with the TEAM_EXISTS conflict —
    // never silently overwrite / interleave another create's file. All
    // violation modes of that one contract are collected into a single
    // assertion because which mode manifests depends on fs scheduling.
    const copies: Team[] = [1, 2, 3].map((n) => ({
      ...WF,
      description: `copy ${n}`,
    }));
    const results = await Promise.allSettled(
      copies.map((wf) => store.create(wf)),
    );
    const violations: string[] = [];
    const slugs: string[] = [];
    for (const [i, result] of results.entries()) {
      if (result.status === 'rejected') {
        if (!(result.reason instanceof ConflictException)) {
          violations.push(
            `create of copy ${i + 1} rejected with a non-conflict error: ${String(result.reason)}`,
          );
        }
        continue;
      }
      const { slug, team } = result.value;
      if (slugs.includes(slug)) {
        violations.push(`two successful creates share the slug '${slug}'`);
      }
      slugs.push(slug);
      const got = await store.get(slug).catch((err: unknown) => {
        violations.push(`get('${slug}') failed after create: ${String(err)}`);
        return null;
      });
      if (got && got.team.description !== team.description) {
        violations.push(
          `'${slug}' holds '${String(got.team.description)}' instead of '${String(team.description)}'`,
        );
      }
    }
    if ((await store.list()).length !== slugs.length) {
      violations.push('library file count differs from successful creates');
    }
    expect(slugs.length).toBeGreaterThanOrEqual(1);
    expect(violations).toEqual([]);
  });

  it('can get() every team that list() returns, including hand-copied files with non-slug names', async () => {
    // The teams dir is a plain folder under userData — a user can drop a
    // hand-written file in with a name outside the slug charset. Whatever
    // list() decides to show must be openable: a listed slug that get()
    // rejects is a team the UI displays but can never open.
    await store.save('good', WF);
    await writeFile(
      join(dir, 'My-Team.team.yaml'),
      SOLO_YAML('my team'),
      'utf8',
    );
    const listed = await store.list();
    expect(listed.length).toBeGreaterThanOrEqual(1);
    for (const summary of listed) {
      const got = await store.get(summary.slug);
      expect(got.team.name).toBe(summary.name);
    }
  });

  describe('a slug a ROUTE owns is never handed to a team', () => {
    // A team named "Runs" would slugify to `runs`, and
    // `GET /v1/teams/runs` is the run list — Fastify matches the static
    // segment first, so the team would list and could never be opened.
    it('derives `runs-1` for a team named "Runs"', async () => {
      const created = await store.create({ ...WF, name: 'Runs' });
      expect(created.slug).toBe('runs-1');
      await expect(store.get('runs-1')).resolves.toMatchObject({
        team: { name: 'Runs' },
      });
    });

    it('steps past a taken `runs-1` to `runs-2`, never back to `runs`', async () => {
      const first = await store.create({ ...WF, name: 'Runs' });
      const second = await store.create({ ...WF, name: 'runs' });
      expect([first.slug, second.slug]).toEqual(['runs-1', 'runs-2']);
    });

    it('reserves `import` the same way', async () => {
      const created = await store.create({ ...WF, name: 'Import' });
      expect(created.slug).toBe('import-1');
    });

    it('imports a file named runs.team.yaml under `runs-1`', async () => {
      const outside = await mkdtemp(join(tmpdir(), 'geniro-import-'));
      const external = join(outside, 'runs.team.yaml');
      await writeFile(external, SOLO_YAML('runs'), 'utf8');
      try {
        const imported = await store.importFrom(external);
        expect(imported.slug).toBe('runs-1');
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });

    it('takes the slug from a file named before the rename (`*.geniro.yaml`)', async () => {
      const outside = await mkdtemp(join(tmpdir(), 'geniro-import-'));
      const external = join(outside, 'review-squad.geniro.yaml');
      await writeFile(external, SOLO_YAML('Something Else'), 'utf8');
      try {
        const imported = await store.importFrom(external);
        expect(imported.slug).toBe('review-squad');
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });

    it('refuses an EXPLICIT reserved slug rather than landing it elsewhere', async () => {
      await expect(store.create(WF, 'runs')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(await readdir(dir)).toEqual([]);
    });
  });

  // Import is how a team written by SOMEBODY ELSE arrives, which is the
  // case the refusal exists for: a NUL in instructions reaches claude's argv and
  // node refuses to spawn, so the member would fail every run.
  it('refuses to import a team whose member instructions carry a NUL', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'geniro-import-'));
    const external = join(outside, 'hostile.team.yaml');
    await writeFile(
      external,
      SOLO_YAML('hostile', '    instructions: "be \\0 helpful"\n'),
      'utf8',
    );
    try {
      await expect(store.importFrom(external)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('conflicts on an explicit duplicate slug', async () => {
    await store.create(WF, 'team');
    await expect(store.create(WF, 'team')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('save preserves hand-written comments in the existing file', async () => {
    await store.save('team', WF);
    const path = join(dir, 'team.team.yaml');
    const annotated = `# my precious team\n${await readFile(path, 'utf8')}`;
    await writeFile(path, annotated, 'utf8');

    const updated: Team = {
      ...WF,
      members: [{ ...WF.members[0]!, model: 'opus' }, WF.members[1]!],
    };
    await store.save('team', updated);
    const source = await readFile(path, 'utf8');
    expect(source).toContain('# my precious team');
    expect((await store.get('team')).team.members[0]?.model).toBe('opus');
  });

  it('has a team under its exact slug only, though the disk opens it under another letter case', async () => {
    await store.create(
      teamOf([member('lead')], { name: 'QA team' }),
      'qa-team',
    );

    expect(
      await Promise.all(
        ['qa-team', 'QA-Team', 'QA-TEAM', 'qa', '../qa-team'].map((slug) =>
          store.has(slug),
        ),
      ),
    ).toEqual([true, false, false, false, false]);
    expect(
      await new TeamStoreService({ teamsDir: join(dir, 'none') }).has(
        'qa-team',
      ),
    ).toBe(false);
  });

  it('rejects a path-traversal slug', async () => {
    await expect(store.get('../evil')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('deletes a team and 404s afterwards', async () => {
    await store.save('team', WF);
    await store.delete('team');
    await expect(store.get('team')).rejects.toBeInstanceOf(NotFoundException);
    await expect(store.delete('team')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('keeps a deleted team’s file in the backups, and never lists it again', async () => {
    await store.save('team', WF);
    const source = await readFile(join(dir, 'team.team.yaml'), 'utf8');

    await store.delete('team');

    expect(await readdir(dir)).toEqual(['.backups']);
    const [copy] = await readdir(join(dir, '.backups'));
    expect(await readFile(join(dir, '.backups', copy!), 'utf8')).toBe(source);

    const reopened = new TeamStoreService({ teamsDir: dir });
    expect(await reopened.list()).toEqual([]);
    expect(await reopened.listUnreadable()).toEqual([]);
    expect(await reopened.has('team')).toBe(false);
    await reopened.create(WF, 'team');
    expect((await reopened.list()).map(({ slug }) => slug)).toEqual(['team']);
  });

  it('keeps a broken file byte for byte before removing it, and touches no other', async () => {
    await store.save('good', WF);
    const good = await readFile(join(dir, 'good.team.yaml'));
    const broken = Buffer.from([0x6e, 0x3a, 0x20, 0xff, 0xfe, 0x5b, 0x0a]);
    await writeFile(join(dir, 'broken.team.yaml'), broken);
    expect((await store.listUnreadable()).map(({ slug }) => slug)).toEqual([
      'broken',
    ]);

    await store.delete('broken');

    expect(await store.listUnreadable()).toEqual([]);
    expect((await readdir(dir)).sort()).toEqual(['.backups', 'good.team.yaml']);
    const [copy, ...others] = await readdir(join(dir, '.backups'));
    expect(others).toEqual([]);
    expect(copy).toMatch(/^broken\..+\.yaml$/);
    expect(await readFile(join(dir, '.backups', copy!))).toEqual(broken);
    expect(await readFile(join(dir, 'good.team.yaml'))).toEqual(good);
  });

  it('gives one of two deletes at once the file and the other a 404, with one copy', async () => {
    await writeFile(join(dir, 'broken.team.yaml'), 'name: [', 'utf8');

    const answers = await Promise.allSettled([
      store.delete('broken'),
      store.delete('broken'),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(answers.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { statusCode: 404, errorCode: 'TEAM_NOT_FOUND' },
    });
    const copies = await readdir(join(dir, '.backups'));
    expect(copies).toHaveLength(1);
    expect(await readFile(join(dir, '.backups', copies[0]!), 'utf8')).toBe(
      'name: [',
    );
  });

  it('keeps the very file that left the library, not a reading of it', async () => {
    const path = join(dir, 'broken.team.yaml');
    await writeFile(path, 'name: [', 'utf8');
    const { ino } = await stat(path);

    await store.delete('broken');

    const [copy] = await readdir(join(dir, '.backups'));
    expect((await stat(join(dir, '.backups', copy!))).ino).toBe(ino);
  });

  it.each([
    ['relative', (target: string) => join('sources', target)],
    ['absolute', (target: string) => join(dir, 'sources', target)],
  ])(
    'keeps what a %s link points at, removes the link and leaves its target alone',
    async (_kind, linkTo) => {
      const source = Buffer.concat([
        Buffer.from(SOLO_YAML('Linked')),
        Buffer.from([0x23, 0x20, 0xff, 0x0d, 0x0a]),
      ]);
      const target = join(dir, 'sources', 'linked.yaml');
      await mkdir(join(dir, 'sources'));
      await writeFile(target, source);
      const { ino } = await stat(target);
      await symlink(linkTo('linked.yaml'), join(dir, 'linked.team.yaml'));
      expect((await store.list()).map(({ name }) => name)).toEqual(['Linked']);

      const answers = await Promise.allSettled([
        store.delete('linked'),
        store.delete('linked'),
      ]);

      expect(answers.map(({ status }) => status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      expect(answers.find(({ status }) => status === 'rejected')).toMatchObject(
        { reason: { statusCode: 404, errorCode: 'TEAM_NOT_FOUND' } },
      );
      expect((await readdir(dir)).sort()).toEqual(['.backups', 'sources']);
      const copies = await readdir(join(dir, '.backups'));
      expect(copies).toHaveLength(1);
      const copy = join(dir, '.backups', copies[0]!);
      expect((await lstat(copy)).isFile()).toBe(true);
      expect(await readFile(copy)).toEqual(source);
      expect((await stat(target)).ino).toBe(ino);
      expect(await readFile(target)).toEqual(source);
    },
  );

  it('deletes a link whose target is gone, keeping the link', async () => {
    await symlink('missing.yaml', join(dir, 'dangling.team.yaml'));

    await store.delete('dangling');

    expect(await readdir(dir)).toEqual(['.backups']);
    const [copy, ...others] = await readdir(join(dir, '.backups'));
    expect(others).toEqual([]);
    expect(await readlink(join(dir, '.backups', copy!))).toBe('missing.yaml');
  });

  it.each([
    ['a space', 'night-shift copy'],
    ['unicode and signs', 'qa-équipe (★) #100% + [é]'],
    ['two dots', '..'],
    ['a long name', 'n'.repeat(156)],
    ['the longest name a disk takes', 'n'.repeat(245)],
    ['a long unicode name', 'ё'.repeat(120)],
  ])(
    'lists a file named with %s as one to rename, and deletes just that file',
    async (_what, slug) => {
      await store.save('good', WF);
      const source = SOLO_YAML('Night shift');
      await writeFile(join(dir, `${slug}.team.yaml`), source, 'utf8');

      expect((await store.list()).map((team) => team.slug)).toEqual(['good']);
      expect(await store.listUnreadable()).toMatchObject([
        {
          slug,
          name: 'Night shift',
          nameUsable: false,
          reason: expect.stringContaining(`Rename “${slug}.team.yaml”`),
        },
      ]);

      await store.delete(slug);

      expect((await readdir(dir)).sort()).toEqual([
        '.backups',
        'good.team.yaml',
      ]);
      const copies = await readdir(join(dir, '.backups'));
      expect(copies).toHaveLength(1);
      expect(await readFile(join(dir, '.backups', copies[0]!), 'utf8')).toBe(
        source,
      );
    },
  );

  it.each(['../outside', '..', '/etc/hosts', 'sub/inner', '.backups/kept', ''])(
    'deletes nothing for %o, which the library does not list',
    async (slug) => {
      const library = join(dir, 'library');
      await mkdir(join(library, 'sub'), { recursive: true });
      await mkdir(join(library, '.backups'));
      const others = [
        join(dir, 'outside.team.yaml'),
        join(library, 'sub', 'inner.team.yaml'),
        join(library, '.backups', 'kept.team.yaml'),
      ];
      await Promise.all(others.map((path) => writeFile(path, 'x', 'utf8')));

      await expect(
        new TeamStoreService({ teamsDir: library }).delete(slug),
      ).rejects.toMatchObject({ errorCode: 'TEAM_NOT_FOUND' });
      for (const path of others) {
        expect(await readFile(path, 'utf8')).toBe('x');
      }
    },
  );

  it('leaves the file where it is when no copy of it can be kept', async () => {
    const path = join(dir, 'broken.team.yaml');
    await writeFile(path, 'name: [', 'utf8');
    await writeFile(join(dir, '.backups'), 'in the way', 'utf8');

    await expect(store.delete('broken')).rejects.toMatchObject({
      statusCode: 400,
      errorCode: 'TEAM_COPY_FAILED',
    });
    expect(await readFile(path, 'utf8')).toBe('name: [');
  });

  it('skips unreadable files in list without failing the listing', async () => {
    await store.save('good', WF);
    await writeFile(join(dir, 'broken.team.yaml'), 'nodes: [\nname: :', 'utf8');
    const listed = await store.list();
    expect(listed.map((s) => s.slug)).toEqual(['good']);
  });

  it('names the files list skips, each with its path and why it does not load', async () => {
    await store.save('good', WF);
    expect(await store.listUnreadable()).toEqual([]);

    const broken = join(dir, 'broken.team.yaml');
    await writeFile(broken, 'nodes: [\nname: :', 'utf8');
    const newer = join(dir, 'newer.team.yaml');
    await writeFile(
      newer,
      SOLO_YAML('Night shift').replace(
        'agent: claude',
        'agent: claude\n    approval: telepathy',
      ),
      'utf8',
    );

    const written = new Date('2026-09-01T10:00:00.000Z');
    await utimes(broken, written, written);

    expect(await store.listUnreadable()).toEqual([
      {
        slug: 'broken',
        name: 'broken',
        path: broken,
        nameUsable: true,
        reason: expect.stringContaining('YAML parse error'),
        updatedAt: written.toISOString(),
      },
      {
        slug: 'newer',
        name: 'Night shift',
        path: newer,
        nameUsable: true,
        reason: expect.stringContaining('members.0.approval'),
        updatedAt: expect.any(String),
      },
    ]);
  });

  it('refuses to import a node graph whose converted team would not load', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'geniro-import-'));
    const external = join(outside, 'long.team.yaml');
    await writeFile(
      external,
      [
        'name: Long',
        'nodes:',
        '  - { id: t, kind: trigger, trigger: manual }',
        `  - { id: a, kind: agent, agent: claude, approval: auto, name: ${'x'.repeat(81)} }`,
        'edges:',
        '  - { from: t, to: a, kind: data }',
        '',
      ].join('\n'),
      'utf8',
    );
    try {
      await expect(store.importFrom(external)).rejects.toMatchObject({
        errorCode: 'TEAM_YAML_INVALID',
      });
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('makes agents of an imported team’s members and keeps the file it came from as it was', async () => {
    const external = join(dir, '..', `external-${Date.now()}.team.yaml`);
    const source = `# imported with comments\n${SOLO_YAML('ext')}`;
    await writeFile(external, source, 'utf8');
    try {
      const imported = await store.importFrom(external);
      expect(imported.team.name).toBe('ext');
      expect(Object.values(imported.uses)).toEqual(
        (await store.agents.list()).agents.map((agent) => agent.id),
      );
      expect(await readFile(external, 'utf8')).toBe(source);
    } finally {
      await rm(external, { force: true });
    }
  });

  it('a second import of the same name lands on the next suffix, never over the first', async () => {
    const external = join(dir, '..', `twice-${Date.now()}.team.yaml`);
    await writeFile(external, SOLO_YAML('twice'), 'utf8');
    try {
      const first = await store.importFrom(external);
      const second = await store.importFrom(external);
      expect(second.slug).not.toBe(first.slug);
      expect(second.slug).toBe(`${first.slug}-2`);
    } finally {
      await rm(external, { force: true });
    }
  });

  it('import commits exclusively — a taken path the stat check cannot see still yields a fresh slug', async () => {
    // A dangling symlink occupies the slug's path but stat() (which follows
    // symlinks) reports it absent. A check-then-rename import would "verify"
    // the slug free and silently replace the entry; the exclusive link commit
    // gets EEXIST and retries the next suffix instead.
    const external = join(dir, '..', `occupied-${Date.now()}.team.yaml`);
    await writeFile(external, SOLO_YAML('occupied'), 'utf8');
    try {
      const base = external.split('/').pop()!.replace('.team.yaml', '');
      await symlink(
        join(dir, 'nowhere-target'),
        join(dir, `${base}.team.yaml`),
      );
      const imported = await store.importFrom(external);
      expect(imported.slug).toBe(`${base}-2`);
    } finally {
      await rm(external, { force: true });
    }
  });

  it('a failed save leaves no stranded .tmp staging file behind', async () => {
    // Force the rename to fail: the target path is an existing directory. The
    // staged tmp has a unique per-call name, so nothing else ever reclaims it —
    // the write path itself must clean up on failure.
    await mkdir(join(dir, 'blocked.team.yaml'));

    await expect(store.save('blocked', WF)).rejects.toThrow();

    const entries = await readdir(dir);
    expect(entries.filter((e) => e.includes('.tmp'))).toEqual([]);
  });

  it('exports a team byte-for-byte to a target path', async () => {
    await store.save('team', WF);
    const target = join(dir, 'exported-copy.yaml');
    await store.exportTo('team', target);
    expect(await readFile(target, 'utf8')).toBe(
      await readFile(join(dir, 'team.team.yaml'), 'utf8'),
    );
  });

  describe('node-graph files', () => {
    const GRAPH_SOURCE = [
      '# the graph the team was',
      'name: Graph Team',
      'nodes:',
      '  - id: start',
      '    kind: trigger',
      '  - id: coder',
      '    kind: agent',
      '    agent: claude',
      '    description: writes the code',
      '    role: be careful',
      '  - id: reviewer',
      '    kind: agent',
      '    agent: cursor-agent',
      'edges:',
      '  - from: start',
      '    to: coder',
      '    kind: data',
      '  - from: coder',
      '    to: reviewer',
      '    kind: call',
      '',
    ].join('\n');

    it('importFrom converts a graph-shaped .geniro.yaml and writes the team shape', async () => {
      const outside = await mkdtemp(join(tmpdir(), 'geniro-import-'));
      const external = join(outside, 'graph-squad.geniro.yaml');
      await writeFile(external, GRAPH_SOURCE, 'utf8');
      try {
        const imported = await store.importFrom(external);

        expect(imported.slug).toBe('graph-squad');
        expect(imported.team).toMatchObject({
          name: 'Graph Team',
          members: [
            {
              id: 'coder',
              name: 'coder',
              role: 'writes the code',
              instructions: 'be careful',
            },
            { id: 'reviewer', agent: 'cursor-agent' },
          ],
          triggers: [{ kind: 'first-message', member: 'coder' }],
        });
        const written = await readFile(
          join(dir, 'graph-squad.team.yaml'),
          'utf8',
        );
        expect(written).toContain('members:');
        expect(written).not.toContain('nodes:');
        expect(written).not.toContain('edges:');
        expect((await store.get('graph-squad')).team).toEqual(imported.team);
        expect(await readFile(external, 'utf8')).toBe(GRAPH_SOURCE);
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });

    it('get() and list() read a graph-shaped library file as the converted team, leaving the file as written', async () => {
      const path = join(dir, 'graph.team.yaml');
      await writeFile(path, GRAPH_SOURCE, 'utf8');

      expect((await store.get('graph')).team).toMatchObject({
        members: [{ id: 'coder' }, { id: 'reviewer' }],
        triggers: [{ member: 'coder' }],
      });
      expect(await store.list()).toMatchObject([
        { slug: 'graph', memberCount: 2, stageCount: 0 },
      ]);
      expect(await readFile(path, 'utf8')).toBe(GRAPH_SOURCE);
    });

    // A library file written before node/edge kinds existed — no `kind` on
    // either. The store no longer normalizes these in place: the strict schema
    // rejects them outright (parseLegacyTeamYaml + the .bak retry are gone),
    // and no backup is ever minted.
    const LEGACY_SOURCE = [
      '# hand-written header comment',
      'name: Legacy Team',
      'nodes:',
      '  - id: coder',
      '    agent: claude',
      '  - id: reviewer',
      '    agent: cursor-agent',
      'edges:',
      '  - from: coder',
      '    to: reviewer',
      '',
    ].join('\n');

    it('get() rejects a legacy file instead of normalizing it, and mints no .bak', async () => {
      const path = join(dir, 'legacy.team.yaml');
      await writeFile(path, LEGACY_SOURCE, 'utf8');

      await expect(store.get('legacy')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      // The file is left exactly as the user wrote it — no in-place rewrite...
      expect(await readFile(path, 'utf8')).toBe(LEGACY_SOURCE);
      // ...and no backup exists for a normalization that no longer happens.
      await expect(readFile(`${path}.bak`, 'utf8')).rejects.toThrow();
    });

    it('list() skips a legacy file as unreadable and never mints a .bak', async () => {
      await writeFile(join(dir, 'legacy.team.yaml'), LEGACY_SOURCE, 'utf8');

      // A strict-rejected file is skipped from the listing (not normalized in).
      expect((await store.list()).map((s) => s.slug)).toEqual([]);
      await expect(
        readFile(join(dir, 'legacy.team.yaml.bak'), 'utf8'),
      ).rejects.toThrow();
    });

    it('importFrom rejects a legacy external file and adds nothing to the library', async () => {
      const external = join(dir, '..', `legacy-ext-${Date.now()}.team.yaml`);
      await writeFile(external, LEGACY_SOURCE, 'utf8');
      try {
        await expect(store.importFrom(external)).rejects.toBeInstanceOf(
          BadRequestException,
        );
        // Nothing landed in the library, and the user's original is untouched.
        expect((await store.list()).map((s) => s.slug)).toEqual([]);
        expect(await readFile(external, 'utf8')).toBe(LEGACY_SOURCE);
      } finally {
        await rm(external, { force: true });
      }
    });
  });
});

describe('TeamStoreService — files changed outside the app', () => {
  let dir: string;
  let store: TeamStoreService;
  let announced: string[];

  const file = (slug: string): string => join(dir, `${slug}.team.yaml`);

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-teams-'));
    const events = new TeamLibraryEventBus();
    announced = [];
    events.allChanges().subscribe(({ slug }) => announced.push(slug));
    store = new TeamStoreService({ teamsDir: dir }, undefined, events);
    await writeFile(file('here-before'), SOLO_YAML('Here before'));
    await store.noteLibraryFiles();
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('announces a file added, one edited and one removed, each once', async () => {
    await writeFile(file('added'), SOLO_YAML('Added'));
    await store.announceOutsideChanges();
    expect(announced).toEqual(['added']);

    await writeFile(file('added'), SOLO_YAML('Added, renamed'));
    await store.announceOutsideChanges();
    await rm(file('here-before'));
    await store.announceOutsideChanges();

    expect(announced).toEqual(['added', 'added', 'here-before']);
  });

  it('says nothing for files it already knows, its own writes among them', async () => {
    const { slug } = await store.create(WF);
    await store.save(slug, { ...WF, name: 'Renamed' });
    await store.delete(slug);
    const writes = announced.length;

    await store.announceOutsideChanges();

    expect(announced).toHaveLength(writes);
  });

  it('ignores what is not a team file', async () => {
    await writeFile(join(dir, 'notes.txt'), 'not a team');
    await writeFile(join(dir, 'half.team.yaml.tmp'), SOLO_YAML('Half'));

    await store.announceOutsideChanges();

    expect(announced).toEqual([]);
  });
});

describe('TeamStoreService — locate', () => {
  let dir: string;
  let store: TeamStoreService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-teams-'));
    store = new TeamStoreService({ teamsDir: dir });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('names the library directory and the team file inside it', async () => {
    const { slug } = await store.create(WF);
    expect(store.locate(slug)).toEqual({
      directory: dir,
      path: join(dir, `${slug}.team.yaml`),
    });
  });

  it('refuses a slug that would escape the library directory', () => {
    expect(() => store.locate('../../etc/passwd')).toThrow(BadRequestException);
  });
});
