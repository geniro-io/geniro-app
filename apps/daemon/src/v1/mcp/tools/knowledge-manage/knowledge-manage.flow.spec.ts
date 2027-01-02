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
  PROJECT_B,
  SHARED_TEAM,
  WORLD_RUNS,
} from '../../../knowledge/__tests__/knowledge-world';
import type { KnowledgeService } from '../../../knowledge/services/knowledge.service';
import { Project } from '../../../projects/entity/project.entity';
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
    knowledge.useLabelTexts(async () => []);
    knowledge.useTeamTexts({
      nameOf: async (slug) => (slug === SHARED_TEAM ? 'Crew' : null),
      referencesTo: async () => ({ sources: [], unread: [] }),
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
      {
        action: 'move',
        documents: [{ handle: 'kept-here' }],
        to: TEAM,
        reason: 'The crew uses it.',
      },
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
      {
        action: 'move',
        documents: [{ handle: 'moving', rev: 1 }],
        to: TEAM,
        reason: 'The crew uses it.',
      },
      CALL,
    );

    expect(textOf(answer)).toContain(
      `moving in team Crew (${TEAM}), rev 1, active`,
    );
    expect(await knowledge.get(made.id)).toMatchObject({ place: TEAM, rev: 1 });
  });

  it.each([
    ['posted', 'posted'],
    ['declined', 'deny'],
    ['taken', 'allow'],
  ] as const)(
    'names a project the chat cannot see by its key alone in the whole answer to a %s card, while the user’s card names it',
    async (_, press) => {
      const secret = 'Skunkworks acquisition';
      await world.orm.em
        .fork()
        .nativeUpdate(Project, { id: PROJECT_B }, { name: secret });
      await create('sent-away', 'global');
      const cards = new ResourceCardBroker();
      cards.register(CALL.runId, CALL.memberId, async (card) => {
        parked.push(card);
        if (press === 'allow') {
          return resources.write(card, {
            runId: CALL.runId,
            requestId: 'card-1',
          });
        }
        return { status: press === 'deny' ? 'declined' : 'posted' };
      });
      const chat = new KnowledgeManageTool(
        cards,
        resources,
        knowledge,
        ownPlacesOnly(),
      );

      const answer = await chat.call(
        HOST_KNOWLEDGE_MANAGE_TOOL,
        {
          action: 'move',
          documents: [{ handle: 'sent-away' }],
          to: `project:${PROJECT_B}`,
          reason: 'Beta alone uses it.',
        },
        CALL,
      );

      expect(parked[0]?.input.summary).toBe(
        `Move sent-away to project ${secret}`,
      );
      const whole = JSON.stringify(answer);
      expect(whole).toContain(`Move sent-away to project:${PROJECT_B}`);
      expect(whole).not.toContain(secret);
    },
  );
});
