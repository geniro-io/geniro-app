import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  knowledgeWorld,
  PROJECT_A,
  SHARED_TEAM,
  WORLD_RUNS,
} from '../../knowledge/__tests__/knowledge-world';
import type { KnowledgeConfig } from '../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import type { McpCallContext } from '../mcp.types';
import { CALL, ownPlacesOnly } from './__tests__/knowledge-tool-fixtures';
import { KnowledgeReadTool } from './knowledge-read/knowledge-read.tool';
import { KnowledgeSaveTool } from './knowledge-save/knowledge-save.tool';

const TEAM = `team:${SHARED_TEAM}`;
const IN_A = `project:${PROJECT_A}`;

/**
 * What an agent's own knowledge tools hand back about an archived document,
 * a document's history and a document that moved, on a real store.
 */
describe('knowledge tools on archived, earlier and moved documents', () => {
  let world: Awaited<ReturnType<typeof knowledgeWorld>>;
  let knowledge: KnowledgeService;

  const start = async (agentWrites: KnowledgeConfig['agentWrites']) => {
    world = await knowledgeWorld({ agentWrites });
    knowledge = world.knowledge;
    knowledge.useInstructionTexts(() => '');
    knowledge.useLabelTexts(async () => []);
    knowledge.useTeamTexts({
      nameOf: async () => null,
      referencesTo: async () => ({ sources: [], unread: [] }),
    });
  };
  const call = async (
    run: string,
    name: 'knowledge_read' | 'knowledge_save',
    args: Record<string, unknown>,
  ) => {
    const context: McpCallContext = { ...CALL, runId: run };
    const tool =
      name === 'knowledge_read'
        ? new KnowledgeReadTool(knowledge, ownPlacesOnly())
        : new KnowledgeSaveTool(knowledge, ownPlacesOnly(), {
            carryOut: () => Promise.reject(new Error('unused')),
          });
    const answer = await tool.call(name, args, context);
    const [content] = answer.content;
    return {
      text: content?.type === 'text' ? content.text : '',
      isError: answer.isError === true,
    };
  };
  const create = async (handle: string, place: string, body: string) => {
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

  beforeEach(async () => {
    await start('direct');
  });

  afterEach(async () => {
    await world.close();
  });

  it('never hands an agent the text of an archived document, current or earlier, only what it needs to restore it', async () => {
    const made = await create('closed', 'global', 'Current secret steps.');
    await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'Later secret steps.',
    });
    await knowledge.setStatus(made.id, 'archived');

    const plain = await call(WORLD_RUNS.chatInA, 'knowledge_read', {
      handle: 'closed',
    });
    const version = await call(WORLD_RUNS.chatInA, 'knowledge_read', {
      handle: 'closed',
      version: 1,
      archived: true,
    });
    const history = await call(WORLD_RUNS.chatInA, 'knowledge_read', {
      handle: 'closed',
      history: true,
      archived: true,
    });

    expect(plain.text).toContain('ARCHIVED: `closed`');
    expect(version.isError).toBe(true);
    expect(history.text).toContain('Versions kept of `closed` (archived');
    for (const answer of [plain, version, history]) {
      expect(answer.text).not.toContain('secret steps');
    }
  });

  it("lists only a document's applied versions in its history, never a change waiting on review, and reads one by its number", async () => {
    await start('review');
    const made = await create('reviewed', 'global', 'Live steps.');
    const proposed = await call(WORLD_RUNS.chatInA, 'knowledge_save', {
      handle: 'reviewed',
      rev: 1,
      edits: [{ find: 'Live', replace: 'Proposed' }],
      reason: 'r',
    });
    expect(proposed.isError).toBe(false);
    expect((await knowledge.revisions(made.id)).revisions).toHaveLength(2);

    const history = await call(WORLD_RUNS.chatInA, 'knowledge_read', {
      handle: 'reviewed',
      history: true,
    });

    expect(history.text).toContain('- rev 1, applied');
    expect(history.text).not.toContain('pending');
    expect(
      (
        await call(WORLD_RUNS.chatInA, 'knowledge_read', {
          handle: 'reviewed',
          version: 1,
        })
      ).text,
    ).toContain('Live steps.');
  });

  it('refuses bringing a version back through knowledge_save and names the card step instead', async () => {
    const made = await create('versioned', 'global', 'Old.');
    await knowledge.edit(made.id, {
      rev: 1,
      title: made.title,
      whenToRead: made.whenToRead,
      body: 'New.',
    });

    const answer = await call(WORLD_RUNS.chatInA, 'knowledge_save', {
      handle: 'versioned',
      rev: 2,
      fromVersion: 1,
      reason: 'r',
    });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('restore_version');
    expect(await knowledge.get(made.id)).toMatchObject({
      rev: 2,
      body: 'New.',
    });
  });

  it('tells a running chat reading an old address where the document went when it reaches the new one, and only that a chat elsewhere sees nothing', async () => {
    const shared = await create('deploy-notes', IN_A, 'Deploy steps.');
    await knowledge.manage({
      action: 'move',
      documents: [{ id: shared.id, rev: 1 }],
      to: TEAM,
      handle: 'deploy-guide',
    });
    const hidden = await create('private-plan', IN_A, 'Private steps.');
    await knowledge.manage({
      action: 'move',
      documents: [{ id: hidden.id, rev: 1 }],
      to: 'project:p-beta',
      handle: 'private-plan-b',
    });

    const moved = await call(WORLD_RUNS.teamInA, 'knowledge_read', {
      handle: 'deploy-notes',
    });
    expect(moved.isError).toBe(false);
    expect(moved.text).toContain(
      'MOVED: `deploy-notes` is no longer here — the same document is `deploy-guide` in',
    );
    expect(moved.text).not.toContain('Deploy steps.');

    const never = await call(WORLD_RUNS.teamInA, 'knowledge_read', {
      handle: 'never-existed',
    });
    const gone = await call(WORLD_RUNS.teamInA, 'knowledge_read', {
      handle: 'private-plan',
    });
    expect(gone.isError).toBe(true);
    expect(gone.text).toBe(
      never.text.replaceAll('never-existed', 'private-plan'),
    );
    expect(gone.text).not.toContain('private-plan-b');
    expect(gone.text).not.toContain('p-beta');
  });
});
