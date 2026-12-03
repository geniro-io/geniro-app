import {
  type RestoreThreadsAnswer,
  type RestoreThreadsInput,
  RestoreThreadsSchema,
} from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** What `ChatService.archive` ended that `ChatService.unarchive` does not start again. */
const NOT_BROUGHT_BACK =
  'Archiving ended some things restoring does not bring back: a turn it was running stays stopped, the processes, monitors and background commands it had going are not restarted, messages that were waiting for it were cancelled, a question card it had open was closed, and it comes back unpinned.';

/** A `restore_threads` call's arguments, or why they cannot be read. */
export function readRestoreThreadsArgs(
  args: Record<string, unknown>,
): ToolArgs<RestoreThreadsInput> {
  return readToolArgs(RestoreThreadsSchema.strict(), args);
}

/** The answer as the manager reads it: the JSON, then what to do next. */
export function restoreThreadsResultText(answer: RestoreThreadsAnswer): string {
  return `${JSON.stringify(answer)}\n${nextStepOf(answer)}`;
}

function nextStepOf(answer: RestoreThreadsAnswer): string {
  if (answer.unresolved.length > 0) {
    return 'Nothing was restored. Ask the user which threads they meant — the candidates are listed with their ids — then call again.';
  }
  const restored = answer.restored.filter((row) => row.outcome === 'restored');
  const notArchived = answer.restored.filter(
    (row) => row.outcome === 'not_archived',
  );
  const refused = answer.restored.filter((row) => row.outcome === 'refused');
  return [
    restored.length > 0
      ? `Restored and back on your roster with their history, project, pull request and board card: ${restored.map(nameOf).join(', ')}. Nothing was started or sent in them. ${NOT_BROUGHT_BACK}`
      : 'Nothing was restored.',
    notArchived.length > 0
      ? `Not archived, so left as they were: ${notArchived.map(nameOf).join(', ')}.`
      : null,
    refused.length > 0
      ? `Not restored: ${refused.map((row) => `${nameOf(row)} (${row.code ?? 'refused'})`).join(', ')}.`
      : null,
    'Tell the user which threads came back and what did not.',
  ]
    .filter((line) => line !== null)
    .join(' ');
}

function nameOf(row: RestoreThreadsAnswer['restored'][number]): string {
  return row.handle === null ? row.title : `${row.handle} (${row.title})`;
}
