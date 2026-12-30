import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { KnowledgeActor } from '../../knowledge/knowledge.types';
import {
  chatThere,
  type Geniro,
  geniro,
  inStep,
  look,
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
    const { documents } = await mac.knowledge.list({ place: PLACE });
    expect(documents.map(({ handle }) => handle).toSorted()).toEqual([
      'release',
      'rollback',
    ]);
    expect(await step()).toBe(0);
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
});
