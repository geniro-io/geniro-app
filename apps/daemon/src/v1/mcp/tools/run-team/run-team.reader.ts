import { z } from 'zod';

import { SINGLE_AGENT_NODE } from '../../../agents/chat.types';
import { callTitleFromMessage } from '../../../agents/utils/call-title';
import { asRecord } from '../../../agents/utils/json-util';
import { AgentKindSchema } from '../../../runs/runs.types';
import {
  type AgentStartOutcome,
  argvSafe,
  MAX_CHAT_TEAM_MEMBERS,
  MAX_MEMBER_NAME_LENGTH,
  MAX_RUN_TEAM_PLAN_LINES,
  type ProposalOutcome,
  type RunTeamAgentRequest,
  type RunTeamChangeRequest,
  type RunTeamEdit,
  type RunTeamStartRequest,
  SLUG_RE,
} from '../../../teams/teams.types';
import type { ToolArgs } from '../../mcp.types';
import { reasonField, summaryField } from '../propose-team/propose-team.reader';
import { readToolArgs } from '../tool-args';

export const RUN_TEAM_TASK_MAX = 4000;
export const RUN_TEAM_TEXT_MAX = 20_000;
export const RUN_TEAM_TITLE_MAX = 200;
export const RUN_TEAM_PLAN_LINE_MAX = 300;
const PROFILE_MAX = 4096;

const visible = (max: number) =>
  z.string().min(1).max(max).refine(argvSafe, 'must not contain NUL');

const memberIdField = z
  .string()
  .min(1)
  .max(40)
  .regex(SLUG_RE, 'letters, digits, dashes and underscores')
  .refine(
    (id) => id !== SINGLE_AGENT_NODE,
    `'${SINGLE_AGENT_NODE}' is this chat's own id`,
  );

const MemberArgsSchema = z
  .object({
    id: memberIdField.optional(),
    uses: visible(200).optional(),
    name: visible(MAX_MEMBER_NAME_LENGTH).optional(),
    title: visible(RUN_TEAM_TITLE_MAX).optional(),
    task: visible(RUN_TEAM_TASK_MAX),
    role: visible(RUN_TEAM_TEXT_MAX).optional(),
    instructions: visible(RUN_TEAM_TEXT_MAX).optional(),
    agent: AgentKindSchema.optional(),
    model: visible(200).optional(),
    effort: visible(40).optional(),
    configDir: visible(PROFILE_MAX).optional(),
  })
  .strict();

export const StartArgsSchema = z
  .object({
    user_words: visible(RUN_TEAM_TEXT_MAX).optional(),
    summary: summaryField,
    reason: reasonField,
    plan: z
      .array(visible(RUN_TEAM_PLAN_LINE_MAX))
      .min(1)
      .max(MAX_RUN_TEAM_PLAN_LINES)
      .optional(),
    team: z
      .object({
        name: visible(MAX_MEMBER_NAME_LENGTH).optional(),
        members: z.array(MemberArgsSchema).min(1).max(MAX_CHAT_TEAM_MEMBERS),
      })
      .strict(),
  })
  .strict();

const EditArgsSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), member: MemberArgsSchema }).strict(),
  z.object({ op: z.literal('remove'), memberId: z.string().min(1) }).strict(),
  z
    .object({
      op: z.literal('update'),
      memberId: z.string().min(1),
      role: visible(RUN_TEAM_TEXT_MAX).optional(),
      task: visible(RUN_TEAM_TASK_MAX).optional(),
      instructions: visible(RUN_TEAM_TEXT_MAX).optional(),
      agent: AgentKindSchema.optional(),
      model: visible(200).optional(),
      effort: visible(40).optional(),
      configDir: visible(PROFILE_MAX).optional(),
    })
    .strict(),
]);

export const ChangeArgsSchema = z
  .object({
    user_words: visible(RUN_TEAM_TEXT_MAX).optional(),
    summary: summaryField,
    reason: reasonField,
    edits: z
      .array(EditArgsSchema)
      .min(1)
      .max(MAX_CHAT_TEAM_MEMBERS * 2),
  })
  .strict();

/** Both forms' arguments in one shape: what the tool lists, whatever the form. */
export const ListedArgsSchema = z
  .object({
    user_words: StartArgsSchema.shape.user_words,
    summary: summaryField,
    reason: reasonField,
    plan: StartArgsSchema.shape.plan,
    team: StartArgsSchema.shape.team.optional(),
    edits: ChangeArgsSchema.shape.edits.optional(),
  })
  .strict();

type MemberArgs = z.infer<typeof MemberArgsSchema>;

/** One agent as it was sent: a saved one by `uses`, else one described in place; or what is missing. */
function readAgent(
  sent: MemberArgs,
  at: number,
): { agent: RunTeamAgentRequest } | { error: string } {
  const title = sent.title ?? callTitleFromMessage(sent.task);
  if (sent.uses !== undefined) {
    const extra = (
      ['agent', 'model', 'effort', 'configDir', 'role', 'instructions'] as const
    ).filter((field) => sent[field] !== undefined);
    return extra.length > 0
      ? {
          error: `'${sent.uses}' is a saved agent and runs as it is saved: leave out ${extra.join(', ')}, or describe an agent of your own without uses`,
        }
      : { agent: { uses: sent.uses, task: sent.task, title } };
  }
  const { id, name, agent } = sent;
  if (id === undefined || name === undefined || agent === undefined) {
    return {
      error: `agent ${at + 1} needs id, name and agent (the CLI it runs), or uses with a saved agent's handle`,
    };
  }
  const { uses: _uses, ...described } = sent;
  return { agent: { ...described, id, name, agent, title } };
}

function readAgents(
  sent: readonly MemberArgs[],
): { agents: RunTeamAgentRequest[] } | { error: string } {
  const agents: RunTeamAgentRequest[] = [];
  for (const [at, member] of sent.entries()) {
    const read = readAgent(member, at);
    if ('error' in read) {
      return read;
    }
    agents.push(read.agent);
  }
  const ids = agents.map((agent) => ('id' in agent ? agent.id : null));
  const twice = ids.find((id, at) => id !== null && ids.indexOf(id) !== at);
  return twice === undefined
    ? { agents }
    : { error: `two agents share the id '${twice}'` };
}

/** Whether these arguments start agents rather than change the ones there are: a `team`, or edits that only add. */
export function startsAgents(args: Record<string, unknown>): boolean {
  const { edits } = args;
  return (
    'team' in args ||
    (Array.isArray(edits) &&
      edits.length > 0 &&
      edits.every((edit) => asRecord(edit)?.op === 'add'))
  );
}

/** The start form's arguments, or what is wrong with them. Never throws. */
export function readRunTeamStartArgs(
  args: Record<string, unknown>,
): ToolArgs<RunTeamStartRequest> {
  const { edits, ...rest } = args;
  const sent =
    edits === undefined || 'team' in args
      ? args
      : {
          ...rest,
          team: {
            members: Array.isArray(edits)
              ? edits.map((edit) => asRecord(edit)?.member)
              : [],
          },
        };
  if (!startsAgents(args)) {
    return {
      ok: false,
      error:
        'send team with the agents to start, each with its task; edits that remove or update an agent need one in this chat already',
    };
  }
  const read = readToolArgs(StartArgsSchema, sent);
  if (!read.ok) {
    return read;
  }
  const { summary, reason, plan = [], team, user_words: words } = read.query;
  const agents = readAgents(team.members);
  if ('error' in agents) {
    return { ok: false, error: agents.error };
  }
  return {
    ok: true,
    query: {
      summary,
      reason,
      plan,
      userWords: words ?? null,
      members: agents.agents,
    },
  };
}

/** The change form's arguments, or what is wrong with them. Never throws. */
export function readRunTeamChangeArgs(
  args: Record<string, unknown>,
): ToolArgs<RunTeamChangeRequest> {
  if ('plan' in args || 'team' in args) {
    return {
      ok: false,
      error:
        'you lead a saved team — change it with edits (one per agent); plan and team only start agents from an ordinary chat',
    };
  }
  const read = readToolArgs(ChangeArgsSchema, args);
  if (!read.ok) {
    return read;
  }
  const { summary, reason } = read.query;
  const added = readAgents(
    read.query.edits.flatMap((edit) =>
      edit.op === 'add' ? [edit.member] : [],
    ),
  );
  if ('error' in added) {
    return { ok: false, error: added.error };
  }
  const agents = [...added.agents];
  const edits = read.query.edits.map((edit): RunTeamEdit =>
    edit.op === 'add' ? { op: 'add', member: agents.shift()! } : edit,
  );
  const touched = edits.map((edit) =>
    edit.op !== 'add'
      ? edit.memberId
      : 'uses' in edit.member
        ? edit.member.uses
        : edit.member.id,
  );
  const twice = touched.find((id, at) => touched.indexOf(id) !== at);
  if (twice !== undefined) {
    return {
      ok: false,
      error: `'${twice}' is named by two edits — put everything for one agent in one edit`,
    };
  }
  return { ok: true, query: { summary, reason, edits } };
}

/** What the agent is told once its change is on a card, or is refused. */
export function runTeamResultText(outcome: ProposalOutcome): string {
  if (outcome.status === 'refused') {
    return `Not proposed — ${outcome.code}: ${outcome.message}. No card was shown.`;
  }
  return "Shown to the user on a card: a change to this chat's agents. Nothing changes until they press Apply. End your turn now — their verdict arrives as your next message.";
}

/** What the agent is told once it asked to start others. */
export function agentStartResultText(outcome: AgentStartOutcome): string {
  switch (outcome.status) {
    case 'refused':
      return `Not started — ${outcome.code}: ${outcome.message}`;
    case 'starting':
      return JSON.stringify({
        ...outcome,
        note: 'They begin by themselves once this reply ends, or have begun already: Geniro gives each its task, so call none of them for it. End your turn now; you are started again with their results.',
      });
    case 'asked':
      return JSON.stringify({
        status: outcome.status,
        note: `The user sees one card${outcome.suggested ? ' that suggests the split' : ''}. End your turn now: on Start, Geniro gives each agent its task by itself and you are started again with their results; any other answer arrives as your next message. ${outcome.suggested ? 'A message they type instead of pressing Start closes the card and starts nobody: when it only says yes, call run_team again for a new card and leave user_words out: a yes is not a request for agents. Never' : 'Never'} start agents for this with another tool, your CLI's own sub-agents included.`,
      });
  }
}
