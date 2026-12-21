import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  knowledgeWorld,
  PROJECT_A,
  PROJECT_B,
  SHARED_TEAM,
} from '../../knowledge/__tests__/knowledge-world';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { HostResourceCard } from '../chat.types';
import {
  type KnowledgeManageArgs,
  KnowledgeManageCard,
} from './knowledge-manage-card';
import { ResourceCardService } from './resource-card.service';

const TEAM = `team:${SHARED_TEAM}`;
const TEAM_IN_A = { projectId: PROJECT_A, teamSlug: SHARED_TEAM };
const CHAT_IN_B = { projectId: PROJECT_B, teamSlug: null };
const PRESS = { runId: 'run-1', requestId: 'req-1' };

describe('KnowledgeManageCard', () => {
  let world: Awaited<ReturnType<typeof knowledgeWorld>>;
  let knowledge: KnowledgeService;
  let card: KnowledgeManageCard;

  const create = async (handle: string, place: string) => {
    const outcome = await knowledge.create({
      place,
      handle,
      title: `Guide ${handle}`,
      whenToRead: 'Before a release.',
      body: `Steps of ${handle}.`,
    });
    if (outcome.kind !== 'applied') {
      throw new Error('not created');
    }
    return outcome.document;
  };
  const prepared = async (args: Partial<KnowledgeManageArgs>) => {
    const answer = await card.prepare({
      action: 'move',
      documents: [],
      reason: 'the user asked',
      scope: TEAM_IN_A,
      ...args,
    });
    if (!answer.ok) {
      throw new Error(`refused: ${answer.code} ${answer.message}`);
    }
    return answer.card;
  };
  const write = (prepared: HostResourceCard) =>
    card.write(prepared.plan, PRESS);

  beforeEach(async () => {
    world = await knowledgeWorld();
    knowledge = world.knowledge;
    knowledge.useTeamTexts({
      nameOf: async (slug) => (slug === SHARED_TEAM ? 'Crew' : null),
      referencesTo: async () => [],
    });
    card = new KnowledgeManageCard(knowledge, new ResourceCardService());
  });

  afterEach(async () => {
    await world.close();
  });

  it('shows a move with each document, its place before and after, who loses it and what stays, and moves it only on the press', async () => {
    const made = await create('release-guide', 'global');

    const shown = await prepared({
      documents: [{ handle: 'release-guide', rev: 1 }],
      to: TEAM,
    });

    expect(shown.input).toMatchObject({
      resource: 'knowledge',
      action: 'change',
      name: 'release-guide',
      summary: 'Move release-guide to team Crew',
      primary: 'Move',
      changes: [
        {
          label: 'release-guide',
          was: 'Global · release-guide',
          becomes: 'team Crew · release-guide',
          tag: 'changed',
        },
      ],
    });
    expect(shown.input.consequences).toEqual(
      expect.arrayContaining([
        {
          kind: 'affected',
          label: 'Loses access',
          detail: 'every chat, apart from those of team Crew',
        },
        expect.objectContaining({ kind: 'kept', label: 'The same document' }),
      ]),
    );
    expect(shown.input.notices).toBeUndefined();
    expect((await knowledge.get(made.id))?.place).toBe('global');

    expect(await write(shown)).toEqual({
      status: 'saved',
      note: '- release-guide in Global → release-guide in team Crew, rev 1, active.',
    });
    expect(await knowledge.get(made.id)).toMatchObject({ place: TEAM, rev: 1 });
  });

  it('warns that a move to Global widens access', async () => {
    await create('crew-only', TEAM);

    const shown = await prepared({
      documents: [{ handle: 'crew-only' }],
      to: 'global',
    });

    expect(shown.input.notices).toEqual([
      'Widens access: crew-only will be read by every chat, apart from those of team Crew.',
    ]);
  });

  it('refuses a document the call cannot see, a stale rev, and a step already taken, before any card', async () => {
    await create('in-b', `project:${PROJECT_B}`);
    await create('here', 'global');

    expect(
      await card.prepare({
        action: 'archive',
        documents: [{ handle: 'in-b' }],
        reason: 'r',
        scope: TEAM_IN_A,
      }),
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(
      await card.prepare({
        action: 'archive',
        documents: [{ handle: 'here', rev: 4 }],
        reason: 'r',
        scope: TEAM_IN_A,
      }),
    ).toMatchObject({ ok: false, code: 'KNOWLEDGE_STALE' });
    expect(
      await card.prepare({
        action: 'restore',
        documents: [{ handle: 'here' }],
        reason: 'r',
        scope: TEAM_IN_A,
      }),
    ).toMatchObject({ ok: false, code: 'NOTHING_TO_DO' });
  });

  it('refuses every step while agents may only read knowledge', async () => {
    await create('read-only', 'global');
    knowledge.setConfig({ enabled: true, agentWrites: 'off' });

    expect(
      await card.prepare({
        action: 'archive',
        documents: [{ handle: 'read-only' }],
        reason: 'r',
        scope: CHAT_IN_B,
      }),
    ).toMatchObject({ ok: false, code: 'KNOWLEDGE_READ_ONLY' });
  });

  it('answers Not saved for a document that changed after the card was shown, leaving it untouched', async () => {
    const made = await create('drifting', 'global');
    const shown = await prepared({
      documents: [{ handle: 'drifting' }],
      to: TEAM,
    });
    await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'Changed while the card stood.',
    });

    expect(await write(shown)).toEqual({
      status: 'not-saved',
      reason:
        'drifting changed since the card was shown (now rev 2) — read it again',
    });
    expect((await knowledge.get(made.id))?.place).toBe('global');
  });

  it('deletes an active document in one press, saying it archives it first and cannot be undone', async () => {
    const made = await create('obsolete', 'global');

    const shown = await prepared({
      action: 'delete',
      documents: [{ handle: 'obsolete' }],
    });

    expect(shown.input).toMatchObject({
      action: 'delete',
      primary: 'Archive and delete',
      summary: 'Delete obsolete in Global for good',
    });
    expect(shown.input.notices?.[0]).toMatch(
      /^Cannot be undone\. Only an archived document is deleted/,
    );
    expect(await write(shown)).toEqual({
      status: 'saved',
      note: '- obsolete in Global: deleted for good.',
    });
    expect(await knowledge.get(made.id)).toBeNull();
  });

  it('restores an archived document it reaches, saying its readers get it back', async () => {
    const made = await create('back-again', 'global');
    await knowledge.setStatus(made.id, 'archived');

    const shown = await prepared({
      action: 'restore',
      documents: [{ handle: 'back-again' }],
    });

    expect(shown.input.notices).toEqual([
      'Widens access: back-again will be read again by every chat.',
    ]);
    await write(shown);
    expect((await knowledge.get(made.id))?.status).toBe('active');
  });
});
