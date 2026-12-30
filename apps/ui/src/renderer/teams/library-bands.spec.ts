import { describe, expect, it } from 'vitest';

import { NO_DIFFERENCES, teamSummary } from '../__fixtures__/team-files';
import {
  baseReturnsWithout,
  libraryBands,
  type LibraryProject,
  searchOf,
  teamsOfProject,
} from './library-bands';
import type { LibraryEntry } from './library-order';

const projects: LibraryProject[] = [
  { id: 'shop', name: 'Shop', teamSlug: 'dev' },
  { id: 'docs', name: 'Docs', teamSlug: null },
];
const follows = (
  slug: string,
  name: string,
  projectId: string | null,
  shownName = name,
): LibraryEntry =>
  teamSummary(slug, name, {
    projectId,
    shownName,
    basedOn: 'dev',
    differences: NO_DIFFERENCES,
  });
const DEV = teamSummary('dev', 'Dev Team');
const RESEARCH = teamSummary('research', 'Research desk');
const HELPERS = teamSummary('helpers', 'Helpers', { projectId: 'docs' });
const ENTRIES: LibraryEntry[] = [
  RESEARCH,
  follows('dev-shop', 'Dev Team · Shop', 'shop', 'Dev Team'),
  DEV,
  follows('dev-docs', 'Night editors', 'docs'),
  follows('dev-all', 'Dev Team, cheap', null),
  follows('dev-old', 'Dev Team · Old', 'gone'),
  HELPERS,
  {
    slug: 'dev-broken',
    name: 'Dev Team · Broken',
    path: '/teams/dev-broken.team.yaml',
    nameUsable: true,
    reason: 'members: Required',
    updatedAt: '2026-09-01T00:00:00.000Z',
    projectId: 'shop',
    basedOn: 'dev',
  },
];

const drawn = (
  over: Partial<Parameters<typeof libraryBands>[1]> = {},
  entries = ENTRIES,
): [string | null, string[]][] =>
  libraryBands(entries, {
    projects,
    grouping: 'team',
    ordering: 'changed',
    shown: () => true,
    ...over,
  }).map(({ name, rows }) => [
    name,
    rows.map((row) =>
      row.aside === null ? row.name : `${row.name} (${row.aside})`,
    ),
  ]);

describe('the bands of the team library', () => {
  it('puts a team once, with the projects it differs in under it, and every other file in a band of its own', () => {
    expect(drawn()).toEqual([
      [
        'Dev Team',
        [
          'Every project',
          'Shop',
          'Docs (Night editors)',
          'Dev Team, cheap',
          'Project removed (Dev Team · Old)',
          'Shop (Dev Team · Broken)',
        ],
      ],
      ['Only in one project', ['Helpers (Docs)']],
      ['The same in every project', ['Research desk']],
    ]);
  });

  it('lists every file exactly once however it is grouped', () => {
    for (const grouping of ['team', 'project', 'none'] as const) {
      const slugs = libraryBands(ENTRIES, {
        projects,
        grouping,
        ordering: 'name',
        shown: () => true,
      }).flatMap(({ rows }) => rows.map(({ entry }) => entry.slug));
      expect([...slugs].sort()).toEqual(ENTRIES.map(({ slug }) => slug).sort());
    }
  });

  it('draws plain rows while no team differs anywhere, and one that follows a deleted team as its own', () => {
    expect(drawn({}, [RESEARCH, HELPERS])).toEqual([
      [null, ['Research desk', 'Helpers (Docs)']],
    ]);
    expect(drawn({}, [follows('dev-shop', 'Dev Team · Shop', 'shop')])).toEqual(
      [[null, ['Dev Team · Shop (Shop)']]],
    );
  });

  it('names a team by its own name while the projects cannot be read, never as removed', () => {
    expect(drawn({ projects: null }).flat(2)).not.toContain('Project removed');
    expect(drawn({ projects: null })[0]![1]).toContain('Dev Team · Shop');
  });

  it('keeps the band of a team whose own row is filtered out', () => {
    expect(drawn({ shown: ({ slug }) => slug === 'dev-shop' })).toEqual([
      ['Dev Team', ['Shop']],
    ]);
  });

  it('finds a project’s row by the project’s name, and every row of a team by the team’s', () => {
    const found = (words: string): string[] =>
      ENTRIES.filter(searchOf(ENTRIES, projects, words)).map(
        ({ slug }) => slug,
      );
    expect(found('docs')).toEqual(['dev-docs', 'helpers']);
    expect(found('dev team')).toEqual([
      'dev-shop',
      'dev',
      'dev-docs',
      'dev-all',
      'dev-old',
      'dev-broken',
    ]);
  });

  it('narrows to a project with the team it chose, a broken file of it included', () => {
    const inDocs = teamsOfProject(projects[1]!, ENTRIES);
    expect(ENTRIES.filter(inDocs).map(({ slug }) => slug)).toEqual([
      'dev-docs',
      'helpers',
    ]);
    const inShop = teamsOfProject(projects[0]!, [DEV, RESEARCH]);
    expect([DEV, RESEARCH].filter(inShop)).toEqual([DEV]);
  });

  it('finds the team a project chose by the project’s name, while it has no version of its own there', () => {
    const chosen: LibraryProject[] = [
      ...projects,
      { id: 'store', name: 'Store', teamSlug: 'research' },
    ];
    expect(
      ENTRIES.filter(searchOf(ENTRIES, chosen, 'store')).map(
        ({ slug }) => slug,
      ),
    ).toEqual(['research']);
  });

  it('gives a project back to the team it chose only without the one version standing in for it', () => {
    const one = ENTRIES.filter(({ slug }) => slug !== 'dev-broken');
    expect(baseReturnsWithout('dev-shop', projects, one)).toBe(true);
    expect(baseReturnsWithout('dev-docs', projects, one)).toBe(false);
    expect(baseReturnsWithout('dev-all', projects, one)).toBe(false);
    expect(
      baseReturnsWithout(
        'dev-shop',
        [{ id: 'shop', name: 'Shop', teamSlug: 'dev-shop' }],
        one,
      ),
    ).toBe(false);
    expect(
      baseReturnsWithout('dev-shop', projects, [
        ...one,
        follows('dev-shop-2', 'Night shop', 'shop'),
      ]),
    ).toBe(false);
  });
});
