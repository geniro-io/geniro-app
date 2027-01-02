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
const REASON = 'Two documents say the same.';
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
        reason: REASON,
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
  const stepOf = (shown: HostResourceCard) => {
    const step = shown.input.knowledge;
    if (step === undefined) {
      throw new Error('no knowledge step on the card');
    }
    return step;
  };
  const checkOf = (shown: HostResourceCard, label: string) =>
    stepOf(shown).checks.find((check) => check.label === label);

  beforeEach(async () => {
    world = await knowledgeWorld();
    knowledge = world.knowledge;
    knowledge.useTeamTexts({
      nameOf: async (slug) => (slug === SHARED_TEAM ? 'Crew' : null),
      referencesTo: async () => ({ sources: [], unread: [] }),
    });
    knowledge.useInstructionTexts(() => '');
    knowledge.useLabelTexts(async () => []);
    card = new KnowledgeManageCard(knowledge, new ResourceCardService());
  });

  afterEach(async () => {
    await world.close();
  });

  it('shows a move with the document, why, and who reads it before and after, and moves it only on the press', async () => {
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
      knowledge: {
        step: 'move',
        documents: [{ id: made.id, title: 'Guide release-guide' }],
        routes: [
          { label: 'Who reads it', was: 'Every chat', becomes: 'Team Crew' },
        ],
        reason: REASON,
        checks: [],
      },
    });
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
      knowledge: { step: 'search_only', checks: [] },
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
      primary: 'List it',
      knowledge: { step: 'index', checks: [] },
    });
  });

  it('says on an archive why, what stands in for the document and what is lost with it', async () => {
    await create('release-guide', 'global');
    await create('release-checklist', 'global');

    const archive = {
      action: 'archive' as const,
      documents: [{ handle: 'release-guide', rev: 1 }],
      lost: 'Nothing: the text was carried over.',
    };
    const byDocument = await prepared({
      ...archive,
      replacedBy: 'release-checklist',
    });
    const byFile = await prepared({
      ...archive,
      replacedBy: 'docs/RELEASE.md',
    });
    const byNothing = await prepared(archive);

    expect(stepOf(byDocument)).toMatchObject({
      reason: REASON,
      replacedBy: { kind: 'document', title: 'Guide release-checklist' },
      lost: archive.lost,
    });
    expect(stepOf(byFile).replacedBy).toEqual({
      kind: 'path',
      path: 'docs/RELEASE.md',
    });
    expect(stepOf(byNothing).replacedBy).toBeNull();
  });

  it('draws no card for a document replaced by one that is not there, or that goes away with it', async () => {
    await create('one', 'global');
    await create('two', 'global');
    const archive = {
      action: 'archive' as const,
      documents: [{ handle: 'one' }, { handle: 'two' }],
      reason: REASON,
      lost: 'Nothing.',
      scope: TEAM_IN_A,
    };

    expect(
      await card.prepare({ ...archive, replacedBy: 'three' }, BY),
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(
      await card.prepare({ ...archive, replacedBy: 'two' }, BY),
    ).toMatchObject({ ok: false, code: 'INVALID_DOCUMENT' });
  });

  it.each([
    ['archive', 'active'],
    ['delete', 'active'],
    ['delete', 'archived'],
  ] as const)(
    'names on the %s of an %s document the texts that find it, and claims nothing breaks that is broken already',
    async (action, status) => {
      const made = await create('guide', 'global');
      await create('crew-notes', TEAM, 'Read guide first.');
      await create('beta-notes', IN_B, 'Beta reads guide too.');
      await knowledge.setStatus(made.id, status);

      const shown = await prepared({
        action,
        documents: [{ handle: 'guide', archived: status === 'archived' }],
        lost: 'The old steps.',
      });

      const items = checkOf(shown, 'Mentioned in')?.items ?? [];
      const named = items.filter(({ text }) =>
        text.includes('“Guide crew-notes”'),
      );
      expect(named).toHaveLength(1);
      expect(named[0]?.warn).toBe(status === 'active' ? true : undefined);
      expect(items).toHaveLength(2);
      expect(items.some(({ warn }) => warn === true)).toBe(status === 'active');
      expect(shownText(shown)).not.toContain('beta-notes');
      expect(shownText(shown)).not.toContain(PROJECT_B);
    },
  );

  it('says no text names an archived document only when every text was read and none outside the chat names it', async () => {
    await create('guide', 'global');
    const archive = {
      action: 'archive' as const,
      documents: [{ handle: 'guide' }],
      lost: 'Nothing.',
    };
    const clean = checkOf(await prepared(archive), 'Mentioned in');
    knowledge.useInstructionTexts(() => null);
    const unread = checkOf(await prepared(archive), 'Mentioned in');
    knowledge.useInstructionTexts(() => '');
    await create('beta-notes', IN_B, 'Beta reads guide too.');
    const hidden = checkOf(await prepared(archive), 'Mentioned in');

    expect(clean?.items).toEqual([
      { text: 'No instructions or other documents' },
    ]);
    for (const unread of [
      'project files',
      'memory notes',
      'board cards',
      'saved and scheduled prompts',
      'Manager instructions',
      'open chats',
    ]) {
      expect(clean?.unseen).toContain(unread);
    }
    expect(unread?.items).toEqual([
      { text: expect.stringMatching(/^Not checked: /), warn: true },
    ]);
    expect(hidden?.items).toEqual([
      { text: expect.stringContaining('cannot see'), warn: true },
    ]);
  });

  it('names the agents, labels and task types whose instructions name the document', async () => {
    await create('guide', 'global');
    const archive = {
      action: 'archive' as const,
      documents: [{ handle: 'guide' }],
      lost: 'Nothing.',
    };
    knowledge.useTeamTexts({
      nameOf: async () => null,
      referencesTo: async ([handle = '']) => ({
        sources: [
          {
            kind: 'agent',
            label: 'Scout',
            id: 'scout',
            audience: null,
            handle,
          },
        ],
        unread: [],
      }),
    });
    knowledge.useLabelTexts(async ([handle = '']) => [
      { kind: 'label', label: 'ui', id: 'l-1', audience: null, handle },
      { kind: 'task_type', label: 'bug', id: 'l-2', audience: null, handle },
    ]);

    expect(checkOf(await prepared(archive), 'Mentioned in')?.items).toEqual([
      {
        text: 'Agent Scout’s instructions, label ui’s instructions and task type bug’s instructions. They will stop finding it',
        warn: true,
      },
    ]);
  });

  it('leaves out of an archive of several the texts that go away with them', async () => {
    await create('one', 'global', 'See two.');
    await create('two', 'global', 'See one.');
    await create('index-page', 'global', 'Read one, then two.');

    const shown = await prepared({
      action: 'archive',
      documents: [{ handle: 'one' }, { handle: 'two' }],
      lost: 'Nothing.',
    });

    expect(shown.input.primary).toBe('Archive all 2');
    expect(checkOf(shown, 'Mentioned in')?.items).toEqual([
      {
        text: expect.stringMatching(
          /“Guide index-page”.*“Guide one” and “Guide two”/,
        ),
        warn: true,
      },
    ]);
  });

  it('warns that a team gains a Global document, and its earlier version, when a new name takes it out of the shade of the team’s own', async () => {
    const wide = await create('playbook', 'global');
    await create('playbook', TEAM, 'The crew has its own.');
    await knowledge.edit(wide.id, {
      rev: 1,
      title: wide.title,
      whenToRead: wide.whenToRead,
      body: 'Revised.',
    });

    const shown = await prepared({
      action: 'rename',
      documents: [{ handle: 'playbook' }],
      handle: 'playbook-2',
      scope: { projectId: PROJECT_A, teamSlug: null },
    });

    expect(checkOf(shown, 'Who reads it')?.items).toEqual([
      {
        text: 'Chats of a place this chat cannot see will find it too',
        warn: true,
      },
    ]);
    expect(checkOf(shown, 'Goes with it')?.items[0]).toMatchObject({
      text: expect.stringContaining('1 earlier version'),
      warn: true,
    });
  });

  it('counts the places whose own document keeps answering without naming those the chat cannot see', async () => {
    await create('shared-notes', TEAM);
    await create('shared-notes', IN_B, 'Beta has its own.');

    const shown = await prepared({
      documents: [{ handle: 'shared-notes' }],
      to: 'global',
    });

    expect(checkOf(shown, 'Same short name')?.items).toEqual([
      { text: expect.stringContaining('cannot see'), warn: true },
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
          reason: REASON,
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
          reason: REASON,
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
          reason: REASON,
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
          reason: REASON,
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

  it('deletes an active document in one press, saying it cannot be undone, and a repeated press says it is already gone', async () => {
    const made = await create('obsolete', 'global');

    const shown = await prepared({
      action: 'delete',
      documents: [{ handle: 'obsolete' }],
    });

    expect(shown.input).toMatchObject({
      action: 'delete',
      primary: 'Delete for good',
      summary: 'Delete obsolete in Global for good',
      knowledge: {
        step: 'delete',
        after: expect.stringContaining('cannot be undone'),
      },
    });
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
    expect(stepOf(shown)).toMatchObject({
      documents: [{ id: archived.id, place: 'Team Crew', archived: true }],
      routes: [{ was: 'Nobody', becomes: 'Chats of team Crew' }],
    });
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

  it('names every document of a batch with its own place, and who reads them again', async () => {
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
      primary: 'Restore all 2',
      knowledge: {
        documents: [
          { title: 'Guide one', place: 'Global' },
          { title: 'Guide two', place: 'Team Crew' },
        ],
        routes: [{ was: 'Nobody', becomes: 'Global and Team Crew' }],
      },
    });
  });

  it('names the texts this chat can see that name the document, and only says there are others for the rest', async () => {
    await create('guide', 'global');
    await create('crew-notes', TEAM, 'Read guide first.');
    await create('beta-notes', IN_B, 'Beta reads guide too.');

    const shown = await prepared({
      documents: [{ handle: 'guide' }],
      to: IN_A,
    });
    const text = shownText(shown);

    expect(checkOf(shown, 'Mentioned in')?.items).toEqual([
      {
        text: expect.stringMatching(/“Guide crew-notes”.*some chats/),
        warn: true,
      },
      { text: expect.stringContaining('cannot see'), warn: true },
    ]);
    expect(text).not.toContain('beta-notes');
    expect(text).not.toContain(PROJECT_B);
  });

  it('tells the agent a handle taken in a place it cannot see only that it cannot be used there, and suggests one where it sees', async () => {
    await create('guide', 'global');
    await create('guide', IN_B, 'Beta guide.');
    await create('guide', TEAM, 'Crew guide.');

    const hidden = await card.prepare(
      {
        reason: REASON,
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
        reason: REASON,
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
    expect(checkOf(outside, 'Mentioned in')?.items).toEqual([
      { text: expect.stringContaining('cannot see'), warn: true },
      {
        text: 'Not checked: some teams’ texts, which could not be read',
        warn: true,
      },
    ]);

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

    expect(checkOf(shown, 'Mentioned in')).toBeUndefined();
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

    expect(stepOf(shown).routes).toEqual([
      {
        label: 'Who reads it',
        was: `Project ${PROJECT_A}, before it was archived`,
        becomes: 'Every chat, once restored',
      },
    ]);
    expect(stepOf(shown).after).toContain('stays archived');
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

    expect(checkOf(shown, 'Goes with it')?.items).toEqual([
      {
        text: '2 earlier versions. Its new readers can open them too',
        warn: true,
      },
    ]);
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
      primary: 'Bring back',
      knowledge: {
        step: 'restore_version',
        routes: [{ label: 'Version', was: '2, in use now', becomes: '1' }],
      },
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
