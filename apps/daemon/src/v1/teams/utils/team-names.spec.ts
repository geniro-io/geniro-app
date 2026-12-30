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

  it('is its own name while another follows the same team in that project, or its project or that team is gone', () => {
    expect(
      shown([
        team('dev', 'Dev Team'),
        team('a', 'Dev Team · Shop', 'shop', 'dev'),
        team('b', 'Dev Team 2 · Shop', 'shop', 'dev'),
        team('c', 'Dev Team · Old', 'gone', 'dev'),
        team('d', 'Crew · Docs', 'docs', 'deleted'),
      ]),
    ).toEqual({
      dev: 'Dev Team',
      a: 'Dev Team · Shop',
      b: 'Dev Team 2 · Shop',
      c: 'Dev Team · Old',
      d: 'Crew · Docs',
    });
  });
});
