import { describe, expect, it } from 'vitest';

import { shownTeamNames } from './team-names';

const projects = [
  { id: 'shop', name: 'Shop' },
  { id: 'docs', name: 'Docs' },
];
const team = (
  slug: string,
  name: string,
  projectId: string | null = null,
  basedOn: string | null = null,
) => ({ slug, name, projectId, basedOn });
const shown = (teams: ReturnType<typeof team>[]): Record<string, string> =>
  Object.fromEntries(shownTeamNames(teams, projects));

describe('what a team is called where its project is said already', () => {
  it('is the team it follows, while it only adds the project’s name', () => {
    expect(
      shown([
        team('dev', 'Dev Team'),
        team('dev-shop', 'Dev Team · Shop', 'shop', 'dev'),
        team('dev-docs', 'Night editors', 'docs', 'dev'),
      ]),
    ).toEqual({
      dev: 'Dev Team',
      'dev-shop': 'Dev Team',
      'dev-docs': 'Night editors',
    });
  });

  it('is its own name when it only ends like one made from both, beside another team in that project too', () => {
    expect(
      shown([
        team('dev', 'Dev Team'),
        team('a', 'Dev Team · Shop', 'shop', 'dev'),
        team('b', 'Night editors · Shop', 'shop', 'dev'),
      ]),
    ).toEqual({
      dev: 'Dev Team',
      a: 'Dev Team',
      b: 'Night editors · Shop',
    });
  });

  it('is its own name once that team or its project is renamed or gone', () => {
    expect(
      shown([
        team('dev', 'Dev Team'),
        team('renamed-base', 'Old Team · Shop', 'shop', 'dev'),
        team('renamed-project', 'Dev Team · Store', 'shop', 'dev'),
        team('c', 'Dev Team · Old', 'gone', 'dev'),
        team('d', 'Crew · Docs', 'docs', 'deleted'),
      ]),
    ).toEqual({
      dev: 'Dev Team',
      'renamed-base': 'Old Team · Shop',
      'renamed-project': 'Dev Team · Store',
      c: 'Dev Team · Old',
      d: 'Crew · Docs',
    });
  });
});
