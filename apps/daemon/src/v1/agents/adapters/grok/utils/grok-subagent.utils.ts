import { asRecord, asString } from '../../../utils/json-util';
import { GROK_SPAWN_SUBAGENT_TOOL } from '../grok.const';

/** The `rawInput` entry the shared driver's delegate protocol matches a launch on. */
export const GROK_LAUNCH_MARKER = {
  key: '_toolName',
  value: GROK_SPAWN_SUBAGENT_TOOL,
} as const;

function namesSpawnTool(value: unknown): boolean {
  if (value === GROK_SPAWN_SUBAGENT_TOOL) {
    return true;
  }
  const record = asRecord(value);
  return record !== null && Object.values(record).some(namesSpawnTool);
}

/** `spawn_subagent`'s documented parameters (`16-subagents.md`, Spawning Subagents). */
const SPAWN_PARAMS: ReadonlySet<string> = new Set([
  'prompt',
  'description',
  'run_in_background',
  'isolation',
  'resume_from',
  'cwd',
  'subagent_type',
  'model',
]);

/**
 * Whether a tool call starts a sub-agent: its `_meta` names `spawn_subagent`,
 * or its input has the tool's documented shape — a `prompt` and a
 * `description`, and no key the tool does not take.
 */
function isSpawnCall(update: Record<string, unknown>): boolean {
  if (
    namesSpawnTool(update._meta) ||
    update.toolName === GROK_SPAWN_SUBAGENT_TOOL
  ) {
    return true;
  }
  const input = asRecord(update.rawInput);
  return (
    input !== null &&
    asString(input.prompt) !== null &&
    asString(input.description) !== null &&
    Object.keys(input).every((key) => SPAWN_PARAMS.has(key))
  );
}

/**
 * A `session/update` `tool_call` that starts a sub-agent, with the launch
 * marker added to its input so the shared driver opens a sub-agent block for
 * it. Every other frame comes back untouched.
 */
export function tagSubagentLaunch(frame: unknown): unknown {
  const root = asRecord(frame);
  const params = asRecord(root?.params);
  const update = asRecord(params?.update);
  if (
    root === null ||
    params === null ||
    update === null ||
    update.sessionUpdate !== 'tool_call' ||
    !isSpawnCall(update)
  ) {
    return frame;
  }
  return {
    ...root,
    params: {
      ...params,
      update: {
        ...update,
        rawInput: {
          ...asRecord(update.rawInput),
          [GROK_LAUNCH_MARKER.key]: GROK_LAUNCH_MARKER.value,
        },
      },
    },
  };
}

/** The brief and label a `spawn_subagent` call's own input carries. */
export function readGrokLaunchInput(
  rawInput: unknown,
): { label: string | null; prompt: string | null } | null {
  const input = asRecord(rawInput);
  if (input === null) {
    return null;
  }
  const label = asString(input.description);
  const prompt = asString(input.prompt);
  return label === null && prompt === null ? null : { label, prompt };
}
