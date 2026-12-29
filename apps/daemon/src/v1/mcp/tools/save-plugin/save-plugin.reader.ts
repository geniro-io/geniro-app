import { z } from 'zod';

import {
  PLUGIN_PLACES,
  PluginSummaryFileSchema,
  type SavePluginInput,
} from '../../../plugins/plugins.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';
import { SELF_RUNNING_PLUGIN } from './save-plugin.instructions';

/** How a folder's plugin.yaml runs by itself, reads MCP servers, keeps data and writes to the manager. */
const RUNS_BY_ITSELF = [
  'plugin.yaml may also hold, beside one button that does the work (no confirm, no env):',
  '- `schedule: {press: check, days: [mon, tue, wed, thu, fri], times: ["08:30"]}`: Geniro presses that button itself, local time, 1 to 6 times at least an hour apart, while Geniro is open. The user changes days and times on the block, so ask for them only when they matter.',
  '- on that button `agent: {id: work, prompt: prompt.md, result: result.schema.json, tools: {"claude.ai Slack": [search_messages], "geniro:linear": [list_issues]}, account: <Claude configuration name>, project: <project name>, model: haiku, records: ["rule:"]}`, or a list of up to 5: before the command Geniro runs a small model that may call only these tools and answers in the JSON schema (type object). One step may name several servers: one that is signed out or silent is left out and the rest are read, and a line under the message says so; a tool that is gone or no longer only reads stops the whole step. Name servers and tools exactly as read_mcp_servers and your own tool list give them, "geniro:" before one of Geniro’s registry; only tools that read, a writing one is refused. Never start a CLI in the command yourself.',
  '- with ONE step write no command and no script on that button: the step’s answer is the run’s JSON, so let the schema ask for what the message shows, {items: [{id, title, …}]}. Only several steps, or data the model cannot shape, need a command. $GENIRO_PLUGIN_RESULT_FILE is then the PATH of a JSON file, {"work": {"data": …}} or {"work": {"error", "detail"}}: const {work} = JSON.parse(readFileSync(process.env.GENIRO_PLUGIN_RESULT_FILE, "utf8")). It prints the run’s JSON. Never catch an error into an empty list, which tells the user there is nothing to do: let the script fail, and the block says so. Try it first with a file of your own: GENIRO_PLUGIN_RESULT_FILE=/tmp/result.json node collect.mjs.',
  '- each step may take 10 minutes, and with the command’s timeout_minutes (10 unless set) a button ends within 60.',
  '- `message: {from: check, title: Day summary, intro: /intro, items: /items, buttons: [{press: not_needed, label: Not needed}]}`: (with a schedule, `from` is the button `press` names) Geniro writes that run’s items into the manager’s chat, plain text, at most 10: {id, title, mark, note, project, link (https), at, task}. `task` gives the item a Start button that opens a thread with those words. An item the user answered does not come back until its `mark` changes; an empty list writes nothing. A button of the message takes its item with env {PLUGIN_ID: "/items/*/id"}.',
  '- data kept between runs: $GENIRO_PLUGIN_DATA_FILE is the PATH of a JSON file every command may read, {"records": [{key, value, updatedAt, shared}]}; a button’s command appends lines {"key", "value", "days"?, "shared"?} or {"key", "remove": true} to the file $GENIRO_PLUGIN_SAVE_FILE, saved only when it ends with 0. Never a secret.',
  'A whole one that works; change the names, the words and the tools:',
  ...Object.entries(SELF_RUNNING_PLUGIN).map(
    ([name, text]) => `--- ${name}\n${text.trimEnd()}`,
  ),
].join('\n');

const ButtonArgSchema = z
  .object({
    id: z
      .string()
      .describe(
        'The name a view Button sends as action.event.name to press it',
      ),
    command: z
      .string()
      .describe(
        "One shell line, run with /bin/sh -c in the chat's folder; data reaches it only through env",
      ),
    confirm: z
      .boolean()
      .optional()
      .describe(
        'true asks the user first; set it on every button that deploys, deletes, writes or costs money',
      ),
    timeout_minutes: z
      .number()
      .int()
      .optional()
      .describe('Default 10, at most 60'),
    env: z
      .record(z.string(), z.string())
      .optional()
      .describe(
        'PLUGIN_* variable name → JSON pointer into the data (e.g. {"PLUGIN_ID": "/latest/id"}); a page’s button may also use "/deploys/*/id", the pressed row, or "input:<field id>", typed text, which needs confirm: true',
      ),
  })
  .strict();

export const SavePluginArgsSchema = z
  .object({
    slug: z
      .string()
      .optional()
      .describe(
        "An existing plugin's slug to change it; leave it out for a new plugin",
      ),
    dir: z
      .string()
      .optional()
      .describe(
        `The absolute path of a folder holding plugin.yaml and the plugin's other files, in this chat's folder or a temporary one; instead of name, command, view and the other fields. ${RUNS_BY_ITSELF}`,
      ),
    base: z
      .string()
      .optional()
      .describe('With dir and slug: the base read_plugin answered'),
    name: z
      .string()
      .optional()
      .describe('What the block is called, one line; required without dir'),
    command: z
      .string()
      .optional()
      .describe(
        "One shell line run with /bin/sh -c in the chat's folder that prints JSON to stdout; required without dir",
      ),
    view: z
      .array(z.record(z.string(), z.unknown()))
      .optional()
      .describe(
        'A2UI v1.0 basic-catalog components, one with id "root"; bind to the output with {"@path": "/data/…"}; required without dir',
      ),
    summary: PluginSummaryFileSchema.optional().describe(
      'JSON pointers to one short reading: value (a figure, 12 characters), state (ok, warning, failed or none), bars (up to 30 numbers or [good, bad] pairs), text (one line); label is plain text',
    ),
    places: z
      .array(z.enum(PLUGIN_PLACES))
      .optional()
      .describe(
        'Where the summary stands: strip, above the message box; project, the manager’s chat; both when left out',
      ),
    buttons: z.array(ButtonArgSchema).optional(),
    folders: z
      .array(z.string())
      .optional()
      .describe(
        "Absolute folders the block shows in (and inside them); leave it out for this chat's folder (the repository when it is a worktree), [] for everywhere",
      ),
    refresh_minutes: z
      .number()
      .int()
      .optional()
      .describe('How often it refreshes while shown; default 5'),
    timeout_seconds: z
      .number()
      .int()
      .optional()
      .describe('How long the command may run; default 30, at most 120'),
    sample: z
      .unknown()
      .optional()
      .describe(
        'The JSON value the command prints, itself: {"deploys": […]} when it prints {"deploys": […]}. Never JSON text, nor the whole answer of sh.run or fs.read around it. The card previews the block from it; a new plugin with a page must bring one',
      ),
  })
  .strict();

/** The answers of a script's own readers, by every key each one carries. */
const READER_ANSWERS = [
  {
    keys: ['exitCode', 'stdout', 'stderr', 'truncated', 'timedOut'],
    error: 'the answer of sh.run; pass JSON.parse(answer.stdout)',
  },
  {
    keys: [
      'path',
      'content',
      'startLine',
      'endLine',
      'totalLines',
      'truncated',
    ],
    error: 'the answer of fs.read; pass JSON.parse(answer.content)',
  },
];

function isJsonDocument(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null;
  } catch {
    return false;
  }
}

/** Why `sample` cannot be what a command printed, or null. */
function sampleError(sample: unknown): string | null {
  if (typeof sample === 'string') {
    return isJsonDocument(sample)
      ? 'JSON text; pass the value itself, JSON.parse(text)'
      : null;
  }
  if (typeof sample !== 'object' || sample === null) {
    return null;
  }
  const answer = READER_ANSWERS.find(({ keys }) =>
    keys.every((key) => key in sample),
  );
  return answer?.error ?? null;
}

/** `save_plugin` arguments, or why they cannot be read. */
export function readSavePluginArgs(
  args: Record<string, unknown>,
): ToolArgs<SavePluginInput> {
  const read = readToolArgs(SavePluginArgsSchema, args);
  const error = read.ok ? sampleError(read.query.sample) : null;
  return error === null
    ? read
    : {
        ok: false,
        error: `/sample: this is ${error}, so the card would preview the plugin on it instead of on what the command prints`,
      };
}
