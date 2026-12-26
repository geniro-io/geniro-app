import { z } from 'zod';

import {
  PLUGIN_PLACES,
  PluginSummaryFileSchema,
  type SavePluginInput,
} from '../../../plugins/plugins.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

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
        "The absolute path of a folder holding plugin.yaml and the plugin's other files, in this chat's folder or a temporary one; instead of name, command, view and the other fields",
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
