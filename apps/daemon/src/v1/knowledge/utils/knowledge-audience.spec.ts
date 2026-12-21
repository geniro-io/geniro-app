import { describe, expect, it } from 'vitest';

import {
  audienceChange,
  mentionsHandle,
  reachOf,
  referenceLoss,
  widensAccess,
} from './knowledge-audience';

const TEAM = { projectId: null, teamSlug: 'crew' };
const PROJECT = { projectId: 'p1', teamSlug: null };
const TEAM_IN_PROJECT = { projectId: 'p1', teamSlug: 'crew' };

describe('reachOf', () => {
  it('reads Global for everyone, a place for its own runs, and some of the runs that may work there', () => {
    expect(reachOf(TEAM, 'global')).toBe('all');
    expect(reachOf(TEAM, 'team:crew')).toBe('all');
    expect(reachOf(TEAM, 'team:other')).toBe('none');
    expect(reachOf(TEAM, 'project:p1')).toBe('some');
    expect(reachOf(PROJECT, 'team:crew')).toBe('some');
    expect(reachOf(PROJECT, 'project:p2')).toBe('none');
    expect(reachOf(TEAM_IN_PROJECT, 'project:p1')).toBe('all');
  });
});

describe('audienceChange', () => {
  it('names who loses a document leaving Global and who gains it going there, apart from the runs that read both', () => {
    expect(audienceChange('global', 'team:crew')).toEqual({
      gains: [],
      loses: [{ place: 'global', except: 'team:crew' }],
    });
    expect(audienceChange('team:crew', 'global')).toEqual({
      gains: [{ place: 'global', except: 'team:crew' }],
      loses: [],
    });
    expect(widensAccess('team:crew', 'global')).toBe(true);
    expect(widensAccess('global', 'team:crew')).toBe(false);
  });

  it('keeps the runs of a team in a project out of both sides of a move between that team and project, and none between two projects', () => {
    expect(audienceChange('team:crew', 'project:p1')).toEqual({
      gains: [{ place: 'project:p1', except: 'team:crew' }],
      loses: [{ place: 'team:crew', except: 'project:p1' }],
    });
    expect(audienceChange('project:p1', 'project:p2')).toEqual({
      gains: [{ place: 'project:p2', except: null }],
      loses: [{ place: 'project:p1', except: null }],
    });
    expect(audienceChange('global', 'global')).toEqual({
      gains: [],
      loses: [],
    });
  });
});

describe('referenceLoss', () => {
  const from = { placeKey: 'global', handle: 'guide' };

  it('reports a reference whose readers reach the document less, and a rename for every reader', () => {
    const source = { audience: PROJECT, handle: 'guide' };
    expect(
      referenceLoss(source, from, { placeKey: 'team:crew', handle: 'guide' }),
    ).toEqual({
      before: 'all',
      after: 'some',
    });
    expect(
      referenceLoss(source, from, { placeKey: 'project:p1', handle: 'guide' }),
    ).toBeNull();
    expect(
      referenceLoss(source, from, { placeKey: 'global', handle: 'guide-2' }),
    ).toEqual({
      before: 'all',
      after: 'none',
    });
  });

  it('ignores a reference that never reached the document', () => {
    expect(
      referenceLoss(
        { audience: PROJECT, handle: 'guide' },
        { placeKey: 'project:p2', handle: 'guide' },
        { placeKey: 'project:p3', handle: 'guide' },
      ),
    ).toBeNull();
  });
});

describe('mentionsHandle', () => {
  it('matches the handle as a whole word only', () => {
    expect(mentionsHandle('Read release-guide first.', 'release-guide')).toBe(
      true,
    );
    expect(
      mentionsHandle(
        'knowledge_read({handle: "release-guide"})',
        'release-guide',
      ),
    ).toBe(true);
    expect(mentionsHandle('Read release-guide-2 first.', 'release-guide')).toBe(
      false,
    );
    expect(mentionsHandle('pre-release-guide', 'release-guide')).toBe(false);
  });
});
