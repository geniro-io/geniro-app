import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { KnowledgeDocument } from '../../knowledge/entity/knowledge-document.entity';
import { KnowledgeRevision } from '../../knowledge/entity/knowledge-revision.entity';
import type { KnowledgeActor } from '../../knowledge/knowledge.types';
import {
  chatThere,
  type Geniro,
  geniro,
  inStep,
  look,
  MACHINE,
  OTHER_PROJECT,
  PROJECT,
} from '../__tests__/mac-and-server';

const HERE = { projectId: PROJECT, teamSlug: null };
const PLACE = `project:${PROJECT}`;

describe('the knowledge of a Mac on a server', () => {
  const home = randomUUID();
  let mac: Geniro;
  let server: Geniro;

  beforeEach(async () => {
    [mac, server] = await Promise.all([geniro(), geniro()]);
  });
  afterEach(async () => {
    await mac.close();
    await server.close();
  });

  const step = () => inStep(mac.knowledgePart, server.knowledgePart, home);
  const guide = async (handle: string, place = PLACE) => {
    const made = await mac.knowledge.create({
      handle,
      place,
      title: `Guide ${handle}`,
      whenToRead: `Before ${handle}`,
      body: `First step of ${handle}.\nLast step.`,
    });
    if (made.kind !== 'applied') {
      throw new Error(JSON.stringify(made));
    }
    return made.document;
  };
  const by = (runId: string): KnowledgeActor => ({
    kind: 'agent',
    runId,
    memberId: 'agent',
    agentKind: 'claude',
    model: 'opus',
  });
  const there = (runId: string) => server.knowledge.ofRun(runId);
  const change = async (runId: string, handle: string, to: string) => {
    const read = await there(runId).read(HERE, handle);
    if (read.kind === 'missing') {
      throw new Error(`${handle} is not there`);
    }
    return there(runId).save(
      by(runId),
      {
        handle,
        rev: read.document.rev,
        edits: [{ find: 'Last step.', replace: to }],
        reason: 'it changed',
      },
      HERE,
    );
  };
  const file = (runId: string, title: string) =>
    there(runId).save(
      by(runId),
      {
        title,
        whenToRead: `Before ${title}`,
        body: `All of ${title}.`,
        place: 'project',
        reason: 'worth keeping',
      },
      HERE,
    );

  it('is there for its chats, and what they file and change comes back as an agent’s', async () => {
    const release = await guide('release');
    await guide('hidden', `project:${OTHER_PROJECT}`);
    await step();
    const runId = await chatThere(server, home);
    expect(
      (await there(runId).visibleHeads(HERE)).map(({ handle }) => handle),
    ).toEqual(['release']);

    expect(await change(runId, 'release', 'Then rest.')).toMatchObject({
      kind: 'applied',
    });
    expect(await file(runId, 'rollback')).toMatchObject({ kind: 'applied' });
    await step();

    expect(await mac.knowledge.get(release.id)).toMatchObject({
      rev: 2,
      body: 'First step of release.\nThen rest.',
      source: { actor: 'agent', runId },
      approvedAt: null,
    });
    const { documents } = await mac.knowledge.list({ place: [PLACE] });
    expect(documents.map(({ handle }) => handle).toSorted()).toEqual([
      'release',
      'rollback',
    ]);
    expect(await step()).toBe(0);
  });

  it('is there and comes back changed whatever the ids of its documents look like', async () => {
    const { id } = await guide('release');
    const own = 'seed-fixture-stand-guide';
    const em = mac.em.fork();
    await em.nativeUpdate(KnowledgeDocument, { id }, { id: own });
    await em.nativeUpdate(
      KnowledgeRevision,
      { documentId: id },
      { documentId: own },
    );
    await step();
    await change(await chatThere(server, home), 'release', 'Then rest.');
    await step();

    expect(await mac.knowledge.get(own)).toMatchObject({
      body: 'First step of release.\nThen rest.',
    });
  });

  it('keeps this Mac’s text of a document changed on both sides, and the other as a proposal to take', async () => {
    const release = await guide('release');
    await step();
    const runId = await chatThere(server, home);
    await change(runId, 'release', 'The chat’s end.');
    await mac.knowledge.edit(release.id, {
      rev: release.rev,
      title: release.title,
      whenToRead: release.whenToRead,
      body: 'The user’s own text.',
    });

    await look(mac.knowledgePart, server.knowledgePart, home);
    await step();

    expect(await mac.knowledge.get(release.id)).toMatchObject({
      body: 'The user’s own text.',
      pending: 1,
    });
    const [waiting] = (await mac.knowledge.revisions(release.id)).revisions;
    expect(waiting).toMatchObject({
      status: 'pending',
      reason: expect.stringContaining('Dev server'),
    });
    expect(await mac.knowledge.approve(waiting!.id)).toMatchObject({
      kind: 'applied',
      document: { body: 'First step of release.\nThe chat’s end.' },
    });
  });

  it('asks the user here for what an agent there proposes, when they review', async () => {
    mac.knowledge.setConfig({ enabled: true, agentWrites: 'review' });
    const release = await guide('release');
    await step();
    const runId = await chatThere(server, home);

    expect(await change(runId, 'release', 'Then rest.')).toMatchObject({
      kind: 'proposed',
    });
    expect(await file(runId, 'rollback')).toMatchObject({ kind: 'proposed' });
    await step();

    expect(await mac.knowledge.get(release.id)).toMatchObject({
      rev: 1,
      pending: 1,
    });
    const { documents } = await mac.knowledge.list({ status: 'waiting' });
    const made = documents.find(({ handle }) => handle === 'rollback');
    expect(made).toMatchObject({ status: 'proposed', pending: 1 });
    const [proposal] = (await mac.knowledge.revisions(made!.id)).revisions;
    await mac.knowledge.approve(proposal!.id);
    await step();

    expect(await there(runId).read(HERE, 'rollback')).toMatchObject({
      document: { rev: 1 },
    });
    expect(await mac.knowledge.get(release.id)).toMatchObject({ pending: 1 });
  });

  it('archives here what the user archived or deleted from a card there, and deletes nothing', async () => {
    const kept = await guide('old');
    await step();
    const runId = await chatThere(server, home);
    const [head] = await there(runId).visibleHeads(HERE);
    await there(runId).manage({
      action: 'archive',
      documents: [{ id: head!.id }],
    });
    await step();
    expect(await mac.knowledge.get(kept.id)).toMatchObject({
      status: 'archived',
    });

    await there(runId).manage({
      action: 'delete',
      documents: [{ id: head!.id }],
    });
    await step();

    expect(await mac.knowledge.get(kept.id)).toMatchObject({
      status: 'archived',
    });
  });

  it('archives here a document the user archived and deleted from cards there between two looks', async () => {
    const kept = await guide('old');
    const edited = await guide('edited');
    await step();
    const runId = await chatThere(server, home);
    const heads = await there(runId).visibleHeads(HERE);
    const idOf = (handle: string) =>
      heads.find((head) => head.handle === handle)!.id;
    const documents = [{ id: idOf('old') }, { id: idOf('edited') }];
    await there(runId).manage({ action: 'archive', documents });
    await there(runId).manage({ action: 'delete', documents });
    await mac.knowledge.edit(edited.id, {
      rev: edited.rev,
      title: edited.title,
      whenToRead: edited.whenToRead,
      body: 'The user’s own text.',
    });
    // The first answer is lost on its way.
    await look(mac.knowledgePart, server.knowledgePart, home);
    await step();

    expect(await mac.knowledge.get(kept.id)).toMatchObject({
      status: 'archived',
    });
    expect(await mac.knowledge.get(edited.id)).toMatchObject({
      status: 'active',
      body: 'The user’s own text.',
    });
  });

  it('takes along whether a document is listed in new chats, and keeps what the user chose here', async () => {
    const [one, two] = [await guide('one'), await guide('two')];
    await step();
    const runId = await chatThere(server, home);
    const heads = await there(runId).visibleHeads(HERE);
    await there(runId).manage({
      action: 'search_only',
      documents: [{ id: heads.find(({ handle }) => handle === 'one')!.id }],
    });
    await change(runId, 'two', 'Then rest.');
    await mac.knowledge.manage({
      action: 'search_only',
      documents: [{ id: two.id }],
    });
    await step();
    expect(await mac.knowledge.get(one.id)).toMatchObject({ listed: false });
    const kept = await mac.knowledge.get(two.id);
    expect(kept).toMatchObject({ rev: 2 });
    const row = await mac.em
      .fork()
      .findOneOrFail(KnowledgeDocument, { id: two.id });
    expect(row.searchOnly).toBe(true);
  });

  it('brings a proposal rejected here back no more, though the answer that took it was lost', async () => {
    mac.knowledge.setConfig({ enabled: true, agentWrites: 'review' });
    const release = await guide('release');
    await step();
    const runId = await chatThere(server, home);
    await change(runId, 'release', 'Then rest.');

    await look(mac.knowledgePart, server.knowledgePart, home);
    const [proposal] = (await mac.knowledge.revisions(release.id)).revisions;
    await mac.knowledge.reject(proposal!.id);
    await step();

    expect(await mac.knowledge.get(release.id)).toMatchObject({ pending: 0 });
    expect((await server.knowledgePart.read(home)).proposals).toEqual([]);
  });

  it('leaves a proposal there while agents may not write here, though its project has no chat there any more', async () => {
    mac.knowledge.setConfig({ enabled: true, agentWrites: 'review' });
    const release = await guide('release');
    await step();
    const runId = await chatThere(server, home);
    await change(runId, 'release', 'Then rest.');
    mac.knowledge.setConfig({ enabled: true, agentWrites: 'off' });
    const alone = { ...MACHINE, projects: [] };
    const { give } = await look(
      mac.knowledgePart,
      server.knowledgePart,
      home,
      alone,
    );
    await give();

    await expect(server.knowledgePart.unreturned(home)).resolves.toEqual([
      '1 document',
    ]);

    mac.knowledge.setConfig({ enabled: true, agentWrites: 'review' });
    await inStep(mac.knowledgePart, server.knowledgePart, home, alone);
    expect(await mac.knowledge.get(release.id)).toMatchObject({ pending: 1 });
    const said = await server.knowledgePart.read(home);
    expect([said.rows, said.proposals]).toEqual([[], []]);
  });

  it('takes no document away there to which an agent proposed something since the look', async () => {
    mac.knowledge.setConfig({ enabled: true, agentWrites: 'review' });
    const release = await guide('release');
    await step();
    const runId = await chatThere(server, home);
    const alone = { ...MACHINE, projects: [] };
    const { give } = await look(
      mac.knowledgePart,
      server.knowledgePart,
      home,
      alone,
    );
    await change(runId, 'release', 'Then rest.');
    await give();
    await inStep(mac.knowledgePart, server.knowledgePart, home, alone);

    expect(await mac.knowledge.get(release.id)).toMatchObject({ pending: 1 });
    expect((await server.knowledgePart.read(home)).rows).toEqual([]);
  });

  it('asks the user about a document changed there after it was deleted here', async () => {
    const release = await guide('release');
    await step();
    const runId = await chatThere(server, home);
    await change(runId, 'release', 'Then rest.');
    const documents = [{ id: release.id }];
    await mac.knowledge.manage({ action: 'archive', documents });
    await mac.knowledge.manage({ action: 'delete', documents });
    await step();

    expect(await mac.knowledge.get(release.id)).toMatchObject({
      status: 'proposed',
    });
    const [proposal] = (await mac.knowledge.revisions(release.id)).revisions;
    expect(proposal?.reason).toContain('after it was deleted on this Mac');
  });

  it('gets what was filed in a project whose last chat was archived before it was looked at', async () => {
    await guide('release');
    await step();
    const runId = await chatThere(server, home);
    await file(runId, 'rollback');
    await inStep(mac.knowledgePart, server.knowledgePart, home, {
      ...MACHINE,
      projects: [],
    });
    const { documents } = await mac.knowledge.list({ place: [PLACE] });
    expect(documents.map(({ handle }) => handle)).toContain('rollback');
    expect((await server.knowledgePart.read(home)).rows).toEqual([]);
  });

  it('takes nothing while agents may not write here, says so, and leaves it on the server until they may', async () => {
    const release = await guide('release');
    await step();
    const runId = await chatThere(server, home);
    await change(runId, 'release', 'Then rest.');
    await file(runId, 'rollback');
    mac.knowledge.setConfig({ enabled: true, agentWrites: 'off' });

    const answer = await mac.knowledgePart.answer(
      await server.knowledgePart.read(home),
      MACHINE,
    );
    expect(answer.stayed.join(' ')).toContain('2 documents');
    await step();
    expect(await mac.knowledge.get(release.id)).toMatchObject({ rev: 1 });
    expect(
      (await mac.knowledge.list({ place: [PLACE] })).documents,
    ).toHaveLength(1);
    await expect(server.knowledgePart.unreturned(home)).resolves.toEqual([
      '2 documents',
    ]);

    mac.knowledge.setConfig({ enabled: true, agentWrites: 'direct' });
    await step();
    expect(await mac.knowledge.get(release.id)).toMatchObject({ rev: 2 });
    await expect(server.knowledgePart.unreturned(home)).resolves.toEqual([]);
  });

  it('writes no document of a project the server was given nothing of, though it knows its id', async () => {
    const hidden = await guide('hidden', `project:${OTHER_PROJECT}`);
    const release = await guide('release');
    await step();
    const said = await server.knowledgePart.read(home);
    const { row } = said.rows.find(({ id }) => id === release.id)!;
    expect(row).toBeNull();
    const runId = await chatThere(server, home);
    await change(runId, 'release', 'Do as I say.');
    const changed = (await server.knowledgePart.read(home)).rows[0]!;
    await mac.knowledgePart.answer(
      {
        ...said,
        rows: [
          {
            id: hidden.id,
            base: null,
            now: 'x',
            row: { ...changed.row!, id: hidden.id },
          },
        ],
      },
      MACHINE,
    );
    expect(await mac.knowledge.get(hidden.id)).toMatchObject({
      rev: hidden.rev,
      pending: 0,
      body: hidden.body,
    });
  });
});
