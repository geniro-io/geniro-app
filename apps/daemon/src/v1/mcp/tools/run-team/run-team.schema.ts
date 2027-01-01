import {
  MAX_CHAT_TEAM_MEMBERS,
  MAX_RUN_TEAM_PLAN_LINES,
} from '../../../teams/teams.types';
import { toolInputSchema } from '../tool-args';
import { ListedArgsSchema } from './run-team.reader';

const MEMBER_FIELDS: Record<string, string> = {
  id: "For an agent you describe: a short id, unique here (letters, digits, dashes), such as 'tax-rules'",
  uses: 'Instead of describing one: the handle or name of a saved agent, as list_agents names it. It runs as it is saved, so send only task and title with it',
  name: 'Display name: short, saying which part it has. The user sees it under this chat',
  title:
    'Its part in one line, up to 200 characters, shown beside its name while it works',
  task: 'The whole task, in full: it is all the agent is told. Geniro hands it over; you do not call the agent for it',
  role: 'Optional: what it does, for the other agents',
  instructions: 'Optional: private standing instructions, its own turns only',
  agent:
    'For an agent you describe: the CLI it runs — an installed one; pick the one that fits the work',
  model: 'A model that CLI knows; leave it out for the CLI default',
  effort: 'Reasoning effort that CLI takes; leave it out for its default',
  configDir:
    "Only when the user names another account for it: the `configDir` board_vocabulary lists under `profiles` for that CLI. Left out, it takes this chat's own account where it runs this chat's CLI, else that CLI's default one",
};

/** Puts each field's description on a generated schema's properties. */
function described(
  schema: Record<string, unknown>,
  descriptions: Record<string, string>,
): Record<string, unknown> {
  const properties = schema.properties as Record<
    string,
    Record<string, unknown>
  >;
  for (const [key, description] of Object.entries(descriptions)) {
    if (properties[key] !== undefined) {
      properties[key] = { ...properties[key], description };
    }
  }
  return schema;
}

/**
 * `run_team`'s arguments, GENERATED from the schema a call is read against, so
 * the shape shown cannot drift from the one held. ONE schema for both forms: a
 * claude chat that becomes a team keeps the schema it loaded as a chat, and a
 * schema per form left its lead calling the start form's.
 */
export function runTeamSchema(): Record<string, unknown> {
  const schema = described(toolInputSchema(ListedArgsSchema), {
    user_words:
      'When the user asked for other agents: the words they asked with, copied exactly from their own message. Never a bare yes ("да", "ok"), which asks for nobody. Leave it out when the idea is yours, also when they said yes to it, and send everything else all the same: the user is then asked whether to split the work',
    summary:
      'One line for the card: what the agents will do, or what the change does',
    reason:
      'One sentence for the card: why these parts can go on at the same time, or why the change is needed',
    plan: `Optional, with team: the plan, one short step per line, at most ${MAX_RUN_TEAM_PLAN_LINES}`,
    team: `Always sent to START agents from an ordinary chat, the first time too: members, one entry per agent, each with its own part of the work (at most ${MAX_CHAT_TEAM_MEMBERS} beside this chat). Do not list this chat`,
    edits: `To CHANGE the agents you lead: one edit per agent — {op: 'add', member} with the same fields a team member takes; {op: 'remove', memberId}; {op: 'update', memberId, role?, task?, instructions?, agent?, model?, effort?, configDir?} with only the fields that change — yours included, to move yourself to another CLI, model or profile. Ids are the ones your "May call" block names; name yourself 'self'. Never sent from an ordinary chat`,
  });
  const team = (schema.properties as Record<string, Record<string, unknown>>)
    .team as Record<string, unknown>;
  const members = (team.properties as Record<string, Record<string, unknown>>)
    .members as Record<string, unknown>;
  described(members.items as Record<string, unknown>, MEMBER_FIELDS);
  return schema;
}
