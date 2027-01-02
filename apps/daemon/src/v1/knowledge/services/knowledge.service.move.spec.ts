import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RunDao } from '../../agents/dao/run.dao';
import { RunGroupDao } from '../../agents/dao/run-group.dao';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { ProjectsService } from '../../projects/services/projects.service';
import { LabelInstructionDao } from '../../tasks/dao/label-instruction.dao';
import { TaskDao } from '../../tasks/dao/task.dao';
import {
  knowledgeWorld,
  PROJECT_A,
  PROJECT_B,
  SHARED_TEAM,
} from '../__tests__/knowledge-world';
import type { KnowledgeDocumentDao } from '../dao/knowledge-document.dao';
import type { KnowledgeRevisionDao } from '../dao/knowledge-revision.dao';
import { KnowledgeAddress } from '../entity/knowledge-address.entity';
import { KnowledgeRevision } from '../entity/knowledge-revision.entity';
import type {
  KnowledgeActor,
  KnowledgeChangedEvent,
  KnowledgeDocumentDto,
  KnowledgeManageInput,
  KnowledgeManageOutcome,
  KnowledgeMovePreview,
  KnowledgeNamedPlan,
  KnowledgeRefusal,
  KnowledgeShown,
} from '../knowledge.types';
import type { KnowledgeService } from './knowledge.service';
import { KnowledgeProjectRemovalService } from './knowledge-project-removal.service';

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

/** The projects as the app deletes them, the knowledge store settled in the same transaction. */
function projectsOf({
  orm,
  knowledge,
}: Awaited<ReturnType<typeof knowledgeWorld>>): ProjectsService {
  const { em } = orm;
  const projectDao = new ProjectDao(em);
  const taskDao = new TaskDao(em);
  const projects = new ProjectsService(
    em,
    projectDao,
    taskDao,
    new LabelInstructionDao(em),
    new RunDao(em),
    new RunGroupDao(em),
    new ProjectInstructionChangeDao(em),
    new ProjectEventBus(),
    new ProjectScopeService(
      em,
      taskDao,
      projectDao,
      {} as unknown as ProjectRootsService,
    ),
  );
  new KnowledgeProjectRemovalService(projects, knowledge).onModuleInit();
  return projects;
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
    knowledge.useLabelTexts(async () => []);
    knowledge.useTeamTexts({
      nameOf: async () => null,
      referencesTo: async () => ({ sources: [], unread: [] }),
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
    expect((await knowledge.get(made.id))?.listed).toBe(false);
    done(
      await knowledge.manage({ action: 'index', documents: [{ id: made.id }] }),
    );
    expect((await knowledge.get(made.id))?.listed).toBe(true);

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

  describe('archiving and deleting an active document in one step', () => {
    const shownOf = (document: KnowledgeDocumentDto): KnowledgeShown => ({
      rev: document.rev,
      place: document.place,
      handle: document.handle,
      indexed: document.listed,
    });
    const statusOf = async (id: string) =>
      (await knowledge.get(id))?.status ?? null;

    it('deletes it at the state the user was shown, and a press sent again finds it gone', async () => {
      const made = await create('retired', IN_A);
      const events = watchEvents();

      const deleted = done(
        await knowledge.archiveAndDelete(made.id, shownOf(made)),
      );

      expect(deleted.deleted).toBe(true);
      expect(await statusOf(made.id)).toBeNull();
      expect(events.map(({ change }) => change)).toEqual(['deleted']);
      expect(
        await knowledge.archiveAndDelete(made.id, shownOf(made)),
      ).toMatchObject({ kind: 'unchanged', gone: [made.id] });
    });

    it.each([
      [
        'was edited',
        'stale',
        (id: string) =>
          knowledge.edit(id, {
            rev: 1,
            title: 'Guide',
            whenToRead: 'Never.',
            body: 'New.',
          }),
        'active',
      ],
      [
        'moved',
        'refused',
        (id: string) =>
          knowledge.manage({ action: 'move', documents: [{ id }], to: TEAM }),
        'active',
      ],
      [
        'took another handle',
        'refused',
        (id: string) =>
          knowledge.manage({
            action: 'rename',
            documents: [{ id }],
            handle: 'other-name',
          }),
        'active',
      ],
      [
        'left the index',
        'refused',
        (id: string) => knowledge.setIndexed(id, false),
        'active',
      ],
      [
        'was archived',
        'refused',
        (id: string) => knowledge.setStatus(id, 'archived'),
        'archived',
      ],
    ])(
      'writes nothing to a document that %s since it was shown',
      async (_, kind, change, status) => {
        const made = await create('kept', IN_A);
        await change(made.id);
        const events = watchEvents();

        expect(
          await knowledge.archiveAndDelete(made.id, shownOf(made)),
        ).toMatchObject({ kind });

        expect(await statusOf(made.id)).toBe(status);
        expect(events).toEqual([]);
      },
    );

    it('leaves it active, never archived, when the delete fails half way', async () => {
      const made = await create('unlucky', IN_A);
      const { documents } = knowledge as unknown as {
        documents: KnowledgeDocumentDao;
      };
      const failing = vi
        .spyOn(documents, 'hardDeleteById')
        .mockRejectedValueOnce(new Error('disk full'));

      await expect(
        knowledge.archiveAndDelete(made.id, shownOf(made)),
      ).rejects.toThrow('disk full');

      expect(failing).toHaveBeenCalledOnce();
      expect(await statusOf(made.id)).toBe('active');
      expect((await knowledge.revisions(made.id)).revisions).toHaveLength(1);
      done(await knowledge.archiveAndDelete(made.id, shownOf(made)));
      expect(await statusOf(made.id)).toBeNull();
    });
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
      referencesTo: async (handles) => ({
        sources: handles
          .filter((handle) => handle === 'deploy-guide')
          .map((handle) => ({
            kind: 'team' as const,
            label: 'Crew',
            id: SHARED_TEAM,
            audience: { projectId: null, teamSlug: SHARED_TEAM },
            handle,
          })),
        unread: [],
      }),
    });

    const toTeam = await knowledge.movePreview(moving.id, { to: TEAM });

    expect(toTeam).toMatchObject({
      from: 'global',
      to: TEAM,
      handle: 'deploy-guide',
      unchanged: false,
      conflict: null,
      gains: [],
      loses: [{ places: [], except: [TEAM, IN_A] }],
      shadowedBy: [IN_A],
      hides: [],
      references: [
        {
          kind: 'document',
          id: citing.id,
          readers: [IN_B],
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
      gains: [],
      loses: [],
      references: [],
    });
  });

  it('gives a Global document hidden in a team its readers there once it moves in under a free handle, its history with it', async () => {
    const wide = await create('playbook', 'global', 'The Global one.');
    const own = await create('playbook', TEAM, 'The crew has its own.');
    await knowledge.edit(wide.id, {
      rev: 1,
      title: wide.title,
      whenToRead: wide.whenToRead,
      body: 'The Global one, revised.',
    });
    const readIn = async (handle: string) => {
      const read = await knowledge.read(TEAM_IN_A, handle);
      return read.kind === 'found' ? read.document.id : null;
    };
    expect(await readIn('playbook')).toBe(own.id);

    const { conflict } = previewOf(
      await knowledge.movePreview(wide.id, { to: TEAM }),
    );
    const free = conflict?.suggested ?? '';
    const preview = previewOf(
      await knowledge.movePreview(wide.id, { to: TEAM, handle: free }),
    );

    expect(preview).toMatchObject({
      gains: [{ places: [TEAM], except: [] }],
      loses: [{ places: [], except: [TEAM] }],
      earlierVersions: 1,
    });
    done(
      await knowledge.manage({
        action: 'move',
        documents: [{ id: wide.id, rev: 2, consent: preview.consent }],
        to: TEAM,
        handle: free,
      }),
    );
    expect(await readIn(free)).toBe(wide.id);
    expect(await readIn('playbook')).toBe(own.id);
  });

  it('says who would read an archived document once restored, leaving out a place whose own document answers instead', async () => {
    const shelved = await create('shelf', IN_A);
    await create('shelf', TEAM, 'The crew has its own.');
    await knowledge.setStatus(shelved.id, 'archived');

    expect(
      previewOf(await knowledge.movePreview(shelved.id, { to: 'global' })),
    ).toMatchObject({
      gains: [{ places: [], except: [TEAM] }],
      loses: [],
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
        readers: [],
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
        expect.objectContaining({ effect: 'captures', readers: [IN_B] }),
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
        readers: [],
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

  it('says the check is incomplete while nothing answers for the labels and task types', async () => {
    await world.close();
    world = await knowledgeWorld();
    knowledge = world.knowledge;
    const made = await create('guide', 'global');

    const preview = previewOf(
      await knowledge.movePreview(made.id, { to: TEAM }),
    );

    expect(preview.incomplete).toContain(
      'the instructions of labels and task types, which could not be read',
    );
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
      const plan = await knowledge.planNamed(
        CHAT_IN_A,
        [{ handle: 'restorable', status: 'active', rev: 2 }],
        { action: 'restore_version', version: 1 },
      );
      if (plan.kind !== 'plan') {
        throw new Error(JSON.stringify(plan));
      }
      const [step] = plan.steps;
      expect(step?.changes).toBe(true);

      const restored = done(
        await knowledge.manage({
          action: 'restore_version',
          documents: [{ id: made.id, rev: 2, consent: step?.consent }],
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

    /** A change an agent proposed on `handle` in project A, waiting on review. */
    const proposed = async (handle: string, body = 'Internal steps.') => {
      const made = await create(handle, IN_A, body);
      knowledge.setConfig({ enabled: true, agentWrites: 'review' });
      await knowledge.save(
        AGENT,
        {
          handle,
          rev: 1,
          edits: [{ find: 'steps', replace: 'secret steps' }],
          reason: 'r',
        },
        CHAT_IN_A,
      );
      const pending = (await knowledge.revisions(made.id)).revisions.find(
        (revision) => revision.status === 'pending',
      );
      if (pending === undefined) {
        throw new Error('no pending change');
      }
      return { made, revisionId: pending.id };
    };
    /** The row as a build before places were recorded on a change wrote it. */
    const asStoredBefore = (revisionId: string) =>
      world.orm.em
        .fork()
        .nativeUpdate(
          KnowledgeRevision,
          { id: revisionId },
          { placeKey: null },
        );
    const addresses = (handle: string) =>
      world.orm.em.fork().count(KnowledgeAddress, { handle });
    const moveTo = async (id: string, to: string, handle?: string) =>
      done(
        await knowledge.manage({
          action: 'move',
          documents: [{ id }],
          to,
          ...(handle === undefined ? {} : { handle }),
        }),
      );

    it('holds a change stored before places were recorded, once its document moves, until it is approved for the new place', async () => {
      const { made, revisionId } = await proposed('from-an-old-build');
      await asStoredBefore(revisionId);
      expect((await knowledge.revision(revisionId))?.movedFrom).toBeNull();

      await moveTo(made.id, 'global');

      expect(await knowledge.revision(revisionId)).toMatchObject({
        stale: false,
        movedFrom: IN_A,
      });
      expect(await knowledge.approve(revisionId)).toMatchObject({
        code: 'PROPOSAL_MOVED',
      });
      expect(await knowledge.get(made.id)).toMatchObject({
        rev: 1,
        body: 'Internal steps.',
      });
      expect(await knowledge.approve(revisionId, 'global')).toMatchObject({
        kind: 'applied',
        document: { rev: 2, body: 'Internal secret steps.' },
      });
    });

    it('holds such a change too when its project is removed and the document goes to Global', async () => {
      const { made, revisionId } = await proposed('from-an-old-project');
      await asStoredBefore(revisionId);

      await world.orm.em
        .fork()
        .transactional((tx) =>
          knowledge.settleRemovedProject(PROJECT_A, 'global', tx),
        );

      expect((await knowledge.get(made.id))?.place).toBe('global');
      expect(await knowledge.approve(revisionId)).toMatchObject({
        code: 'PROPOSAL_MOVED',
      });
    });

    it('refuses an approval for a place the document has left, though it is back where it was proposed', async () => {
      const { made, revisionId } = await proposed('there-and-back');
      await moveTo(made.id, IN_B);
      await moveTo(made.id, IN_A);

      expect(await knowledge.approve(revisionId, IN_B)).toMatchObject({
        kind: 'refused',
        code: 'PROPOSAL_MOVED',
      });
      expect((await knowledge.get(made.id))?.rev).toBe(1);
      expect(await knowledge.approve(revisionId, IN_A)).toMatchObject({
        kind: 'applied',
      });
    });

    it('names no earlier document of an address whose last one went where the caller cannot see', async () => {
      const first = await create('shared-address', IN_A, 'First.');
      await moveTo(first.id, TEAM, 'first-now');
      expect((await knowledge.movedTo(TEAM_IN_A, 'shared-address'))?.id).toBe(
        first.id,
      );

      const second = await create('shared-address', IN_A, 'Second.');
      await moveTo(second.id, IN_B, 'second-now');

      expect(await knowledge.movedTo(TEAM_IN_A, 'shared-address')).toBeNull();

      done(
        await knowledge.manage({
          action: 'delete',
          documents: [{ id: second.id }],
          archiveFirst: true,
        }),
      );
      expect(await knowledge.movedTo(TEAM_IN_A, 'shared-address')).toBeNull();
      expect(await addresses('shared-address')).toBe(0);
    });

    it.each([
      [
        'was deleted where it stood',
        async (id: string) => {
          await knowledge.setStatus(id, 'archived');
          done(await knowledge.remove(id));
        },
      ],
      [
        'took a new handle in an edit and was deleted then',
        async (id: string) => {
          const renamed = await knowledge.edit(id, {
            rev: 1,
            title: 'Second',
            whenToRead: 'Never.',
            body: 'Second, renamed.',
            handle: 'second-now',
          });
          expect(renamed.kind).toBe('applied');
          await knowledge.setStatus(id, 'archived');
          done(await knowledge.remove(id));
        },
      ],
    ])(
      'names no earlier document of an address whose last owner %s',
      async (_, end) => {
        const first = await create('retired-address', IN_A, 'First.');
        await moveTo(first.id, TEAM, 'first-now');
        const second = await create('retired-address', IN_A, 'Second.');

        await end(second.id);

        expect(
          await knowledge.movedTo(TEAM_IN_A, 'retired-address'),
        ).toBeNull();
        expect(await seen(TEAM_IN_A, 'first-now')).toBe(true);
      },
    );

    it('keeps one row for an address, its last owner’s, and takes the nearest place it stood in', async () => {
      const own = await create('address', IN_A, 'Own.');
      const wide = await create('address', 'global', 'Wide.');
      await moveTo(own.id, IN_A, 'own-now');
      await moveTo(wide.id, 'global', 'wide-now');
      expect((await knowledge.movedTo(CHAT_IN_A, 'address'))?.id).toBe(own.id);
      expect((await knowledge.movedTo(CHAT_IN_B, 'address'))?.id).toBe(wide.id);

      await moveTo(own.id, IN_A, 'address');
      await moveTo(own.id, IN_A, 'own-again');
      const next = await create('address', IN_A, 'Next.');
      await moveTo(next.id, IN_A, 'next-now');
      expect((await knowledge.movedTo(CHAT_IN_A, 'address'))?.id).toBe(next.id);
      expect(await addresses('address')).toBe(2);
    });
  });

  describe('one state for what is shown, consented to and read', () => {
    const parts = () =>
      knowledge as unknown as {
        documents: KnowledgeDocumentDao;
        revisionRows: KnowledgeRevisionDao;
      };
    const planOf = (plan: KnowledgeNamedPlan) => {
      if (plan.kind !== 'plan') {
        throw new Error(`expected a plan, got ${JSON.stringify(plan)}`);
      }
      return plan.steps;
    };
    const active = (...handles: string[]) =>
      handles.map((handle) => ({ handle, status: 'active' as const }));
    const pinned = (
      steps: ReturnType<typeof planOf>,
    ): KnowledgeManageInput['documents'] =>
      steps.map(({ head, consent }) => ({
        id: head.id,
        rev: head.rev,
        consent,
      }));

    it('judges documents moved together by where all of them end: one naming another loses nothing', async () => {
      await create('runbook', 'global');
      await create('index', 'global', 'Start with runbook.');

      const steps = planOf(
        await knowledge.planNamed(TEAM_IN_A, active('runbook', 'index'), {
          action: 'move',
          to: TEAM,
        }),
      );

      expect(steps.map(({ preview }) => preview?.references)).toEqual([[], []]);
      const alone = planOf(
        await knowledge.planNamed(TEAM_IN_A, active('runbook'), {
          action: 'move',
          to: TEAM,
        }),
      );
      expect(alone[0]?.preview?.references).toHaveLength(1);
      done(
        await knowledge.manage({
          action: 'move',
          documents: pinned(steps),
          to: TEAM,
        }),
      );
    });

    it('still says, for documents moved together, what a document left behind loses', async () => {
      await create('runbook', 'global');
      await create('index', 'global', 'Start with runbook.');
      await create('welcome', 'global', 'Read runbook first.');

      const steps = planOf(
        await knowledge.planNamed(TEAM_IN_A, active('runbook', 'index'), {
          action: 'move',
          to: TEAM,
        }),
      );

      expect(steps.map(({ preview }) => preview?.references)).toEqual([
        [
          expect.objectContaining({
            kind: 'document',
            effect: 'loses',
            label: expect.stringContaining('welcome'),
          }),
        ],
        [],
      ]);
    });

    it('plans a step in its turn behind a write already under way, never on the state before it', async () => {
      const made = await create('queued', IN_A);
      const moving = knowledge.manage({
        action: 'move',
        documents: [{ id: made.id }],
        to: 'global',
      });

      const [step] = planOf(
        await knowledge.planNamed(CHAT_IN_A, active('queued'), {
          action: 'archive',
        }),
      );

      done(await moving);
      expect(step?.head.placeKey).toBe('global');
    });

    describe('a place that goes while a step is being planned', () => {
      /** Holds the step's reading of the teams' texts until `meanwhile` is over. */
      const during = (meanwhile: () => Promise<unknown>) => {
        let ran = false;
        knowledge.useTeamTexts({
          nameOf: async () => null,
          referencesTo: async () => {
            if (!ran) {
              ran = true;
              await meanwhile();
            }
            return { sources: [], unread: [] };
          },
        });
      };

      it('refuses a move into a project deleted meanwhile, writing and announcing nothing', async () => {
        const made = await create('late-mover', 'global');
        const { consent } = previewOf(
          await knowledge.movePreview(made.id, { to: IN_B }),
        );
        const seenEvents = watchEvents();
        during(() => projectsOf(world).remove(PROJECT_B));

        expect(
          await knowledge.manage({
            action: 'move',
            documents: [{ id: made.id, rev: 1, consent }],
            to: IN_B,
          }),
        ).toMatchObject({ kind: 'refused', code: 'NO_PROJECT' });

        expect(await knowledge.get(made.id)).toMatchObject({
          place: 'global',
          handle: 'late-mover',
          rev: 1,
        });
        expect(
          await world.orm.em
            .fork()
            .count(KnowledgeAddress, { documentId: made.id }),
        ).toBe(0);
        expect(seenEvents).toEqual([]);
      });

      it('refuses a move into a team deleted meanwhile, writing nothing', async () => {
        const made = await create('late-mover', 'global');
        during(async () => knowledge.useTeamPlace(async () => null));

        expect(
          await knowledge.manage({
            action: 'move',
            documents: [{ id: made.id }],
            to: TEAM,
          }),
        ).toMatchObject({ kind: 'refused', code: 'NO_TEAM' });
        expect((await knowledge.get(made.id))?.place).toBe('global');
      });

      it.each([
        ['moved to Global', 'global'],
        ['deleted', 'delete'],
      ] as const)(
        'refuses to act on a document %s meanwhile with its own project',
        async (_, fate) => {
          const made = await create('home-gone', IN_B);
          during(() => projectsOf(world).remove(PROJECT_B, fate));

          expect(
            await knowledge.manage({
              action: 'move',
              documents: [{ id: made.id }],
              to: TEAM,
            }),
          ).toMatchObject({ kind: 'refused', code: 'KNOWLEDGE_CHANGED' });
          expect((await knowledge.get(made.id))?.place).toBe(
            fate === 'global' ? 'global' : undefined,
          );
        },
      );
    });

    it('refuses a move once a reference would find another document than the one it was shown to find, though the words are the same', async () => {
      const moving = await create('checklist', TEAM);
      const winner = await create('checklist', 'global', 'The Global one.');
      await create('crew-intro', TEAM, 'Follow checklist.');
      const shown = previewOf(
        await knowledge.movePreview(moving.id, { to: IN_A }),
      );
      done(
        await knowledge.manage({
          action: 'delete',
          documents: [{ id: winner.id }],
          archiveFirst: true,
        }),
      );
      await create('checklist', 'global', 'A replacement.');
      const { consent, document, ...words } = shown;
      const again = previewOf(
        await knowledge.movePreview(moving.id, { to: IN_A }),
      );
      expect(again).toMatchObject(words);
      expect(document.id).toBe(moving.id);

      expect(
        await knowledge.manage({
          action: 'move',
          documents: [{ id: moving.id, rev: 1, consent }],
          to: IN_A,
        }),
      ).toMatchObject({ kind: 'refused', code: 'KNOWLEDGE_CHANGED' });
    });

    it('says an archived document hides and is hidden by nothing', async () => {
      const made = await create('shelved', IN_A);
      await create('shelved', 'global', 'The Global one.');
      await knowledge.setStatus(made.id, 'archived');

      expect(
        previewOf(await knowledge.movePreview(made.id, { to: TEAM })),
      ).toMatchObject({ shadowedBy: [], hides: [], references: [] });
    });

    it.each([
      ['a document and its text', () => knowledge.read(CHAT_IN_A, 'contested')],
      [
        'an earlier version',
        () => knowledge.versionOf(CHAT_IN_A, 'contested', 1, 'active'),
      ],
      [
        'its history',
        () => knowledge.historyOf(CHAT_IN_A, 'contested', 'active'),
      ],
    ])(
      'reads %s whole before a move that takes it out of the caller’s sight, never after',
      async (_, read) => {
        const made = await create('contested', IN_A);
        const order: string[] = [];
        const { documents } = parts();
        const heads = documents.heads.bind(documents);
        let moving: Promise<unknown> = Promise.resolve();
        vi.spyOn(documents, 'heads').mockImplementationOnce(async (...args) => {
          const found = await heads(...args);
          moving = knowledge
            .manage({
              action: 'move',
              documents: [{ id: made.id }],
              to: IN_B,
            })
            .then(() => order.push('moved'));
          await new Promise((resolve) => {
            setTimeout(resolve, 25);
          });
          return found;
        });

        const answer = await read();
        order.push('read');
        await moving;

        expect(order).toEqual(['read', 'moved']);
        expect(JSON.stringify(answer)).toContain(IN_A);
        expect(JSON.stringify(answer)).not.toContain(IN_B);
        expect((await knowledge.get(made.id))?.place).toBe(IN_B);
      },
    );

    it('finds an archived document by its title and when-to-read line, never by its closed text or its meaning', async () => {
      const made = await create('shelf', 'global', 'Mentions zanzibar once.');
      expect((await knowledge.search(NOWHERE, 'zanzibar')).total).toBe(1);
      await knowledge.setStatus(made.id, 'archived');
      const archived = async (query: string) =>
        (await knowledge.search(NOWHERE, query, 10, 'archived')).hits.map(
          (hit) => hit.handle,
        );

      expect(await archived('zanzibar')).toEqual([]);
      expect(await archived('zanzibar shelf')).toEqual(['shelf']);
      expect(await archived('release')).toEqual(['shelf']);

      const scoreDocuments = vi.fn(async () => [{ sourceId: made.id }]);
      Object.assign(knowledge, {
        embeddings: { enabled: true, scoreDocuments },
      });
      expect(await archived('zanzibar')).toEqual([]);
      expect(scoreDocuments).not.toHaveBeenCalled();
    });

    it.each([
      [
        'moved and rewritten together',
        (id: string) =>
          knowledge.manage({
            action: 'move',
            documents: [{ id, rev: 2 }],
            to: TEAM,
            text: {
              title: 'Rewritten',
              whenToRead: 'Always.',
              body: 'Rewritten.',
            },
          }),
      ],
      [
        'brought back to an earlier version',
        (id: string) =>
          knowledge.manage({
            action: 'restore_version',
            documents: [{ id, rev: 2 }],
            version: 1,
          }),
      ],
      [
        'edited',
        (id: string) =>
          knowledge.edit(id, {
            rev: 2,
            title: 'Rewritten',
            whenToRead: 'Always.',
            body: 'Rewritten.',
          }),
      ],
    ])(
      'leaves a document as it was, and announces nothing, when a write of it fails after its rows were written: %s',
      async (_, write) => {
        const made = await create('fragile', 'global', 'First.');
        await knowledge.edit(made.id, {
          rev: 1,
          title: made.title,
          whenToRead: made.whenToRead,
          body: 'Second.',
        });
        const before = await knowledge.get(made.id);
        const history = await knowledge.revisions(made.id);
        const seenEvents = watchEvents();
        vi.spyOn(parts().revisionRows, 'trim').mockRejectedValueOnce(
          new Error('disk full'),
        );

        await expect(write(made.id)).rejects.toThrow('disk full');

        expect(await knowledge.get(made.id)).toEqual(before);
        expect(await knowledge.revisions(made.id)).toEqual(history);
        expect(
          await world.orm.em.fork().count(KnowledgeAddress, {
            documentId: made.id,
          }),
        ).toBe(0);
        expect(seenEvents).toEqual([]);
        expect((await write(made.id)).kind).toMatch(/done|applied/);
      },
    );

    it('says the check is incomplete when the scan for a handle was cut, archived matches counted', async () => {
      const kept = await create('cited', 'global');
      const shelved = await create('old-notes', 'global', 'See cited.');
      await create('notes', 'global', 'Also see cited.');
      await knowledge.setStatus(shelved.id, 'archived');
      const { documents } = parts();

      const scanned = await documents.matchingTexts(
        '"cited"',
        3,
        world.orm.em.fork(),
      );
      expect(scanned.texts).toHaveLength(2);
      expect(scanned.cut).toBe(true);
      expect(
        (await documents.matchingTexts('"cited"', 4, world.orm.em.fork())).cut,
      ).toBe(false);

      vi.spyOn(documents, 'matchingTexts').mockResolvedValue(scanned);
      expect(
        previewOf(await knowledge.movePreview(kept.id, { to: TEAM }))
          .incomplete,
      ).toEqual(['documents past the first 1000 that mention cited']);
    });
  });
});
