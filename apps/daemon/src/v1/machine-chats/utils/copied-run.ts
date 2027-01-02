import type { RawRow } from '../dao/machine-copy.dao';

/** Columns of a chat's row that are this Mac's own, whatever its machine says: `MAC_FIELDS` as stored, and where it is. */
const KEPT_HERE = [
  'location',
  'project_id',
  'project_source',
  'task_id',
  'task_identifier',
  'workplace',
  'schedule_id',
  'schedule_fire_id',
  'group_id',
  'pinned_position',
  'color',
  'notes',
  'seen_at',
  'last_read_root_seq',
  'reflected_through_seq',
] as const;

/** What the machine alone acts on: a copy that held it would be continued, asked or priced here too. */
const LEFT_THERE = [
  'cwd',
  'config_dir',
  'home',
  'pending_question',
  'undelivered_answers',
  'pending_team_proposal',
  'pending_team_project_card',
  'pending_member_questions',
  'pending_context',
  'pending_agent_calls',
  'reset_wakes',
  'restart_continuation',
] as const;

/** The machine's row of a chat as this Mac keeps it, over what this Mac had. */
export function copiedRow(theirs: RawRow, own: RawRow): RawRow {
  const pick = (columns: readonly string[], from: RawRow): RawRow =>
    Object.fromEntries(columns.map((column) => [column, from[column] ?? null]));
  return {
    ...theirs,
    ...pick(LEFT_THERE, {}),
    ...pick(KEPT_HERE, own),
    pull_request_fix: 'off',
    deleted_at: null,
  };
}
