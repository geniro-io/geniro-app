import 'reflect-metadata';

import { PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';

import { TeamsController } from '../controllers/teams.controller';
import {
  isReservedTeamSlug,
  RESERVED_TEAM_SLUGS,
  slugifyTeamName,
} from './team-slug';

describe('TeamsController static routes', () => {
  it('leaves no first segment of a route free for a team to take', () => {
    const paths = Object.getOwnPropertyNames(TeamsController.prototype)
      .filter((name) => name !== 'constructor')
      .map(
        (name): unknown =>
          Reflect.getMetadata(
            PATH_METADATA,
            TeamsController.prototype[name as keyof TeamsController],
          ) as unknown,
      )
      .filter((path): path is string => typeof path === 'string');
    const segments = paths
      .map((path) => path.replace(/^\//, '').split('/')[0]!)
      .filter((segment) => segment !== '' && !segment.startsWith(':'));

    expect(segments).toContain('project-cli-profiles');
    expect(segments.filter((segment) => !isReservedTeamSlug(segment))).toEqual(
      [],
    );
  });
});

describe('slugifyTeamName', () => {
  it('lowercases and dashes a name', () => {
    expect(slugifyTeamName('Review Team')).toBe('review-team');
  });

  it('falls back to `team` for a name with nothing usable in it', () => {
    expect(slugifyTeamName('***')).toBe('team');
  });
});

describe('RESERVED_TEAM_SLUGS', () => {
  // `GET /v1/teams/runs` is the run list, `POST /v1/teams/import`
  // the importer and `POST /v1/teams/instruction-sizes` the inspector's
  // size readout, `/v1/teams/avatars` the picture upload and read,
  // `GET /v1/teams/unreadable` the files that do not load, and the project-wide
  // `/v1/teams/project-overlays` and `/project-cli-profiles` reads — static
  // routes Fastify matches before `:slug`.
  it('reserves the static segments the teams controller owns', () => {
    expect([...RESERVED_TEAM_SLUGS].sort()).toEqual([
      'avatars',
      'import',
      'instruction-sizes',
      'project-cli-profiles',
      'project-overlays',
      'runs',
      'unreadable',
    ]);
    expect(isReservedTeamSlug('runs')).toBe(true);
    expect(isReservedTeamSlug('import')).toBe(true);
    expect(isReservedTeamSlug('avatars')).toBe(true);
    expect(isReservedTeamSlug('runs-1')).toBe(false);
  });
});
