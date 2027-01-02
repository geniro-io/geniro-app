import { describe, expect, it, vi } from 'vitest';

import { HOST_KNOWLEDGE_MANAGE_TOOL } from '../../../agents/chat.types';
import { ResourceCardBroker } from '../../../agents/services/resource-card.broker';
import {
  type ResourceCardAdapter,
  ResourceCardService,
} from '../../../agents/services/resource-card.service';
import type { KnowledgeManageArgs } from '../../../knowledge/knowledge.types';
import type { KnowledgeService } from '../../../knowledge/services/knowledge.service';
import { ownStore } from '../../../machines/__tests__/own-store';
import type { RunPlace } from '../../../projects/projects.types';
import {
  AGENT_SCOPE,
  CALL,
  ordinaryChat,
  ownPlacesOnly,
  projectChat,
} from '../__tests__/knowledge-tool-fixtures';
import type { KnowledgeToolGates } from '../knowledge-mcp-tool';
import { KnowledgeManageTool } from './knowledge-manage.tool';

const MOVE = {
  action: 'move',
  documents: [{ handle: 'release-guide', rev: 1 }],
  to: 'team:crew',
  reason: 'The crew alone uses it.',
};

function setUp(
  gates: KnowledgeToolGates,
  options: { agentsMayWrite?: boolean; sink?: boolean } = {},
) {
  const prepared: KnowledgeManageArgs[] = [];
  const adapter: ResourceCardAdapter<KnowledgeManageArgs> = {
    toolName: HOST_KNOWLEDGE_MANAGE_TOOL,
    prepare: async (args) => {
      prepared.push(args);
      return {
        ok: true,
        card: {
          toolName: HOST_KNOWLEDGE_MANAGE_TOOL,
          plan: {},
          input: {
            resource: 'knowledge',
            action: 'change',
            name: 'release-guide',
            summary: 'Move release-guide to team Crew',
            primary: 'Move',
          },
        },
      };
    },
    write: async () => ({ status: 'saved' }),
  };
  const resources = new ResourceCardService();
  resources.register(adapter);
  const cards = new ResourceCardBroker();
  if (options.sink !== false) {
    cards.register(CALL.runId, CALL.memberId, async () => ({
      status: 'saved',
      note: '- release-guide in Global → release-guide in team Crew, rev 1, active.',
    }));
  }
  const knowledge = {
    enabled: true,
    agentsMayWrite: options.agentsMayWrite ?? true,
    callScope: vi.fn(async () => AGENT_SCOPE),
    placeNamed: vi.fn(async (place: RunPlace) => place),
  };
  const tool = new KnowledgeManageTool(
    cards,
    resources,
    ownStore(knowledge) as unknown as KnowledgeService,
    gates,
  );
  return { tool, prepared, knowledge };
}

const textOf = (answer: { content: { type: string; text?: string }[] }) =>
  answer.content[0]?.text ?? '';

describe('KnowledgeManageTool', () => {
  it('is listed only where a card can be raised and agents may change knowledge', () => {
    expect(setUp(ownPlacesOnly()).tool.list(CALL)).toHaveLength(1);
    expect(setUp(ownPlacesOnly(), { sink: false }).tool.list(CALL)).toEqual([]);
    expect(
      setUp(ownPlacesOnly(), { agentsMayWrite: false }).tool.list(CALL),
    ).toEqual([]);
  });

  it("hands the card the run's own places, never a place from the arguments", async () => {
    const { tool, prepared } = setUp(ownPlacesOnly());

    const answer = await tool.call(HOST_KNOWLEDGE_MANAGE_TOOL, MOVE, CALL);

    expect(answer.isError).toBeFalsy();
    expect(textOf(answer)).toContain('Done: the user pressed Move');
    expect(prepared).toEqual([{ ...MOVE, scope: AGENT_SCOPE.place }]);
    expect(
      await tool.call(
        HOST_KNOWLEDGE_MANAGE_TOOL,
        { ...MOVE, scope: { projectId: 'p9', teamSlug: null } },
        CALL,
      ),
    ).toMatchObject({ isError: true });
  });

  it('lists and takes `project` and `team` in a project chat, and finds the documents in the place named', async () => {
    const { tool, prepared, knowledge } = setUp(projectChat());

    const properties = Object.keys(
      tool.list(CALL)[0]?.inputSchema.properties ?? {},
    );
    await tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { ...MOVE, project: 'p2' },
      CALL,
    );

    expect(properties).toEqual(expect.arrayContaining(['project', 'team']));
    expect(knowledge.placeNamed).toHaveBeenCalledWith({
      projectId: 'p2',
      teamSlug: null,
    });
    expect(prepared[0]?.scope).toEqual({ projectId: 'p2', teamSlug: null });
  });

  it('lets an ordinary chat name a team and never a project, and a team member neither', async () => {
    const ordinary = setUp(ordinaryChat());
    expect(
      Object.keys(ordinary.tool.list(CALL)[0]?.inputSchema.properties ?? {}),
    ).not.toContain('project');
    const refused = await ordinary.tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { ...MOVE, project: 'p2' },
      CALL,
    );
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain('cannot name a project');
    expect(ordinary.prepared).toEqual([]);

    const member = setUp(ownPlacesOnly());
    const named = await member.tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { ...MOVE, team: 'crew' },
      CALL,
    );
    expect(textOf(named)).toContain('cannot name a team');
  });

  it('refuses unread arguments with no card', async () => {
    const { tool, prepared } = setUp(ownPlacesOnly());

    const answer = await tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      { ...MOVE, action: 'copy' },
      CALL,
    );

    expect(answer.isError).toBe(true);
    expect(prepared).toEqual([]);
  });

  it.each([
    ['a step with no reason', { ...MOVE, reason: undefined }],
    ['a reason of hidden characters', { ...MOVE, reason: 'a\u202eb' }],
    [
      'an archive that does not say what is lost',
      { ...MOVE, action: 'archive', to: undefined },
    ],
    ['a move that names a loss', { ...MOVE, lost: 'The old steps.' }],
    ['a move that names a replacement', { ...MOVE, replaced_by: 'x.md' }],
  ])('draws no card for %s', async (_, args) => {
    const { tool, prepared } = setUp(ownPlacesOnly());

    const answer = await tool.call(HOST_KNOWLEDGE_MANAGE_TOOL, args, CALL);

    expect(answer.isError).toBe(true);
    expect(prepared).toEqual([]);
  });

  it('hands the card what the agent says of an archive', async () => {
    const { tool, prepared } = setUp(ownPlacesOnly());

    await tool.call(
      HOST_KNOWLEDGE_MANAGE_TOOL,
      {
        action: 'archive',
        documents: [{ handle: 'release-guide' }],
        reason: 'The README says it.',
        replaced_by: 'docs/README.md',
        lost: 'Nothing.',
      },
      CALL,
    );

    expect(prepared[0]).toMatchObject({
      reason: 'The README says it.',
      replacedBy: 'docs/README.md',
      lost: 'Nothing.',
    });
  });
});
