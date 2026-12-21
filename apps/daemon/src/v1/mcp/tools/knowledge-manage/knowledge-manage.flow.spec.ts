import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  HOST_KNOWLEDGE_MANAGE_TOOL,
  type HostResourceCard,
  type HostResourceOutcome,
} from '../../../agents/chat.types';
import { KnowledgeManageCard } from '../../../agents/services/knowledge-manage-card';
import { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import { ResourceCardService } from '../../../agents/services/resource-card.service';
import {
  knowledgeWorld,
  SHARED_TEAM,
  WORLD_RUNS,
} from '../../../knowledge/__tests__/knowledge-world';
import type { KnowledgeService } from '../../../knowledge/services/knowledge.service';
import type { McpCallContext } from '../../mcp.types';
import { ownPlacesOnly } from '../__tests__/knowledge-tool-fixtures';
import { KnowledgeManageTool } from './knowledge-manage.tool';

const TEAM = `team:${SHARED_TEAM}`;
const CALL: McpCallContext = {
  runId: WORLD_RUNS.teamInA,
  memberId: 'lead',
  conversationId: null,
  caller: 'lead',
  requestId: 1,
  remote: false,
  whileCancellable: (call) => call(new AbortController().signal),
};

/**
 * The path an agent's call takes in a chat: the tool reads the arguments, the
 * card adapter builds the card, the broker parks it on the user, and only an
 * allowed verdict hands it to the write — as `ChatService` does for a pressed
 * resource card.
 */
describe('knowledge_manage through the card the user presses', () => {
  let world: Awaited<ReturnType<typeof knowledgeWorld>>;
  let knowledge: KnowledgeService;
  let tool: KnowledgeManageTool;
  let resources: ResourceCardService;
  let parked: HostResourceCard[];
  let verdict: 'allow' | 'deny';

  beforeEach(async () => {
    world = await knowledgeWorld();
    knowledge = world.knowledge;
    knowledge.useInstructionTexts(() => '');
    knowledge.useTeamTexts({
      nameOf: async (slug) => (slug === SHARED_TEAM ? 'Crew' : null),
      referencesTo: async () => [],
    });
    resources = new ResourceCardService();
    new KnowledgeManageCard(knowledge, resources).onModuleInit();
    parked = [];
    verdict = 'deny';
    const cards = new ResourceCardBroker();
    cards.register(
      CALL.runId,
      CALL.memberId,
      async (card): Promise<HostResourceOutcome> => {
        parked.push(card);
        return verdict === 'allow'
          ? resources.write(card, { runId: CALL.runId, requestId: 'card-1' })
          : { status: 'declined' };
      },
    );
    tool = new KnowledgeManageTool(
      cards,
      resources,
      knowledge,
      ownPlacesOnly(),
    );
  });

  afterEach(async () => {
    await world.close();
  });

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
  const textOf = (answer: { content: { type: string; text?: string }[] }) =>
    answer.content[0]?.text ?? '';

  it('writes nothing when the user declines the card', async () => {
    const made = await create('kept-here', 'global');

    const answer = await tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { action: 'move', documents: [{ handle: 'kept-here' }], to: TEAM },
      CALL,
    );

    expect(parked).toHaveLength(1);
    expect(answer.isError).toBeFalsy();
    expect(await knowledge.get(made.id)).toMatchObject({
      place: 'global',
      rev: 1,
    });
  });

  it('moves the document once the user allows the card, and the agent reads where it now stands', async () => {
    const made = await create('moving', 'global');
    verdict = 'allow';

    const answer = await tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { action: 'move', documents: [{ handle: 'moving', rev: 1 }], to: TEAM },
      CALL,
    );

    expect(textOf(answer)).toContain(
      `moving in team Crew (${TEAM}), rev 1, active`,
    );
    expect(await knowledge.get(made.id)).toMatchObject({ place: TEAM, rev: 1 });
  });

  it('raises no card, and writes nothing, while agents may only read; a card already parked is not saved once the user turns writes off', async () => {
    const made = await create('guarded', 'global');
    knowledge.setConfig({ enabled: true, agentWrites: 'off' });

    expect(tool.list(CALL)).toEqual([]);
    const refused = await tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { action: 'archive', documents: [{ handle: 'guarded' }] },
      CALL,
    );
    expect(refused.isError).toBe(true);
    expect(parked).toEqual([]);

    knowledge.setConfig({ enabled: true, agentWrites: 'direct' });
    const cards = new ResourceCardBroker();
    cards.register(CALL.runId, CALL.memberId, async (card) => {
      knowledge.setConfig({ enabled: true, agentWrites: 'off' });
      return resources.write(card, { runId: CALL.runId, requestId: 'card-2' });
    });
    const late = new KnowledgeManageTool(
      cards,
      resources,
      knowledge,
      ownPlacesOnly(),
    );
    const answer = await late.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { action: 'archive', documents: [{ handle: 'guarded' }] },
      CALL,
    );

    expect(textOf(answer)).toContain('no longer lets agents change knowledge');
    expect((await knowledge.get(made.id))?.status).toBe('active');
  });
});
