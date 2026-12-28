import { formatBytes } from '../format-bytes';
import type {
  ScriptCallState,
  ScriptCallView,
  ScriptView,
} from './script-payload';
import { knowledgeHandleArg, recordOf } from './tool-result-text';

/**
 * What a code-mode script did, in words, read from the calls it made: a title
 * for the card, a phrase per call, and the objects those calls created or
 * reached. Nothing here asks a model; every word comes from a call's own input
 * or answer.
 */

export type ScriptActionKind =
  'create' | 'send' | 'read' | 'change' | 'delete' | 'generic';

export type ScriptRef =
  | { kind: 'thread'; key: string; label: string; runId: string | null }
  | {
      kind: 'task';
      key: string;
      label: string;
      projectId: string | null;
      taskId: string | null;
    }
  | { kind: 'pr'; key: string; label: string; url: string };

export interface ScriptCallSummary {
  kind: ScriptActionKind;
  state: ScriptCallState;
  phrase: string;
  /** The call's key arguments on one line, secrets masked; null with none. */
  args: string | null;
  /** A short reading of what came back ("12 threads"); null with none. */
  note: string | null;
  refs: ScriptRef[];
}

export interface ScriptSummary {
  title: string;
  kind: ScriptActionKind;
  calls: ScriptCallSummary[];
  refs: ScriptRef[];
  /** What the calls read, when nothing was created or reached. */
  note: string | null;
}

export const MASKED_VALUE = '••••••';
/** What stands for a structure nested past the depth the mask reads. */
export const DEEPER = '…';
/** How long a value may run inside a title, an outcome or an arguments line. */
export const INLINE_VALUE_CHARS = 60;
/** How much of a call's answer its row shows. */
export const RESPONSE_PREVIEW_CHARS = 2000;
const ARGS_SHOWN = 3;
const MASK_DEPTH = 6;

const SECRET_KEY =
  /token$|secret|passw(?:or)?d|(?:api|secret|private|access)[_-]?key|cookie|authorization|credential|bearer/i;
const PULL_REQUEST_URL =
  /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)$/;
const WRITING_KINDS: ReadonlySet<ScriptActionKind> = new Set([
  'create',
  'send',
  'change',
  'delete',
]);

/** `text` cut to `limit` characters with an ellipsis. */
export function clip(text: string, limit: number = INLINE_VALUE_CHARS): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

/** A copy of `value` whose fields named like a secret read {@link MASKED_VALUE}. */
export function maskSecrets(value: unknown, depth = 0): unknown {
  if (depth > MASK_DEPTH) {
    return typeof value === 'object' && value !== null ? DEEPER : value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => maskSecrets(entry, depth + 1));
  }
  const record = recordOf(value);
  if (record === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(record).map(([key, entry]) => [
      key,
      SECRET_KEY.test(key) ? MASKED_VALUE : maskSecrets(entry, depth + 1),
    ]),
  );
}

/**
 * A call's answer as data: the whole text as JSON, or the JSON that runs to
 * the end from the start of a line after a note; else null.
 *
 * TWIN PARSER: `readScriptResult` in
 * `apps/daemon/src/v1/mcp/code-mode/script-result.ts`. It reads a tail only
 * from an answer its tool marked; a row holds no mark, so any tail reads here.
 */
export function answerValueOf(text: string | null): unknown {
  if (text === null) {
    return null;
  }
  const whole = parsed(text);
  if (whole !== undefined) {
    return whole;
  }
  for (const line of text.matchAll(/\n[ \t]*(?=[[{])/g)) {
    const value = parsed(text.slice(line.index + 1));
    if (value !== undefined) {
      return value;
    }
  }
  return null;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** A call's answer as its row shows it: JSON pretty and masked, cut to {@link RESPONSE_PREVIEW_CHARS}. */
export function responsePreview(text: string | null): string | null {
  if (text === null) {
    return null;
  }
  const value = answerValueOf(text);
  const shown =
    value === null ? text : JSON.stringify(maskSecrets(value), null, 2);
  return shown.length > RESPONSE_PREVIEW_CHARS
    ? `${shown.slice(0, RESPONSE_PREVIEW_CHARS)}…`
    : shown;
}

/** "1.4s" under a minute, "1m 5s" past it. */
export function formatScriptDuration(ms: number): string {
  const tenths = Math.round(ms / 100);
  if (tenths < 600) {
    return `${(tenths / 10).toFixed(1)}s`;
  }
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function summarizeScript(view: ScriptView): ScriptSummary {
  const calls = view.calls.map(summarizeCall);
  const finished = calls.filter((call) => call.state === 'done');
  const lead =
    finished.find((call) => WRITING_KINDS.has(call.kind)) ??
    finished[0] ??
    calls[0] ??
    null;
  const composed =
    lead === null
      ? 'Script'
      : calls.length > 1
        ? `${lead.phrase} and ${calls.length - 1} more`
        : lead.phrase;
  return {
    title: view.description ?? composed,
    kind: lead?.kind ?? 'generic',
    calls,
    refs: uniqueRefs(calls.flatMap((call) => call.refs)),
    note: calls.find((call) => call.note !== null)?.note ?? null,
  };
}

export function summarizeCall(call: ScriptCallView): ScriptCallSummary {
  const input = recordOf(call.input) ?? {};
  // A command stopped before it ended still answers with what it printed.
  const answered =
    call.state === 'done' || (call.state === 'unknown' && call.tool === 'Bash');
  const answer = answered ? answerValueOf(call.text) : null;
  const describe = DESCRIBERS[call.tool];
  const told: Told =
    call.state === 'notSent'
      ? { kind: 'generic', phrase: unsentPhrase(call.tool, input) }
      : (describe?.(input, answer, call.state) ?? {
          kind: 'generic',
          phrase: `Called ${spaced(call.tool)}`,
        });
  return {
    kind: told.kind,
    state: call.state,
    phrase: told.phrase,
    args: told.args === undefined ? argsLine(input) : told.args,
    note: told.note ?? null,
    refs: uniqueRefs([...(told.refs ?? []), ...pullRequestRefs(answer)]),
  };
}

/** Names the call without saying it did anything. */
function unsentPhrase(tool: string, input: Record<string, unknown>): string {
  if (tool === 'Bash') {
    return named('Command', input.command);
  }
  const name = spaced(tool);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

interface Told {
  kind: ScriptActionKind;
  phrase: string;
  note?: string | null;
  refs?: ScriptRef[];
  /** The arguments line, when the call's own input is not the right one to show; absent shows {@link argsLine}. */
  args?: string | null;
}

type Describer = (
  input: Record<string, unknown>,
  answer: unknown,
  state: ScriptCallState,
) => Told;

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function spaced(tool: string): string {
  return tool.replace(/_/g, ' ');
}

function named(prefix: string, value: unknown): string {
  const text = str(value);
  return text === null ? prefix : `${prefix}: ${clip(text)}`;
}

function counted(count: number, one: string, many: string = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

function listOf(answer: unknown, key: string): Record<string, unknown>[] {
  const list = Array.isArray(answer) ? answer : recordOf(answer)?.[key];
  return Array.isArray(list)
    ? list.flatMap((entry) => {
        const record = recordOf(entry);
        return record === null ? [] : [record];
      })
    : [];
}

function cardOf(answer: unknown): Record<string, unknown> | null {
  const record = recordOf(answer);
  return record === null ? null : (recordOf(record.task) ?? record);
}

function taskRef(card: Record<string, unknown> | null): ScriptRef[] {
  const label = str(card?.key) ?? str(card?.identifier);
  if (label === null) {
    return [];
  }
  return [
    {
      kind: 'task',
      key: `task:${label}`,
      label,
      projectId:
        str(recordOf(card?.project)?.id) ?? str(card?.projectId) ?? null,
      taskId: str(card?.id) ?? str(card?.taskId) ?? null,
    },
  ];
}

function threadRefs(entries: Record<string, unknown>[]): ScriptRef[] {
  return entries.flatMap((entry) => {
    const runId = str(entry.runId);
    const label =
      str(entry.title) ?? str(entry.handle) ?? str(entry.to) ?? runId;
    return label === null
      ? []
      : [
          {
            kind: 'thread' as const,
            key: `thread:${runId ?? label}`,
            label: clip(label),
            runId,
          },
        ];
  });
}

function taskKeyOf(
  input: Record<string, unknown>,
  card: Record<string, unknown> | null,
): string {
  return (
    str(card?.key) ??
    str(input.task) ??
    str(input.key) ??
    str(input.id) ??
    'a card'
  );
}

const resource =
  (kind: ScriptActionKind, verb: string, what: string): Describer =>
  (input) => ({
    kind,
    phrase: named(
      `${verb} ${what}`,
      input.name ?? input.title ?? input.slug ?? input.label,
    ),
  });

/** The last part of a path, as a file's name reads. */
function fileName(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part !== '')
      .pop() ?? path
  );
}

/** A list field of a fs answer, or null when the answer carries none. */
function fieldList(
  record: Record<string, unknown> | null,
  key: string,
): unknown[] | null {
  const list = record?.[key];
  return Array.isArray(list) ? list : null;
}

/** What a fs read returned: the whole file's line count, or the window of it read. */
function readNote(read: Record<string, unknown>): string | null {
  const { startLine, endLine, totalLines } = read;
  if (
    typeof startLine !== 'number' ||
    typeof endLine !== 'number' ||
    typeof totalLines !== 'number'
  ) {
    return null;
  }
  if (startLine === 1 && endLine === totalLines) {
    return counted(totalLines, 'line');
  }
  return endLine < startLine
    ? `no lines from ${startLine} of ${totalLines}`
    : `lines ${startLine}–${endLine} of ${totalLines}`;
}

/** A fs answer's count, marked when the answer was cut short. */
function fsNote(note: string, answer: Record<string, unknown> | null): string {
  return answer?.truncated === true ? `${note} (truncated)` : note;
}

/** An edit's own line: a file's name in the phrase, its whole path here. */
function fileArgs(path: string | null): string | null {
  return path === null ? null : `file_path: ${clip(path)}`;
}

function fileNamed(start: string, path: string | null): string {
  return path === null ? start : `${start}: ${fileName(path)}`;
}

function unmadeFile(
  verb: string,
  state: ScriptCallState,
  path: string | null,
): Told | null {
  const verdict =
    state === 'denied'
      ? 'refused'
      : state === 'failed'
        ? 'failed'
        : state === 'unknown'
          ? 'unconfirmed'
          : null;
  if (verdict === null) {
    return null;
  }
  return {
    kind: 'generic',
    phrase: fileNamed(`${verb} ${verdict}`, path),
    args: fileArgs(path),
  };
}

const DESCRIBERS: Readonly<Record<string, Describer>> = {
  Edit: (input, answer, state) => {
    const path = str(input.file_path);
    const unmade = unmadeFile('Edit', state, path);
    if (unmade !== null) {
      return unmade;
    }
    const replacements = recordOf(answer)?.replacements;
    return {
      kind: 'change',
      phrase: fileNamed('Edited file', path),
      note:
        typeof replacements === 'number' && replacements > 1
          ? `${replacements} replacements`
          : null,
      args: fileArgs(path),
    };
  },
  Write: (input, answer, state) => {
    const path = str(input.file_path);
    const unmade = unmadeFile('Write', state, path);
    if (unmade !== null) {
      return unmade;
    }
    const record = recordOf(answer);
    const created = record?.created === true;
    return {
      kind: created ? 'create' : 'change',
      phrase: fileNamed(created ? 'Created file' : 'Wrote file', path),
      note: formatBytes(
        typeof record?.bytes === 'number' ? record.bytes : null,
      ),
      args: fileArgs(path),
    };
  },
  start_thread: (input, answer) => ({
    kind: 'create',
    phrase: named('Started thread', input.title),
    note:
      str(input.project) === null ? null : `in ${clip(String(input.project))}`,
    refs: taskRef(recordOf(answer)),
  }),
  create_task: (input, answer) => {
    const card = cardOf(answer);
    const key = str(card?.key);
    return {
      kind: 'create',
      phrase:
        key === null
          ? named('Created card', input.title)
          : `Created card ${key}`,
      refs: taskRef(card),
    };
  },
  update_task: (input, answer) => {
    const card = cardOf(answer);
    return {
      kind: 'change',
      phrase: `Updated card ${taskKeyOf(input, card)}`,
      refs: taskRef(card),
    };
  },
  get_task: (input, answer) => {
    const card = cardOf(answer);
    return {
      kind: 'read',
      phrase: `Read card ${taskKeyOf(input, card)}`,
      refs: taskRef(card),
    };
  },
  plan_epic: (input, answer) => {
    const revision = recordOf(answer)?.revision;
    return {
      kind: 'create',
      phrase: named('Proposed a plan for', input.epic),
      note: typeof revision === 'number' ? `revision ${revision}` : null,
    };
  },
  report_epic_check: (input, answer) => {
    const unmet = recordOf(answer)?.unmet;
    return {
      kind: 'change',
      phrase: named('Reported the check of', input.epic),
      note: typeof unmet === 'number' && unmet > 0 ? `${unmet} not met` : null,
    };
  },
  delete_task: (input) => ({
    kind: 'delete',
    phrase: `Deleted card ${taskKeyOf(input, null)}`,
  }),
  list_tasks: (_input, answer) => ({
    kind: 'read',
    phrase: 'Listed cards',
    note: counted(listOf(answer, 'tasks').length, 'card'),
  }),
  list_projects: (_input, answer) => ({
    kind: 'read',
    phrase: 'Listed projects',
    note: counted(listOf(answer, 'projects').length, 'project'),
  }),
  message_thread: (input) => {
    const thread = str(input.thread);
    return {
      kind: 'send',
      phrase:
        thread === null ? 'Sent a message' : `Sent message to ${clip(thread)}`,
    };
  },
  tell_threads: (input, answer) => {
    const sent = listOf(answer, 'sent');
    const asked = Array.isArray(input.messages)
      ? input.messages.length
      : Array.isArray(input.threads)
        ? input.threads.length
        : sent.length;
    return {
      kind: 'send',
      phrase: `Messaged ${counted(sent.length || asked, 'thread')}`,
      refs: threadRefs(sent),
    };
  },
  answer_question: (input, answer) => {
    const record = recordOf(answer);
    const words = str(record?.answer);
    return words === null
      ? { kind: 'send', phrase: named('Not answered', input.thread) }
      : {
          kind: 'send',
          phrase: `Answered for you: ${clip(words)}`,
          refs: threadRefs(record === null ? [] : [record]),
        };
  },
  note_thread: (input) => ({
    kind: 'change',
    phrase: named('Noted thread', input.thread),
  }),
  archive_threads: (_input, answer) => {
    const archived = listOf(answer, 'archived');
    return {
      kind: 'change',
      phrase: `Archived ${counted(archived.length, 'thread')}`,
      refs: threadRefs(archived),
    };
  },
  restore_threads: (_input, answer) => {
    const restored = listOf(answer, 'restored');
    return {
      kind: 'change',
      phrase: `Restored ${counted(restored.length, 'thread')}`,
      refs: threadRefs(restored),
    };
  },
  read_command_center: (_input, answer) => ({
    kind: 'read',
    phrase: 'Read the command center roster',
    note: counted(listOf(answer, 'threads').length, 'thread'),
  }),
  list_threads: (_input, answer) => ({
    kind: 'read',
    phrase: 'Listed threads',
    note: counted(listOf(answer, 'threads').length, 'thread'),
  }),
  call_agent: (input) => ({
    kind: 'send',
    phrase: named('Called agent', input.agent ?? input.agent_id),
  }),
  message_agent: (input) => ({
    kind: 'send',
    phrase: named('Messaged agent call', input.call_id),
  }),
  await_agent: () => ({ kind: 'read', phrase: 'Collected an agent call' }),
  memory_search: (input) => ({
    kind: 'read',
    phrase: named('Searched memory', input.query ?? input.keywords),
  }),
  memory_read: () => ({ kind: 'read', phrase: 'Read memory entries' }),
  memory_save: (input) => ({
    kind: 'create',
    phrase: named('Saved to memory', input.title),
  }),
  memory_forget: (input) => ({
    kind: 'delete',
    phrase: named('Forgot memory entry', input.id),
  }),
  memory_feedback: () => ({ kind: 'change', phrase: 'Rated memory entries' }),
  knowledge_search: (input) => ({
    kind: 'read',
    phrase: named('Searched knowledge', input.query),
  }),
  knowledge_read: (input) => ({
    kind: 'read',
    phrase: named('Read knowledge', knowledgeHandleArg(input)),
  }),
  knowledge_save: (input) => ({
    kind: 'create',
    phrase: named('Saved knowledge', input.title),
  }),
  search_chats: (input) => ({
    kind: 'read',
    phrase: named('Searched chats', input.query),
  }),
  read_chat_context: () => ({ kind: 'read', phrase: 'Read a past chat' }),
  team_note: (input) => ({
    kind: 'create',
    phrase: named('Wrote team note', input.title),
  }),
  team_notes: () => ({ kind: 'read', phrase: 'Read team notes' }),
  milestone: (input) => ({
    kind: 'generic',
    phrase: named('Marked a step', input.text ?? input.title),
  }),
  notify_user: (input) => ({
    kind: 'send',
    phrase: named('Notified you', input.title ?? input.message),
  }),
  list_agents: (_input, answer) => ({
    kind: 'read',
    phrase: 'Looked at the agents',
    note: counted(listOf(answer, 'agents').length, 'agent'),
  }),
  save_agent: resource('change', 'Saved', 'agent'),
  save_project: resource('change', 'Saved', 'project'),
  delete_project: resource('delete', 'Deleted', 'project'),
  save_label_instructions: resource('change', 'Saved', 'label instructions'),
  delete_label_instructions: resource(
    'delete',
    'Deleted',
    'label instructions',
  ),
  save_group: resource('change', 'Saved', 'group'),
  delete_group: resource('delete', 'Deleted', 'group'),
  delete_team: resource('delete', 'Deleted', 'team'),
  import_team: resource('create', 'Imported', 'team'),
  export_team: resource('read', 'Exported', 'team'),
  delete_plugin: resource('delete', 'Deleted', 'plugin'),
  plugin_item: (input) => ({
    kind: input.action === undefined ? 'read' : 'change',
    phrase:
      input.action === undefined
        ? 'Looked at the plugins’ messages'
        : `Answered item ${typeof input.number === 'number' ? input.number : '?'} of a plugin’s message`,
  }),
  read_plugin: (input) => ({
    kind: 'read',
    phrase: named('Read plugin', input.slug),
  }),
  save_settings: () => ({ kind: 'change', phrase: 'Changed settings' }),
  Read: (input, answer) => {
    const read = recordOf(answer);
    const path = str(input.file_path) ?? str(read?.path);
    return {
      kind: 'read',
      phrase:
        path === null ? 'Read file' : `Read file: ${clip(fileName(path))}`,
      note: read === null ? null : readNote(read),
    };
  },
  LS: (input, answer) => {
    const listing = recordOf(answer);
    const entries = fieldList(listing, 'entries');
    const path = str(input.path) ?? str(listing?.path);
    return {
      kind: 'read',
      phrase: path === null ? 'Listed folder' : `Listed folder: ${clip(path)}`,
      note:
        entries === null
          ? null
          : fsNote(counted(entries.length, 'entry', 'entries'), listing),
    };
  },
  Glob: (input, answer) => {
    const found = recordOf(answer);
    const files = fieldList(found, 'files');
    return {
      kind: 'read',
      phrase: named('Found files', input.pattern),
      note:
        files === null ? null : fsNote(counted(files.length, 'file'), found),
    };
  },
  Bash: (input, answer) => {
    const ran = recordOf(answer);
    const exitCode = ran?.exitCode;
    return {
      kind: 'generic',
      phrase: named('Ran command', input.command),
      note:
        ran === null
          ? null
          : ran.timedOut === true
            ? 'stopped at its time limit'
            : exitCode === null
              ? 'stopped before it ended'
              : typeof exitCode === 'number' && exitCode !== 0
                ? `exit ${exitCode}${ran.truncated === true ? ' (output truncated)' : ''}`
                : ran.truncated === true
                  ? 'output truncated'
                  : null,
    };
  },
  Grep: (input, answer) => {
    const search = recordOf(answer);
    const matches = fieldList(search, 'matches');
    return {
      kind: 'read',
      phrase: named('Searched files', input.pattern),
      note:
        matches === null
          ? null
          : fsNote(counted(matches.length, 'match', 'matches'), search),
    };
  },
};

function argsLine(input: Record<string, unknown>): string | null {
  const shown = Object.entries(maskSecrets(input) as Record<string, unknown>)
    .filter(
      ([, value]) =>
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean',
    )
    .slice(0, ARGS_SHOWN)
    .map(([key, value]) => `${key}: ${clip(String(value))}`);
  return shown.length === 0 ? null : shown.join(' · ');
}

function pullRequestRefs(answer: unknown, depth = 0): ScriptRef[] {
  if (typeof answer === 'string') {
    const match = PULL_REQUEST_URL.exec(answer);
    return match === null
      ? []
      : [
          {
            kind: 'pr',
            key: `pr:${answer}`,
            label: `PR #${match[1]}`,
            url: answer,
          },
        ];
  }
  if (depth > MASK_DEPTH) {
    return [];
  }
  const entries = Array.isArray(answer)
    ? answer
    : Object.values(recordOf(answer) ?? {});
  return entries.flatMap((entry) => pullRequestRefs(entry, depth + 1));
}

function uniqueRefs(refs: ScriptRef[]): ScriptRef[] {
  const seen = new Set<string>();
  return refs.filter((ref) => {
    if (seen.has(ref.key)) {
      return false;
    }
    seen.add(ref.key);
    return true;
  });
}
