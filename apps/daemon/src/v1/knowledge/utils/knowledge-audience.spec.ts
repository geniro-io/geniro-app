import { describe, expect, it } from 'vitest';

import type { KnowledgeHead } from '../knowledge.types';
import {
  audienceChange,
  audiencesOf,
  conditionsOf,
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
  const change = (from: string, to: string, others: KnowledgeHead[] = []) => {
    const moved = 'moved';
    const now = to === from ? 'guide-now' : 'guide';
    const before = [head(moved, from), ...others];
    const after = [head(moved, to, now), ...others];
    return audienceChange(
      readerContexts([from, to, ...others.map((other) => other.placeKey)]),
      (context) => resolvedIn(before, 'guide', context)?.id === moved,
      (context) => resolvedIn(after, now, context)?.id === moved,
    );
  };

  it('names who loses a document leaving Global and who gains it going there, apart from the runs that read both', () => {
    expect(change('global', 'team:crew')).toEqual({
      gains: [],
      loses: [{ places: [], except: ['team:crew'] }],
    });
    expect(change('team:crew', 'global')).toEqual({
      gains: [{ places: [], except: ['team:crew'] }],
      loses: [],
    });
  });

  it('keeps the runs of a team in a project out of both sides of a move between that team and project, and none between two projects', () => {
    expect(change('team:crew', 'project:p1')).toEqual({
      gains: [{ places: ['project:p1'], except: ['team:crew'] }],
      loses: [{ places: ['team:crew'], except: ['project:p1'] }],
    });
    expect(change('project:p1', 'project:p2')).toEqual({
      gains: [{ places: ['project:p2'], except: [] }],
      loses: [{ places: ['project:p1'], except: [] }],
    });
  });

  it('counts no reader in a place whose own document of the handle answers it', () => {
    expect(change('team:crew', 'global', [head('own', 'project:p1')])).toEqual({
      gains: [{ places: [], except: ['team:crew', 'project:p1'] }],
      loses: [],
    });
  });

  it('gives a document its hidden readers when a new handle takes it out of the shade of another, down to a team in one project', () => {
    expect(
      change('global', 'global', [
        head('own', 'project:p1'),
        head('crew-own', 'team:crew'),
      ]),
    ).toEqual({
      gains: [
        { places: ['team:crew'], except: [] },
        { places: ['project:p1'], except: [] },
      ],
      loses: [],
    });
    expect(
      change('team:crew', 'team:crew', [head('own', 'project:p1')]),
    ).toEqual({
      gains: [{ places: ['project:p1', 'team:crew'], except: [] }],
      loses: [],
    });
  });
});

describe('audiencesOf', () => {
  it('names exactly the chats it is given, whichever they are', () => {
    const contexts = readerContexts(['project:p1', 'project:p2', 'team:crew']);
    const names = (context: (typeof contexts)[number], keys: string[]) =>
      keys.filter((key) => conditionsOf(context).includes(key)).length;
    for (let picked = 0; picked < 2 ** contexts.length; picked += 1) {
      const holds = (context: (typeof contexts)[number]) =>
        Boolean(picked & (1 << contexts.indexOf(context)));
      const audiences = audiencesOf(contexts, holds);
      for (const context of contexts) {
        expect(
          audiences.some(
            ({ places, except }) =>
              names(context, places) === places.length &&
              names(context, except) === 0,
          ),
        ).toBe(holds(context));
      }
    }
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
