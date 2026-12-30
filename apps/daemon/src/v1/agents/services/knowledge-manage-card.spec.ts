import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  knowledgeWorld,
  OTHER_TEAM,
  PROJECT_A,
  PROJECT_B,
  SHARED_TEAM,
} from '../../knowledge/__tests__/knowledge-world';
import type { KnowledgeManageArgs } from '../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { HostResourceCard } from '../chat.types';
import { KnowledgeManageCard } from './knowledge-manage-card';
import { ResourceCardService } from './resource-card.service';

const TEAM = `team:${SHARED_TEAM}`;
const IN_A = `project:${PROJECT_A}`;
const IN_B = `project:${PROJECT_B}`;
const BY = { runId: 'run', memberId: 'agent' };
const TEAM_IN_A = { projectId: PROJECT_A, teamSlug: SHARED_TEAM };
const CHAT_IN_B = { projectId: PROJECT_B, teamSlug: null };

describe('KnowledgeManageCard', () => {
  let world: Awaited<ReturnType<typeof knowledgeWorld>>;
  let knowledge: KnowledgeService;
  let card: KnowledgeManageCard;

  const create = async (
    handle: string,
    place: string,
    body = `Steps of ${handle}.`,
  ) => {
    const outcome = await knowledge.create({
      place,
      handle,
      title: `Guide ${handle}`,
      whenToRead: 'Before a release.',
      body,
    });
    if (outcome.kind !== 'applied') {
      throw new Error('not created');
    }
    return outcome.document;
  };
  const prepared = async (args: Partial<KnowledgeManageArgs>) => {
    const answer = await card.prepare(
      {
        action: 'move',
        documents: [],
        scope: TEAM_IN_A,
        ...args,
      },
      BY,
    );
    if (!answer.ok) {
      throw new Error(`refused: ${answer.code} ${answer.message}`);
    }
    return answer.card;
  };
  const write = (shown: HostResourceCard) =>
    card.write(shown.plan, { ...BY, requestId: 'card' });
  const shownText = (shown: HostResourceCard) => JSON.stringify(shown.input);

  beforeEach(async () => {
    world = await knowledgeWorld();
    knowledge = world.knowledge;
    knowledge.useTeamTexts({
      nameOf: async (slug) => (slug === SHARED_TEAM ? 'Crew' : null),
      referencesTo: async () => ({ sources: [], unread: [] }),
    });
    knowledge.useInstructionTexts(() => '');
    card = new KnowledgeManageCard(knowledge, new ResourceCardService());
  });

  afterEach(async () => {
    await world.close();
  });

  it('shows a move with the document, its place before and after, who loses it and what stays, and moves it only on the press', async () => {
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
          label: 'release-guide — Guide release-guide',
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
      note: `- release-guide in Global (global) → release-guide in team Crew (${TEAM}), rev 1, active.`,
    });
    expect(await knowledge.get(made.id)).toMatchObject({ place: TEAM, rev: 1 });
  });

  it('names listing a document in new chats as the Knowledge page does, on its card and in the answer', async () => {
    const made = await create('release-guide', TEAM);

    const listing = await prepared({
      action: 'search_only',
      documents: [{ handle: 'release-guide', rev: 1 }],
    });

    expect(listing.input).toMatchObject({
      summary: 'Stop listing release-guide in new chats',
      primary: 'Stop listing',
      changes: [
        {
          was: 'listed in every new chat · team Crew',
          becomes: 'not listed in new chats · team Crew',
        },
      ],
      consequences: [
        {
          kind: 'affected',
          label: 'Not listed in new chats',
          detail: '— agents still find it by searching',
        },
      ],
    });
    expect(await write(listing)).toEqual({
      status: 'saved',
      note: `- release-guide in team Crew (${TEAM}), rev 1, active, not listed in new chats.`,
    });
    expect(await knowledge.get(made.id)).toMatchObject({
      approvedAt: made.approvedAt,
      listed: false,
    });

    const back = await prepared({
      action: 'index',
      documents: [{ handle: 'release-guide', rev: 1 }],
    });

    expect(back.input).toMatchObject({
      summary: 'List release-guide in every new chat of team Crew',
      primary: 'List in every new chat',
      changes: [
        {
          was: 'not listed in new chats · team Crew',
          becomes: 'listed in every new chat · team Crew',
        },
      ],
      consequences: [
        expect.objectContaining({ label: 'Listed in every new chat' }),
      ],
    });
  });

  it('says an archive takes a document out of search and the new chats’ list', async () => {
    await create('release-guide', 'global');

    const shown = await prepared({
      action: 'archive',
      documents: [{ handle: 'release-guide', rev: 1 }],
    });

    expect(shown.input.consequences).toContainEqual({
      kind: 'affected',
      label: 'Agents stop reading it',
      detail: '— out of search and every new chat’s list',
    });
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

  it('warns that a team gains a Global document, and its earlier versions, when a free handle takes it out of the shade of the team’s own', async () => {
    const wide = await create('playbook', 'global');
    await create('playbook', TEAM, 'The crew has its own.');
    await knowledge.edit(wide.id, {
      rev: 1,
      title: wide.title,
      whenToRead: wide.whenToRead,
      body: 'Revised.',
    });

    const shown = await prepared({
      documents: [{ handle: 'playbook' }],
      to: TEAM,
      handle: 'playbook-2',
      scope: { projectId: PROJECT_A, teamSlug: null },
    });

    expect(shown.input.notices).toEqual([
      'Widens access: playbook will be read by chats of team Crew.',
      "Its history moves with it: chats of team Crew will also be able to read playbook's 1 earlier version.",
    ]);
  });

  it('counts the places whose own document keeps answering without naming those the chat cannot see', async () => {
    await create('shared-notes', TEAM);
    await create('shared-notes', IN_B, 'Beta has its own.');

    const shown = await prepared({
      documents: [{ handle: 'shared-notes' }],
      to: 'global',
    });

    expect(shown.input.notices).toEqual([
      'Widens access: shared-notes will be read by every chat, apart from those of team Crew and places this chat cannot see.',
    ]);
    expect(shownText(shown)).not.toContain(PROJECT_B);
  });

  it('refuses a document the call cannot see, a stale rev, and a step already taken, before any card', async () => {
    await create('in-b', IN_B);
    const here = await create('here', 'global');
    await knowledge.setStatus(here.id, 'archived');

    expect(
      await card.prepare(
        {
          action: 'archive',
          documents: [{ handle: 'in-b' }],
          scope: TEAM_IN_A,
        },
        BY,
      ),
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(
      await card.prepare(
        {
          action: 'archive',
          documents: [{ handle: 'here', rev: 4, archived: true }],
          scope: TEAM_IN_A,
        },
        BY,
      ),
    ).toMatchObject({ ok: false, code: 'KNOWLEDGE_STALE' });
    expect(
      await card.prepare(
        {
          action: 'archive',
          documents: [{ handle: 'here', archived: true }],
          scope: TEAM_IN_A,
        },
        BY,
      ),
    ).toMatchObject({ ok: false, code: 'NOTHING_TO_DO' });
  });

  it('refuses every step while agents may only read knowledge', async () => {
    await create('read-only', 'global');
    knowledge.setConfig({ enabled: true, agentWrites: 'off' });

    expect(
      await card.prepare(
        {
          action: 'archive',
          documents: [{ handle: 'read-only' }],
          scope: CHAT_IN_B,
        },
        BY,
      ),
    ).toMatchObject({ ok: false, code: 'KNOWLEDGE_READ_ONLY' });
  });

  it.each([
    ['agents may only read', { enabled: true, agentWrites: 'off' as const }],
    ['knowledge is off', { enabled: false, agentWrites: 'direct' as const }],
  ])(
    'writes nothing on a card pressed after %s, though it was shown before',
    async (_, config) => {
      const made = await create('switched-off', 'global');
      const shown = await prepared({
        action: 'archive',
        documents: [{ handle: 'switched-off' }],
      });
      knowledge.setConfig(config);

      expect(await write(shown)).toMatchObject({
        status: 'not-saved',
        reason: expect.stringContaining(
          'no longer lets agents change knowledge',
        ),
      });
      expect((await knowledge.get(made.id))?.status).toBe('active');
    },
  );

  it('answers Not saved for a document whose text changed after the card was shown, leaving it untouched', async () => {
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
        'KNOWLEDGE_CHANGED: drifting or what this step does changed since the card was shown; nothing was written — find it again and ask again',
    });
    expect((await knowledge.get(made.id))?.place).toBe('global');
  });

  it('refuses a delete pressed after the document was restored at the same rev, and keeps it', async () => {
    const made = await create('restored-meanwhile', 'global');
    await knowledge.setStatus(made.id, 'archived');
    const shown = await prepared({
      action: 'delete',
      documents: [{ handle: 'restored-meanwhile', archived: true }],
    });
    expect(shown.input.primary).toBe('Delete for good');
    await knowledge.setStatus(made.id, 'active');

    expect(await write(shown)).toMatchObject({
      status: 'not-saved',
      reason: expect.stringMatching(/^KNOWLEDGE_CHANGED: /),
    });
    expect(await knowledge.get(made.id)).toMatchObject({
      status: 'active',
      rev: 1,
    });
  });

  it('refuses a move pressed after what it does changed, though the document did not: a new reference elsewhere', async () => {
    const made = await create('guide', 'global');
    const shown = await prepared({
      documents: [{ handle: 'guide' }],
      to: TEAM,
    });
    await create('deploy', IN_B, 'Read guide before deploying.');

    expect(await write(shown)).toMatchObject({
      status: 'not-saved',
      reason: expect.stringMatching(/^KNOWLEDGE_CHANGED: /),
    });
    expect((await knowledge.get(made.id))?.place).toBe('global');
  });

  it('applies a card pressed in two windows once: the second press finds the document already moved and writes nothing', async () => {
    const made = await create('twice', 'global');
    const shown = await prepared({
      documents: [{ handle: 'twice' }],
      to: TEAM,
    });

    expect(await write(shown)).toMatchObject({ status: 'saved' });
    expect(await write(shown)).toMatchObject({ status: 'not-saved' });
    expect(await knowledge.get(made.id)).toMatchObject({ place: TEAM, rev: 1 });
  });

  it('deletes an active document in one press, naming it as archived first, and a repeated press says it is already gone', async () => {
    const made = await create('obsolete', 'global');

    const shown = await prepared({
      action: 'delete',
      documents: [{ handle: 'obsolete' }],
    });

    expect(shown.input).toMatchObject({
      action: 'delete',
      primary: 'Archive and delete',
      summary: 'Delete obsolete in Global for good',
      changes: [
        {
          label: 'obsolete — Guide obsolete',
          was: 'active in Global',
          becomes: 'deleted for good',
          tag: 'removed',
        },
      ],
    });
    expect(shown.input.notices?.[0]).toMatch(
      /^Cannot be undone\. Only an archived document is deleted, so this archives obsolete first/,
    );
    expect(await write(shown)).toEqual({
      status: 'saved',
      note: '- obsolete in Global (global), rev 1: deleted for good.',
    });
    expect(await knowledge.get(made.id)).toBeNull();
    expect(await write(shown)).toEqual({
      status: 'saved',
      note: 'Nothing to change:\n- 1 document already deleted for good by an earlier press.',
    });
  });

  it('restores the archived document of a handle an active one shares, never the active one', async () => {
    const archived = await create('shared-name', TEAM);
    await knowledge.setStatus(archived.id, 'archived');
    const active = await create('shared-name', 'global', 'Another text.');

    const shown = await prepared({
      action: 'restore',
      documents: [{ handle: 'shared-name' }],
    });
    expect(shown.input.changes).toEqual([
      expect.objectContaining({
        was: 'archived in team Crew',
        becomes: 'active in team Crew',
      }),
    ]);
    expect(shown.input.notices).toEqual([
      'Widens access: shared-name will be read again by chats of team Crew.',
    ]);
    await write(shown);

    expect((await knowledge.get(archived.id))?.status).toBe('active');
    expect((await knowledge.get(active.id))?.status).toBe('active');

    await knowledge.setStatus(archived.id, 'archived');
    const deleting = await prepared({
      action: 'delete',
      documents: [{ handle: 'shared-name', archived: true }],
    });
    await write(deleting);
    expect(await knowledge.get(archived.id)).toBeNull();
    expect(await knowledge.get(active.id)).not.toBeNull();
  });

  it('names every document of a batch with its own place and status, and each restored audience', async () => {
    const global = await create('one', 'global');
    const crew = await create('two', TEAM);
    await knowledge.setStatus(global.id, 'archived');
    await knowledge.setStatus(crew.id, 'archived');

    const shown = await prepared({
      action: 'restore',
      documents: [{ handle: 'one' }, { handle: 'two' }],
    });

    expect(shown.input).toMatchObject({
      name: '2 documents',
      summary: 'Restore 2 documents in 2 places',
      changes: [
        {
          label: 'one — Guide one',
          was: 'archived in Global',
          becomes: 'active in Global',
        },
        {
          label: 'two — Guide two',
          was: 'archived in team Crew',
          becomes: 'active in team Crew',
        },
      ],
    });
    expect(shown.input.notices).toEqual([
      'Widens access: one will be read again by every chat.',
      'Widens access: two will be read again by chats of team Crew.',
    ]);
    const labels = (shown.input.consequences ?? []).map((item) => item.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('names the texts this chat can see that name the document, and only says "elsewhere" for the rest', async () => {
    await create('guide', 'global');
    await create('crew-notes', TEAM, 'Read guide first.');
    await create('beta-notes', IN_B, 'Beta reads guide too.');

    const shown = await prepared({
      documents: [{ handle: 'guide' }],
      to: IN_A,
    });
    const text = shownText(shown);

    expect(shown.input.consequences).toEqual(
      expect.arrayContaining([
        {
          kind: 'affected',
          label: 'Document “Guide crew-notes” names it',
          detail: '— stops finding it in some of its chats',
        },
        expect.objectContaining({ kind: 'affected', label: 'Elsewhere' }),
      ]),
    );
    expect(text).not.toContain('beta-notes');
    expect(text).not.toContain(PROJECT_B);
  });

  it('tells the agent a handle taken in a place it cannot see only that it cannot be used there, and suggests one where it sees', async () => {
    await create('guide', 'global');
    await create('guide', IN_B, 'Beta guide.');
    await create('guide', TEAM, 'Crew guide.');

    const hidden = await card.prepare(
      {
        action: 'move',
        documents: [{ handle: 'guide' }],
        to: IN_B,
        scope: { projectId: PROJECT_A, teamSlug: null },
      },
      BY,
    );
    expect(hidden).toMatchObject({ ok: false, code: 'HANDLE_TAKEN' });
    expect(hidden.ok ? '' : hidden.message).not.toContain('guide-2');
    expect(hidden.ok ? '' : hidden.message).toContain(
      `cannot be used in ${IN_B};`,
    );

    await create('guide', IN_A, 'Alpha guide.');
    const seen = await card.prepare(
      {
        action: 'move',
        documents: [{ handle: 'guide' }],
        to: TEAM,
        scope: TEAM_IN_A,
      },
      BY,
    );
    expect(seen).toMatchObject({ ok: false, code: 'HANDLE_TAKEN' });
    expect(seen.ok ? '' : seen.message).toMatch(
      /is taken in team `crew`.*guide-2/,
    );
  });

  it('never names a project’s own text of a team when the chat works in the project but not in that team', async () => {
    await create('guide', IN_A);
    knowledge.useTeamTexts({
      nameOf: async () => null,
      referencesTo: async ([handle = '']) => ({
        sources: [
          {
            kind: 'overlay',
            label: 'Night shift in p-alpha',
            id: OTHER_TEAM,
            audience: { projectId: PROJECT_A, teamSlug: OTHER_TEAM },
            handle,
          },
        ],
        unread: ['some teams’ texts, which could not be read'],
      }),
    });
    const renaming = {
      action: 'rename' as const,
      documents: [{ handle: 'guide' }],
      handle: 'handbook',
    };

    const outside = await prepared({
      ...renaming,
      scope: { projectId: PROJECT_A, teamSlug: null },
    });
    expect(shownText(outside)).not.toContain('Night shift');
    expect(outside.input.consequences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'Elsewhere' }),
        {
          kind: 'none',
          label: 'Not checked',
          detail: '— some teams’ texts, which could not be read',
        },
      ]),
    );

    const inside = await prepared({
      ...renaming,
      scope: { projectId: PROJECT_A, teamSlug: OTHER_TEAM },
    });
    expect(shownText(inside)).toContain('Night shift in p-alpha');
  });

  it('pins the state its rows were built from: a reference written while the card was prepared is refused at the press, not taken in unseen', async () => {
    const made = await create('raced', 'global');
    let citing: Promise<unknown> | null = null;
    knowledge.useTeamTexts({
      nameOf: async () => null,
      referencesTo: async () => {
        citing ??= create('late-notes', IN_B, 'Read raced first.');
        await new Promise((resolve) => {
          setTimeout(resolve, 25);
        });
        return { sources: [], unread: [] };
      },
    });

    const shown = await prepared({
      documents: [{ handle: 'raced' }],
      to: TEAM,
    });
    await citing;

    expect(shownText(shown)).not.toContain('Elsewhere');
    expect(await write(shown)).toMatchObject({
      status: 'not-saved',
      reason: expect.stringMatching(/^KNOWLEDGE_CHANGED: /),
    });
    expect((await knowledge.get(made.id))?.place).toBe('global');
  });

  it('writes nothing when the user stops agents changing knowledge while the press waits its turn behind another write', async () => {
    const made = await create('queued', 'global');
    const shown = await prepared({
      action: 'archive',
      documents: [{ handle: 'queued' }],
    });
    const ahead = create('ahead', 'global');

    const pressed = write(shown);
    knowledge.setConfig({ enabled: true, agentWrites: 'off' });

    expect(await pressed).toMatchObject({
      status: 'not-saved',
      reason: expect.stringContaining('no longer lets agents change knowledge'),
    });
    await ahead;
    expect((await knowledge.get(made.id))?.status).toBe('active');
  });

  it('answers a press on a document that has gone where the chat cannot see it with the name the card showed, never the new one or its place', async () => {
    const made = await create('leaving', 'global');
    const shown = await prepared({
      action: 'archive',
      documents: [{ handle: 'leaving' }],
      scope: { projectId: PROJECT_A, teamSlug: null },
    });
    await knowledge.manage({
      action: 'move',
      documents: [{ id: made.id }],
      to: IN_B,
      handle: 'beta-secret-name',
    });

    const answer = await write(shown);

    expect(answer).toMatchObject({
      status: 'not-saved',
      reason: expect.stringContaining('leaving'),
    });
    expect(JSON.stringify(answer)).not.toContain('beta');
    expect((await knowledge.get(made.id))?.status).toBe('active');
  });

  it('names a place the chat cannot see only by the key the agent gave, in the answer of a taken move', async () => {
    await create('sent-away', 'global');
    const shown = await prepared({
      documents: [{ handle: 'sent-away' }],
      to: IN_B,
      scope: { projectId: PROJECT_A, teamSlug: null },
    });

    expect(await write(shown)).toEqual({
      status: 'saved',
      note: `- sent-away in Global (global) → sent-away in ${IN_B}, rev 1, active.`,
    });
  });

  it('claims no new reader of an archived document it moves, only who reads it once restored', async () => {
    const made = await create('shelved', IN_A, 'First.');
    await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'Second.',
    });
    await knowledge.setStatus(made.id, 'archived');

    const shown = await prepared({
      documents: [{ handle: 'shelved', archived: true }],
      to: 'global',
    });

    expect(shown.input.notices).toBeUndefined();
    expect(shown.input.consequences).toEqual([
      {
        kind: 'none',
        label: 'Nobody reads it now',
        detail:
          '— it is archived; once restored it is read by every chat, with its 1 earlier version',
      },
      expect.objectContaining({ kind: 'kept', label: 'The same document' }),
    ]);
  });

  it('tells the user that a move to a wider place lets the new readers read its earlier versions too', async () => {
    const made = await create('with-history', IN_A, 'First.');
    for (const [rev, body] of [
      [1, 'Second.'],
      [2, 'Third.'],
    ] as const) {
      await knowledge.edit(made.id, {
        rev,
        title: made.title,
        whenToRead: made.whenToRead,
        body,
      });
    }

    const shown = await prepared({
      documents: [{ handle: 'with-history', rev: 3 }],
      to: 'global',
    });

    expect(shown.input.notices).toEqual(
      expect.arrayContaining([
        "Its history moves with it: every chat, apart from those of project p-alpha will also be able to read with-history's 2 earlier versions.",
      ]),
    );
  });

  it('shows bringing back an earlier version as its own step, naming the document, the version and where it stands, and writes it only on the press', async () => {
    const made = await create('rollback', 'global', 'Old way.');
    await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'New way.',
    });

    const shown = await prepared({
      action: 'restore_version',
      documents: [{ handle: 'rollback', rev: 2 }],
      version: 1,
    });

    expect(shown.input).toMatchObject({
      summary: 'Bring back version 1 of rollback in Global',
      primary: 'Bring back this version',
      changes: [
        {
          label: 'rollback — Guide rollback',
          was: 'rev 2 in Global',
          becomes: 'rev 3 in Global, the text of version 1',
        },
      ],
    });
    expect((await knowledge.get(made.id))?.body).toBe('New way.');

    expect(await write(shown)).toMatchObject({ status: 'saved' });
    expect(await knowledge.get(made.id)).toMatchObject({
      rev: 3,
      body: 'Old way.',
    });
  });

  it('writes no version back once the document changed after the card was shown', async () => {
    const made = await create('drifting', 'global', 'Old way.');
    await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'New way.',
    });
    const shown = await prepared({
      action: 'restore_version',
      documents: [{ handle: 'drifting', rev: 2 }],
      version: 1,
    });
    await knowledge.manage({
      action: 'search_only',
      documents: [{ id: made.id }],
    });

    expect(await write(shown)).toMatchObject({ status: 'not-saved' });
    expect(await knowledge.get(made.id)).toMatchObject({
      rev: 2,
      body: 'New way.',
    });
  });
});
