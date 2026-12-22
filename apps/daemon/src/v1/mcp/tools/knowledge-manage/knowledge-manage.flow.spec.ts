import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  HOST_KNOWLEDGE_MANAGE_TOOL,
  type HostResourceCard,
  type HostResourceOutcome,
} from '../../../agents/chat.types';
import { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { KnowledgeManageCard } from '../../../agents/services/knowledge-manage-card';
import { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import { ResourceCardService } from '../../../agents/services/resource-card.service';
import {
  knowledgeWorld,
  PROJECT_A,
  PROJECT_B,
  SHARED_TEAM,
  WORLD_RUNS,
} from '../../../knowledge/__tests__/knowledge-world';
import type { KnowledgeService } from '../../../knowledge/services/knowledge.service';
import { Project } from '../../../projects/entity/project.entity';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
  MEMBER_ID,
  RUN_ID,
} from '../../code-mode/__tests__/execute-harness';
import {
  describeFunction,
  offeredFunctions,
} from '../../code-mode/api-catalog';
import { ScriptSandbox } from '../../code-mode/script-sandbox';
import type { McpCallContext } from '../../mcp.types';
import { ownPlacesOnly } from '../__tests__/knowledge-tool-fixtures';
import { KnowledgeManageTool } from './knowledge-manage.tool';

const sandbox = new ScriptSandbox();
afterAll(() => sandbox.onModuleDestroy());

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
    world = await knowledgeWorld({
      runs: [{ id: RUN_ID, teamId: SHARED_TEAM, projectId: PROJECT_A }],
    });
    knowledge = world.knowledge;
    knowledge.useInstructionTexts(() => '');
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

  it('is described to a script as its listing describes it, and a script’s call raises the very card a direct call does', async () => {
    await create('scripted', 'global');
    const args = {
      action: 'archive',
      documents: [{ handle: 'scripted', rev: 1 }],
    };
    const context = { ...CALL, runId: RUN_ID, memberId: MEMBER_ID };
    const cards = new ResourceCardBroker();
    cards.register(RUN_ID, MEMBER_ID, async (card) => {
      parked.push(card);
      return { status: 'declined' };
    });
    const offered = new KnowledgeManageTool(
      cards,
      resources,
      knowledge,
      ownPlacesOnly(),
    );
    const [listing] = offered.list(context);
    const fn = offeredFunctions([offered], context).get(offered.name);
    expect(
      fn &&
        describeFunction(offered.name, fn).endsWith(
          `\n\n${listing?.description}`,
        ),
    ).toBe(true);

    const direct = textOf(await offered.call(offered.name, args, context));
    const modes = new GeniroToolsModeService();
    modes.set('code');
    const { server, codeMode } = buildExecuteServer(sandbox, modes, [offered]);
    lendSink(codeMode);
    const reply = await executeCall(
      server,
      `return await geniro.knowledge_manage(${JSON.stringify(args)});`,
    );

    expect(executeAnswerOf(reply).result).toBe(direct);
    expect(parked).toHaveLength(2);
    expect(parked[1]).toEqual(parked[0]);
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
