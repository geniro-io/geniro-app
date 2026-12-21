import { describe, expect, it } from 'vitest';

import type { KnowledgeHead } from '../knowledge.types';
import {
  audienceChange,
  consentToken,
  mentionsHandle,
  readerContexts,
  readsText,
  referenceEffects,
  resolvedIn,
} from './knowledge-audience';

const TEAM = { projectId: null, teamSlug: 'crew' };
const PROJECT = { projectId: 'p1', teamSlug: null };
const TEAM_IN_PROJECT = { projectId: 'p1', teamSlug: 'crew' };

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

function head(id: string, placeKey: string, handle = 'guide'): KnowledgeHead {
  return { id, placeKey, handle } as KnowledgeHead;
}

describe('readerContexts and readsText', () => {
  it('lists each project with and without each team, and a chat in neither', () => {
    expect(readerContexts(['project:p1', 'team:crew', 'global'])).toEqual([
      { projectId: null, teamSlug: null },
      { projectId: null, teamSlug: 'crew' },
      { projectId: 'p1', teamSlug: null },
      { projectId: 'p1', teamSlug: 'crew' },
    ]);
  });

  it("reads a text when the chat holds every place the text's readers name", () => {
    expect(readsText(TEAM_IN_PROJECT, PROJECT)).toBe(true);
    expect(readsText(TEAM, PROJECT)).toBe(false);
    expect(readsText(TEAM, null)).toBe(true);
    expect(readsText(PROJECT, TEAM_IN_PROJECT)).toBe(false);
  });
});

describe('resolvedIn and referenceEffects', () => {
  const ours = head('ours', 'global');
  const projects = readerContexts(['project:p1', 'project:p2']);

  it('finds the nearest document of a handle for a chat, as search and read do', () => {
    const own = head('own', 'project:p1');
    expect(resolvedIn([ours, own], 'guide', PROJECT)?.id).toBe('own');
    expect(resolvedIn([ours, own], 'guide', TEAM)?.id).toBe('ours');
    expect(resolvedIn([ours], 'other', TEAM)).toBeNull();
  });

  it('says a text loses the document for the chats of the old place when it moves between projects, though as many chats read it after', () => {
    expect(
      referenceEffects(
        projects,
        'guide',
        'ours',
        [head('ours', 'project:p1')],
        [head('ours', 'project:p2')],
      ),
    ).toEqual([{ effect: 'loses', reach: 'some' }]);
  });

  it('reports nothing for chats a nearer document of the same handle always answered', () => {
    const own = head('own', 'project:p1');
    const readers = [PROJECT];
    expect(
      referenceEffects(
        readers,
        'guide',
        'ours',
        [ours, own],
        [head('ours', 'team:crew'), own],
      ),
    ).toEqual([]);
  });

  it('tells a redirect to another document from a loss, and a capture from a gain', () => {
    const wide = head('wide', 'global');
    const mine = head('ours', 'team:crew');
    expect(
      referenceEffects(
        [TEAM],
        'guide',
        'ours',
        [mine, wide],
        [head('ours', 'project:p1'), wide],
      ),
    ).toEqual([{ effect: 'redirects', reach: 'all' }]);
    expect(
      referenceEffects(
        [PROJECT],
        'guide',
        'ours',
        [wide, head('ours', 'team:crew')],
        [wide, head('ours', 'project:p1')],
      ),
    ).toEqual([{ effect: 'captures', reach: 'all' }]);
    expect(
      referenceEffects(
        [PROJECT],
        'guide',
        'ours',
        [],
        [head('ours', 'project:p1')],
      ),
    ).toEqual([]);
  });
});

describe('consentToken', () => {
  it('is the same for the same parts and differs when any part does', () => {
    const parts = { id: 'd1', rev: 2, place: 'global', references: [] };
    expect(consentToken(parts)).toBe(consentToken({ ...parts }));
    expect(consentToken(parts)).not.toBe(consentToken({ ...parts, rev: 3 }));
    expect(consentToken(parts)).not.toBe(
      consentToken({ ...parts, references: [{ id: 'x' }] }),
    );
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
