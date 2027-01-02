import { describe, expect, it, vi } from 'vitest';

import type { AnalysisBroker } from '../../agents/services/analysis.broker';
import type { BrowserBroker } from '../../agents/services/browser.broker';
import type { PluginProposalBroker } from '../../agents/services/plugin-proposal.broker';
import type { ProjectChatBroker } from '../../agents/services/project-chat.broker';
import type { ProjectInstructionsBroker } from '../../agents/services/project-instructions.broker';
import type { ProjectInstructionsChangeService } from '../../agents/services/project-instructions-change.service';
import type { TeamBuilderBroker } from '../../agents/services/team-builder.broker';
import type { TeamProposalBroker } from '../../agents/services/team-proposal.broker';
import type { PluginProposalService } from '../../plugins/services/plugin-proposal.service';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import type { AgentStartsService } from '../../teams/services/agent-starts.service';
import type { ChatTeamService } from '../../teams/services/chat-team.service';
import type { TeamProposalService } from '../../teams/services/team-proposal.service';
import type { McpCallContext } from '../mcp.types';
import type { BaseMcpTool } from '../tools/base-mcp-tool';
import { BrowserOpenTool } from '../tools/browser-open/browser-open.tool';
import { ProposeTeamTool } from '../tools/propose-team/propose-team.tool';
import { RunTeamTool } from '../tools/run-team/run-team.tool';
import { SavePluginTool } from '../tools/save-plugin/save-plugin.tool';
import { SaveProjectInstructionsTool } from '../tools/save-project-instructions/save-project-instructions.tool';

const CONTEXT = {
  runId: 'run-1',
  memberId: 'agent',
  conversationId: null,
  whileCancellable: <T>(call: (signal: AbortSignal) => Promise<T>) =>
    call(new AbortController().signal),
} as unknown as McpCallContext;

const IN_SCRIPT = { ...CONTEXT, scriptCallId: 'x1#3' } as McpCallContext;

const REFUSED = { status: 'refused', code: 'X', message: 'no' } as const;

/** The origin a stub was handed, wherever it sits among the call's arguments. */
function originOf(call: unknown[] | undefined): unknown {
  return call?.find(
    (arg) => typeof arg === 'object' && arg !== null && 'scriptCallId' in arg,
  );
}

interface Case {
  tool: string;
  args: Record<string, unknown>;
  build: () => { tool: BaseMcpTool; raise: { mock: { calls: unknown[][] } } };
}

/**
 * Each card tool over a stub of the one place its card is raised: the stub
 * is the boundary the call's origin crosses, and the row it writes is pinned
 * beside the service that writes it.
 */
const CASES: Case[] = [
  {
    tool: 'browser_open',
    args: { url: 'https://example.com/a' },
    build: () => {
      const run = vi.fn(async (..._args: unknown[]) => ({
        status: 'awaiting_approval',
        host: 'example.com',
      }));
      const broker = { canDrive: () => true, run } as unknown as BrowserBroker;
      return { tool: new BrowserOpenTool(broker), raise: run };
    },
  },
  {
    tool: 'save_plugin',
    args: {
      name: 'Prod deploys',
      command: 'echo {}',
      view: [{ id: 'root', component: 'Column', children: [] }],
    },
    build: () => {
      const propose = vi.fn(async (..._args: unknown[]) => ({
        status: 'declined',
      }));
      const cards = {
        canPropose: () => true,
        answersAtOnce: () => false,
        propose,
      } as unknown as PluginProposalBroker;
      const proposals = {
        prepare: async () => ({ ok: true, proposal: { slug: 'prod' } }),
        settled: async () => undefined,
      } as unknown as PluginProposalService;
      return { tool: new SavePluginTool(cards, proposals), raise: propose };
    },
  },
  {
    tool: 'save_project_instructions',
    args: {
      projectId: 'p1',
      blocks: [{ id: 'b1', title: 'Repo', text: 'Run the tests first.' }],
      baseRevision: 2,
    },
    build: () => {
      const propose = vi.fn(async (..._args: unknown[]) => ({
        status: 'declined',
      }));
      const cards = {
        canPropose: () => true,
        answersAtOnce: () => false,
        propose,
      } as unknown as ProjectInstructionsBroker;
      const changes = {
        saveForChat: (
          _change: unknown,
          _memberId: string,
          raise: (card: unknown) => Promise<unknown>,
        ) => raise({ projectId: 'p1' }),
      } as unknown as ProjectInstructionsChangeService;
      const tool = new SaveProjectInstructionsTool(
        { canAnalyse: () => false } as unknown as AnalysisBroker,
        {
          projectOf: () => null,
          canEdit: () => false,
        } as unknown as ProjectChatBroker,
        changes,
        cards,
      );
      return { tool, raise: propose };
    },
  },
  {
    tool: 'propose_team',
    args: { team: teamOf([member('lead')], { name: 'Team' }) },
    build: () => {
      const propose = vi.fn(async (..._args: unknown[]) => REFUSED);
      const tool = new ProposeTeamTool(
        { canPropose: () => true } as unknown as TeamProposalBroker,
        { canEdit: () => false } as unknown as TeamBuilderBroker,
        {
          canEdit: () => false,
          projectOf: () => null,
        } as unknown as ProjectChatBroker,
        { canAnalyse: () => false } as unknown as AnalysisBroker,
        { propose } as unknown as TeamProposalService,
      );
      return { tool, raise: propose };
    },
  },
  {
    tool: 'run_team',
    args: {
      summary: 'Review the open pull requests',
      reason: 'The user asked for a review team',
      plan: ['Read the diffs'],
      team: {
        name: 'Reviewers',
        members: [
          {
            id: 'dev',
            name: 'Dev',
            role: 'Reads the code',
            task: 'Read the diff',
            instructions: 'Be exact',
            agent: 'claude',
          },
        ],
      },
    },
    build: () => {
      const start = vi.fn(async (..._args: unknown[]) => REFUSED);
      const tool = new RunTeamTool(
        {
          canPropose: () => true,
          runTeamFormOf: () => 'start',
        } as unknown as TeamProposalBroker,
        {} as TeamProposalService,
        {} as ChatTeamService,
        { start } as unknown as AgentStartsService,
      );
      return { tool, raise: start };
    },
  },
];

describe('a card tool called from a script raises its card under that call’s origin', () => {
  it.each(CASES)(
    '$tool hands the call’s scriptCallId to where its card is raised',
    async ({ tool: name, args, build }) => {
      const { tool, raise } = build();

      await tool.call(name, args, IN_SCRIPT);

      expect(raise.mock.calls).toHaveLength(1);
      expect(originOf(raise.mock.calls[0])).toEqual({ scriptCallId: 'x1#3' });
    },
  );

  it.each(CASES)(
    '$tool raises the card of a call made outside any script under no origin',
    async ({ tool: name, args, build }) => {
      const { tool, raise } = build();

      await tool.call(name, args, CONTEXT);

      expect(raise.mock.calls).toHaveLength(1);
      expect(originOf(raise.mock.calls[0])).toBeUndefined();
    },
  );
});
