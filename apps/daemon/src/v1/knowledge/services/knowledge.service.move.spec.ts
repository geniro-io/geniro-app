import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  knowledgeWorld,
  PROJECT_A,
  PROJECT_B,
  SHARED_TEAM,
} from '../__tests__/knowledge-world';
import type {
  KnowledgeActor,
  KnowledgeChangedEvent,
  KnowledgeManageOutcome,
  KnowledgeMovePreview,
  KnowledgeRefusal,
} from '../knowledge.types';
import type { KnowledgeService } from './knowledge.service';

const TEAM = `team:${SHARED_TEAM}`;
const IN_A = `project:${PROJECT_A}`;
const IN_B = `project:${PROJECT_B}`;
const TEAM_IN_A = { projectId: PROJECT_A, teamSlug: SHARED_TEAM };
const TEAM_IN_B = { projectId: PROJECT_B, teamSlug: SHARED_TEAM };
const CHAT_IN_B = { projectId: PROJECT_B, teamSlug: null };
const NOWHERE = { projectId: null, teamSlug: null };
const CHAT_IN_A = { projectId: PROJECT_A, teamSlug: null };
const AGENT: KnowledgeActor = {
  kind: 'agent',
  runId: 'run-1',
  memberId: 'senior',
  agentKind: 'claude',
  model: 'opus',
};

function previewOf(preview: KnowledgeMovePreview | KnowledgeRefusal) {
  if ('code' in preview) {
    throw new Error(`expected a preview, got ${preview.code}`);
  }
  return preview;
}

function done(outcome: KnowledgeManageOutcome) {
  if (outcome.kind !== 'done') {
    throw new Error(`expected done, got ${JSON.stringify(outcome)}`);
  }
  return outcome;
}

describe('KnowledgeService — moving a document in place', () => {
  let world: Awaited<ReturnType<typeof knowledgeWorld>>;
  let knowledge: KnowledgeService;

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
      throw new Error(`not created: ${JSON.stringify(outcome)}`);
    }
    return outcome.document;
  };
  const seen = async (
    place: { projectId: string | null; teamSlug: string | null },
    handle: string,
  ) => (await knowledge.read(place, handle)).kind === 'found';
  const watchEvents = () => {
    const seenEvents: KnowledgeChangedEvent[] = [];
    const bus = (
      knowledge as unknown as {
        events: { publish(event: KnowledgeChangedEvent): void };
      }
    ).events;
    const publish = bus.publish.bind(bus);
    bus.publish = (event) => {
      seenEvents.push(event);
      publish(event);
    };
    return seenEvents;
  };

  beforeEach(async () => {
    world = await knowledgeWorld();
    knowledge = world.knowledge;
    knowledge.useInstructionTexts(() => '');
    knowledge.useTeamTexts({
      nameOf: async () => null,
      referencesTo: async () => [],
    });
  });

  afterEach(async () => {
    await world.close();
  });

  it('moves one document Global → team → project → another project → Global, keeping its id, handle, text, rev and history, and who reads it follows the place', async () => {
    const made = await create('release-guide', 'global');
    const edited = await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'Steps of release-guide, revised.',
    });
    expect(edited.kind).toBe('applied');
    const historyBefore = (await knowledge.revisions(made.id)).revisions.map(
      (revision) => revision.id,
    );

    for (const [to, readers, strangers] of [
      [TEAM, [TEAM_IN_A, TEAM_IN_B], [CHAT_IN_B, NOWHERE]],
      [IN_A, [TEAM_IN_A], [TEAM_IN_B, CHAT_IN_B, NOWHERE]],
      [IN_B, [TEAM_IN_B, CHAT_IN_B], [TEAM_IN_A, NOWHERE]],
      ['global', [TEAM_IN_A, CHAT_IN_B, NOWHERE], []],
    ] as const) {
      const moved = done(
        await knowledge.manage({
          action: 'move',
          documents: [{ id: made.id, rev: 2 }],
          to,
        }),
      );
      expect(moved.documents[0]?.head).toMatchObject({
        id: made.id,
        handle: 'release-guide',
        place: to,
        rev: 2,
        status: 'active',
      });
      for (const reader of readers) {
        expect(await seen(reader, 'release-guide'), to).toBe(true);
      }
      for (const stranger of strangers) {
        expect(await seen(stranger, 'release-guide'), to).toBe(false);
      }
    }

    const after = await knowledge.get(made.id);
    expect(after).toMatchObject({
      place: 'global',
      handle: 'release-guide',
      rev: 2,
      body: 'Steps of release-guide, revised.',
    });
    expect(
      (await knowledge.revisions(made.id)).revisions.map(
        (revision) => revision.id,
      ),
    ).toEqual(historyBefore);
    expect(await world.documents()).toHaveLength(1);
  });

  it('moves seven documents in one step with no copy and no new handle, so lines naming them keep their address', async () => {
    const handles = Array.from(
      { length: 7 },
      (_, index) => `crew-guide-${index + 1}`,
    );
    const made = [];
    for (const handle of handles) {
      made.push(await create(handle, 'global'));
    }

    const moved = done(
      await knowledge.manage({
        action: 'move',
        documents: made.map((document) => ({ id: document.id, rev: 1 })),
        to: TEAM,
      }),
    );

    expect(
      moved.documents.map(({ head }) => [head.id, head.handle, head.place]),
    ).toEqual(made.map((document) => [document.id, document.handle, TEAM]));
    const all = await world.documents();
    expect(all.map((document) => [document.handle, document.place])).toEqual(
      handles.map((handle) => [handle, TEAM]),
    );
    for (const handle of handles) {
      expect(await seen(TEAM_IN_B, handle)).toBe(true);
      expect(await seen(CHAT_IN_B, handle)).toBe(false);
    }
  });

  it('refuses a handle already taken in the new place, overwrites nothing, names a free one, and moves under it when asked', async () => {
    const moving = await create('checklist', 'global', 'Global text.');
    const holder = await create('checklist', TEAM, 'Team text.');

    const refused = await knowledge.manage({
      action: 'move',
      documents: [{ id: moving.id, rev: 1 }],
      to: TEAM,
    });

    expect(refused).toMatchObject({ kind: 'refused', code: 'HANDLE_TAKEN' });
    expect(refused.kind === 'refused' && refused.reason).toContain(
      'checklist-2',
    );
    expect(await knowledge.get(moving.id)).toMatchObject({
      place: 'global',
      handle: 'checklist',
    });
    expect(await knowledge.get(holder.id)).toMatchObject({
      place: TEAM,
      body: 'Team text.',
    });

    const renamed = done(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: moving.id, rev: 1 }],
        to: TEAM,
        handle: 'checklist-2',
      }),
    );
    expect(renamed.documents[0]).toMatchObject({
      from: 'global',
      fromHandle: 'checklist',
      head: { id: moving.id, place: TEAM, handle: 'checklist-2' },
    });
  });

  it('moves none of a set when one of them cannot go', async () => {
    const free = await create('free-guide', 'global');
    const blocked = await create('taken-guide', 'global');
    await create('taken-guide', TEAM);

    const outcome = await knowledge.manage({
      action: 'move',
      documents: [
        { id: free.id, rev: 1 },
        { id: blocked.id, rev: 1 },
      ],
      to: TEAM,
    });

    expect(outcome).toMatchObject({ kind: 'refused', code: 'HANDLE_TAKEN' });
    expect((await knowledge.get(free.id))?.place).toBe('global');
  });

  it('answers a stale rev with the document as it stands and leaves it where it was', async () => {
    const made = await create('stale-guide', 'global');
    await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'Changed meanwhile.',
    });

    const outcome = await knowledge.manage({
      action: 'move',
      documents: [{ id: made.id, rev: 1 }],
      to: TEAM,
    });

    expect(outcome).toMatchObject({
      kind: 'stale',
      document: { rev: 2, place: 'global' },
    });
    expect((await knowledge.get(made.id))?.place).toBe('global');
  });

  it('answers a repeated move as already done and writes nothing', async () => {
    const made = await create('twice', 'global');
    done(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: made.id, rev: 1 }],
        to: TEAM,
      }),
    );
    const events = watchEvents();

    const again = await knowledge.manage({
      action: 'move',
      documents: [{ id: made.id, rev: 1 }],
      to: TEAM,
    });

    expect(again).toMatchObject({
      kind: 'unchanged',
      documents: [{ id: made.id, place: TEAM }],
    });
    expect(events).toEqual([]);
  });

  it('refuses a document still waiting on review, and a place that does not exist', async () => {
    knowledge.setConfig({ enabled: true, agentWrites: 'review' });
    const proposed = await knowledge.save(
      {
        kind: 'agent',
        runId: 'r',
        memberId: 'm',
        agentKind: 'claude',
        model: null,
      },
      {
        title: 'Draft',
        whenToRead: 'Drafting.',
        body: 'Draft.',
        place: 'global',
        reason: 'r',
      },
      NOWHERE,
    );
    const id = 'document' in proposed ? proposed.document.id : '';

    expect(
      await knowledge.manage({ action: 'move', documents: [{ id }], to: TEAM }),
    ).toMatchObject({ kind: 'refused', code: 'NOT_EDITABLE' });

    knowledge.setConfig({ enabled: true, agentWrites: 'direct' });
    const made = await create('placed', 'global');
    expect(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: made.id }],
        to: 'team:nobody',
      }),
    ).toMatchObject({ kind: 'refused', code: 'NO_TEAM' });
  });

  it('archives, restores, indexes and deletes through the same step, a delete of an active one only when it archives first', async () => {
    const made = await create('lifecycle', IN_A);

    expect(
      await knowledge.manage({
        action: 'delete',
        documents: [{ id: made.id }],
      }),
    ).toMatchObject({ kind: 'refused', code: 'NOT_EDITABLE' });

    done(
      await knowledge.manage({
        action: 'archive',
        documents: [{ id: made.id, rev: 1 }],
      }),
    );
    expect(await seen(TEAM_IN_A, 'lifecycle')).toBe(false);
    expect((await knowledge.reachable(TEAM_IN_A, 'lifecycle'))?.status).toBe(
      'archived',
    );

    done(
      await knowledge.manage({
        action: 'restore',
        documents: [{ id: made.id, rev: 1 }],
      }),
    );
    expect(await seen(TEAM_IN_A, 'lifecycle')).toBe(true);

    done(
      await knowledge.manage({
        action: 'search_only',
        documents: [{ id: made.id }],
      }),
    );
    expect((await knowledge.get(made.id))?.approvedAt).toBeNull();
    done(
      await knowledge.manage({ action: 'index', documents: [{ id: made.id }] }),
    );
    expect((await knowledge.get(made.id))?.approvedAt).not.toBeNull();

    const deleted = done(
      await knowledge.manage({
        action: 'delete',
        documents: [{ id: made.id, rev: 1 }],
        archiveFirst: true,
      }),
    );
    expect(deleted.deleted).toBe(true);
    expect(await knowledge.get(made.id)).toBeNull();
    expect((await knowledge.revisions(made.id)).revisions).toEqual([]);
    await create('lifecycle', IN_A);
  });

  it('previews who gains and loses a move, the handle conflict, the documents of the same handle, and the references it would break', async () => {
    const moving = await create('deploy-guide', 'global');
    await create('deploy-guide', IN_A, 'Project A keeps its own.');
    const citing = await create(
      'onboarding',
      IN_B,
      'Read deploy-guide before the first deploy.',
    );
    knowledge.useTeamTexts({
      nameOf: async (slug) => (slug === SHARED_TEAM ? 'Crew' : null),
      referencesTo: async (handle) =>
        handle === 'deploy-guide'
          ? [
              {
                kind: 'team',
                label: 'Crew',
                id: SHARED_TEAM,
                audience: { projectId: null, teamSlug: SHARED_TEAM },
                handle,
              },
            ]
          : [],
    });

    const toTeam = await knowledge.movePreview(moving.id, { to: TEAM });

    expect(toTeam).toMatchObject({
      from: 'global',
      to: TEAM,
      handle: 'deploy-guide',
      unchanged: false,
      conflict: null,
      gains: [],
      loses: [{ place: 'global', except: TEAM }],
      shadowedBy: [IN_A],
      hides: [],
      references: [
        {
          kind: 'document',
          id: citing.id,
          readers: IN_B,
          effect: 'loses',
          reach: 'some',
        },
      ],
      incomplete: [],
    });

    const renamed = previewOf(
      await knowledge.movePreview(moving.id, {
        to: 'global',
        handle: 'deploy-steps',
      }),
    );
    expect(
      renamed.references.map((reference) => [
        reference.kind,
        reference.effect,
        reference.reach,
      ]),
    ).toEqual([
      ['document', 'loses', 'all'],
      ['team', 'loses', 'some'],
    ]);

    const intoA = await knowledge.movePreview(moving.id, { to: IN_A });
    expect(intoA).toMatchObject({
      conflict: { handle: 'deploy-guide', suggested: 'deploy-guide-2' },
    });
  });

  it('publishes a moved event naming the new place, and keeps the move out of the text index', async () => {
    const made = await create('evented', 'global');
    const seenEvents = watchEvents();

    done(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: made.id, rev: 1 }],
        to: TEAM,
      }),
    );

    expect(seenEvents).toEqual([
      { documentId: made.id, change: 'moved', place: TEAM },
    ]);
    expect(
      (await knowledge.search(TEAM_IN_B, 'evented')).hits.map(
        (hit) => hit.handle,
      ),
    ).toEqual(['evented']);
  });
  it('judges a reference by who reads it before and after: a Global text keeps the readers of the new project and loses those of the old', async () => {
    const moving = await create('runbook', IN_A);
    const citing = await create('index', 'global', 'Start with runbook.');

    const preview = previewOf(
      await knowledge.movePreview(moving.id, { to: IN_B }),
    );

    expect(preview.references).toEqual([
      {
        kind: 'document',
        label: citing.title,
        id: citing.id,
        readers: 'global',
        effect: 'loses',
        reach: 'some',
      },
    ]);
  });

  it('says when a reference finds another document of the same handle after the move, and when it finds this one instead of the one it named', async () => {
    const moving = await create('checklist', TEAM);
    await create('checklist', 'global', 'The Global one.');
    await create('crew-intro', TEAM, 'Follow checklist.');
    const other = await create('handbook', 'global', 'Another Global one.');
    await create('beta-intro', IN_B, 'Read handbook.');

    const away = previewOf(
      await knowledge.movePreview(moving.id, { to: IN_A }),
    );
    expect(
      away.references.map((reference) => [reference.effect, reference.reach]),
    ).toEqual([['redirects', 'some']]);

    const renamed = previewOf(
      await knowledge.movePreview(moving.id, { to: IN_B, handle: 'handbook' }),
    );
    expect(renamed.references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ effect: 'captures', readers: IN_B }),
      ]),
    );
    expect(renamed.hides).toEqual(['global']);
    expect(other.id).not.toBe(moving.id);
  });

  it("names the user's custom instructions when they name the handle, and says the check is incomplete before the app pushed them", async () => {
    const moving = await create('style-guide', 'global');
    knowledge.useInstructionTexts(() => 'Always follow style-guide.');

    const named = previewOf(
      await knowledge.movePreview(moving.id, { to: TEAM }),
    );
    expect(named.references).toEqual([
      expect.objectContaining({
        kind: 'instructions',
        readers: 'global',
        effect: 'loses',
        reach: 'some',
      }),
    ]);

    knowledge.useInstructionTexts(() => null);
    const unknown = previewOf(
      await knowledge.movePreview(moving.id, { to: TEAM }),
    );
    expect(unknown.incomplete).toEqual([
      'your custom instructions, which the app has not handed to the background service yet',
    ]);
  });

  it('refuses a move whose consent no longer matches what it would do, writing nothing, and takes it with the consent of a fresh preview', async () => {
    const made = await create('bound', 'global');
    const shown = previewOf(await knowledge.movePreview(made.id, { to: TEAM }));
    await create('elsewhere', IN_B, 'See bound.');

    const refused = await knowledge.manage({
      action: 'move',
      documents: [{ id: made.id, rev: 1, consent: shown.consent }],
      to: TEAM,
    });
    expect(refused).toMatchObject({
      kind: 'refused',
      code: 'KNOWLEDGE_CHANGED',
    });
    expect((await knowledge.get(made.id))?.place).toBe('global');

    const fresh = previewOf(await knowledge.movePreview(made.id, { to: TEAM }));
    done(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: made.id, rev: 1, consent: fresh.consent }],
        to: TEAM,
      }),
    );
    expect((await knowledge.get(made.id))?.place).toBe(TEAM);
  });

  it("writes the user's text change and the move as one step: both land together, a refused move leaves the text as it was", async () => {
    const made = await create('together', IN_A, 'Internal notes.');
    await create('together', 'global', 'Global already has one.');
    const seenEvents = watchEvents();
    const text = {
      title: 'Together',
      whenToRead: 'Before a release.',
      body: 'Cleaned for everyone.',
    };

    const conflict = await knowledge.manage({
      action: 'move',
      documents: [{ id: made.id, rev: 1 }],
      to: 'global',
      text,
    });
    expect(conflict).toMatchObject({ kind: 'refused', code: 'HANDLE_TAKEN' });
    expect(await knowledge.get(made.id)).toMatchObject({
      place: IN_A,
      rev: 1,
      body: 'Internal notes.',
    });
    expect(seenEvents).toEqual([]);

    const moved = done(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: made.id, rev: 1 }],
        to: TEAM,
        text,
      }),
    );
    expect(moved.documents[0]?.head).toMatchObject({ place: TEAM, rev: 2 });
    expect(await knowledge.get(made.id)).toMatchObject({
      place: TEAM,
      rev: 2,
      body: 'Cleaned for everyone.',
      title: 'Together',
    });
    expect(
      (await knowledge.revisions(made.id)).revisions.map(
        (revision) => revision.rev,
      ),
    ).toEqual([2, 1]);
    expect(seenEvents.map((event) => event.change)).toEqual([
      'moved',
      'updated',
    ]);
  });

  it('answers a delete of a document already gone as unchanged, naming it, and deletes nothing else', async () => {
    const made = await create('gone-twice', 'global');
    const other = await create('stays', 'global');
    await knowledge.setStatus(made.id, 'archived');
    done(
      await knowledge.manage({
        action: 'delete',
        documents: [{ id: made.id }],
      }),
    );

    expect(
      await knowledge.manage({
        action: 'delete',
        documents: [{ id: made.id }],
      }),
    ).toEqual({ kind: 'unchanged', documents: [], gone: [made.id] });
    expect(await knowledge.get(other.id)).not.toBeNull();
  });

  it('answers a delete as done once it committed, even when the search index could not drop its vectors', async () => {
    const made = await create('index-busy', 'global');
    await knowledge.setStatus(made.id, 'archived');
    const asked: string[][] = [];
    (
      knowledge as unknown as {
        embeddings: {
          enqueue(source: string, ids: string[]): void;
          deleteDocuments(source: string, ids: string[]): Promise<void>;
        };
      }
    ).embeddings = {
      enqueue: () => undefined,
      deleteDocuments: async (_source, ids) => {
        asked.push([...ids]);
        throw new Error('index busy');
      },
    };

    const deleted = done(
      await knowledge.manage({
        action: 'delete',
        documents: [{ id: made.id }],
      }),
    );

    expect(deleted.deleted).toBe(true);
    expect(asked).toEqual([[made.id]]);
    expect(await knowledge.get(made.id)).toBeNull();
  });

  it('saves a text change sent with a move to the place it already stands in, rather than dropping it', async () => {
    const made = await create('stays-put', IN_A, 'Old steps.');
    const seenEvents = watchEvents();

    const saved = done(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: made.id, rev: 1 }],
        to: IN_A,
        text: {
          title: made.title,
          whenToRead: made.whenToRead,
          body: 'New steps.',
        },
      }),
    );

    expect(saved.documents[0]?.head).toMatchObject({ place: IN_A, rev: 2 });
    expect(await knowledge.get(made.id)).toMatchObject({
      place: IN_A,
      rev: 2,
      body: 'New steps.',
    });
    expect(seenEvents.map((event) => event.change)).toEqual(['updated']);
  });

  describe('decisions on a moved document', () => {
    const edited = async (id: string, rev: number, body: string) => {
      const outcome = await knowledge.edit(id, {
        rev,
        title: `Guide ${rev}`,
        whenToRead: 'Before a release.',
        body,
      });
      if (outcome.kind !== 'applied') {
        throw new Error(`not edited: ${JSON.stringify(outcome)}`);
      }
      return outcome.document;
    };

    it('counts the earlier versions that move with a document, so the new readers are told they can read them', async () => {
      const made = await create('versioned', IN_A, 'First text.');
      await edited(made.id, 1, 'Second text.');
      await edited(made.id, 2, 'Third text.');

      expect(
        previewOf(await knowledge.movePreview(made.id, { to: 'global' }))
          .earlierVersions,
      ).toBe(2);
      const fresh = await create('fresh', IN_A);
      expect(
        previewOf(await knowledge.movePreview(fresh.id, { to: 'global' }))
          .earlierVersions,
      ).toBe(0);
    });

    it('holds a change proposed before a move until it is approved again for the new place, even at the same rev', async () => {
      const made = await create('reviewed-later', IN_A, 'Internal steps.');
      knowledge.setConfig({ enabled: true, agentWrites: 'review' });
      const proposal = await knowledge.save(
        AGENT,
        {
          handle: 'reviewed-later',
          rev: 1,
          edits: [{ find: 'Internal', replace: 'Secret internal' }],
          reason: 'r',
        },
        CHAT_IN_A,
      );
      expect(proposal.kind).toBe('proposed');
      const pending = (await knowledge.revisions(made.id)).revisions.find(
        (revision) => revision.status === 'pending',
      );
      if (pending === undefined) {
        throw new Error('no pending change');
      }
      expect((await knowledge.revision(pending.id))?.movedFrom).toBeNull();
      done(
        await knowledge.manage({
          action: 'move',
          documents: [{ id: made.id, rev: 1 }],
          to: 'global',
        }),
      );

      const detail = await knowledge.revision(pending.id);
      expect(detail).toMatchObject({ stale: false, movedFrom: IN_A });
      expect(await knowledge.approve(pending.id)).toMatchObject({
        kind: 'refused',
        code: 'PROPOSAL_MOVED',
      });
      expect(await knowledge.approve(pending.id, IN_A)).toMatchObject({
        code: 'PROPOSAL_MOVED',
      });
      expect(await knowledge.get(made.id)).toMatchObject({
        rev: 1,
        body: 'Internal steps.',
      });

      expect(await knowledge.approve(pending.id, 'global')).toMatchObject({
        kind: 'applied',
        document: { rev: 2, place: 'global', body: 'Secret internal steps.' },
      });
    });

    it('brings back an earlier version as the newest one, pinned to the state the card showed', async () => {
      const made = await create('restorable', 'global', 'Old way.');
      await edited(made.id, 1, 'New way.');
      const check = await knowledge.checkManage({
        action: 'restore_version',
        documents: [{ id: made.id, rev: 2 }],
        version: 1,
      });
      if ('code' in check) {
        throw new Error(check.reason);
      }
      expect(check.changes).toEqual([true]);

      const restored = done(
        await knowledge.manage({
          action: 'restore_version',
          documents: [{ id: made.id, rev: 2, consent: check.consents[0] }],
          version: 1,
        }),
      );
      expect(restored.documents[0]?.head).toMatchObject({ rev: 3 });
      expect(await knowledge.get(made.id)).toMatchObject({
        rev: 3,
        body: 'Old way.',
      });
      expect(
        (await knowledge.revisions(made.id)).revisions.map(
          (revision) => revision.rev,
        ),
      ).toEqual([3, 2, 1]);

      expect(
        await knowledge.manage({
          action: 'restore_version',
          documents: [{ id: made.id, rev: 3 }],
          version: 7,
        }),
      ).toMatchObject({ kind: 'refused', code: 'NOT_FOUND' });
      expect(
        await knowledge.manage({
          action: 'archive',
          documents: [{ id: made.id, rev: 3 }],
          version: 1,
        }),
      ).toMatchObject({ kind: 'refused', code: 'INVALID_DOCUMENT' });
    });

    it('answers where a document went for a caller that reaches its new address, and nothing for one that does not', async () => {
      const made = await create('old-name', IN_A);
      done(
        await knowledge.manage({
          action: 'move',
          documents: [{ id: made.id, rev: 1 }],
          to: TEAM,
          handle: 'new-name',
        }),
      );
      expect(await knowledge.movedTo(TEAM_IN_A, 'old-name')).toMatchObject({
        id: made.id,
        handle: 'new-name',
        placeKey: TEAM,
      });
      expect(await knowledge.movedTo(CHAT_IN_A, 'old-name')).toBeNull();
      expect(await knowledge.movedTo(TEAM_IN_B, 'old-name')).toBeNull();

      done(
        await knowledge.manage({
          action: 'archive',
          documents: [{ id: made.id }],
        }),
      );
      expect(await knowledge.movedTo(TEAM_IN_A, 'old-name')).toBeNull();
    });
  });
});
