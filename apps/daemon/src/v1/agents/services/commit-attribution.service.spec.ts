import { describe, expect, it } from 'vitest';

import { DEFAULT_COMMIT_ATTRIBUTION } from '../utils/commit-identity';
import { CommitAttributionService } from './commit-attribution.service';

const TEAM_COPY = JSON.stringify({
  name: 'Dev Team',
  members: [
    { id: 'engineer', name: 'Tony Stark', agent: 'claude' },
    { id: 'middle', name: 'Peter Parker', commitEmail: 'peter@example.org' },
  ],
});

function serviceOf(
  project: { commitAttribution: string | null } | null,
  run: Record<string, unknown> | null = null,
): CommitAttributionService {
  return new CommitAttributionService(
    { fork: () => ({}) } as never,
    { getById: () => Promise.resolve(project) } as never,
    { getById: () => Promise.resolve(run) } as never,
  );
}

describe('CommitAttributionService', () => {
  it("snapshots the project's choice over the team's and the app's", async () => {
    const service = serviceOf({ commitAttribution: 'off' });
    service.useAppSettings(() => ({
      ...DEFAULT_COMMIT_ATTRIBUTION,
      mode: 'author',
    }));

    expect(JSON.parse(await service.snapshot('p1', 'coauthor'))).toEqual({
      ...DEFAULT_COMMIT_ATTRIBUTION,
      mode: 'off',
    });
    expect(
      JSON.parse(
        await serviceOf({ commitAttribution: null }).snapshot('p1', 'author'),
      ),
    ).toMatchObject({ mode: 'author' });
  });

  it('marks nothing at the app level until Electron has pushed the settings, while a project or team choice still applies', async () => {
    expect(JSON.parse(await serviceOf(null).snapshot(null, undefined))).toEqual(
      { ...DEFAULT_COMMIT_ATTRIBUTION, mode: 'off' },
    );
    expect(
      JSON.parse(await serviceOf(null).snapshot(null, 'coauthor')),
    ).toMatchObject({ mode: 'coauthor' });
    expect(
      JSON.parse(
        await serviceOf({ commitAttribution: 'author' }).snapshot(
          'p1',
          undefined,
        ),
      ),
    ).toMatchObject({ mode: 'author' });

    const pushed = serviceOf(null);
    pushed.useAppSettings(() => DEFAULT_COMMIT_ATTRIBUTION);
    expect(JSON.parse(await pushed.snapshot(null, undefined))).toMatchObject({
      mode: 'coauthor',
    });
  });

  it("gives a member's script command the member's own identity, read off the run", async () => {
    const service = serviceOf(null, {
      teamId: 'dev-team',
      teamSnapshot: TEAM_COPY,
      commitIdentity: JSON.stringify(DEFAULT_COMMIT_ATTRIBUTION),
    });

    expect(await service.envForRun('run-1', 'middle')).toEqual({
      __GENIRO_COMMIT_TRAILERS:
        'Co-authored-by: Peter Parker (Dev Team) <peter@example.org>',
    });
    expect(await service.envForRun('run-1', null)).toEqual({});
    expect(await service.envForRun('run-1', 'nobody')).toEqual({});
  });

  it('marks nothing for a run with no snapshot, a chat or a run predating it', async () => {
    expect(
      await serviceOf(null, {
        teamId: 'dev-team',
        teamSnapshot: TEAM_COPY,
        commitIdentity: null,
      }).envForRun('run-1', 'engineer'),
    ).toEqual({});
    expect(await serviceOf(null, null).envForRun('run-1', 'engineer')).toEqual(
      {},
    );
  });
});
