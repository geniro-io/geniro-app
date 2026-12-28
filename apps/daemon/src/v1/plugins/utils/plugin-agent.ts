import { Validator } from '@cfworker/json-schema';

import type { AgentStepToolMark } from '../../agents/adapters/adapter.types';
import { asRecord } from '../../agents/utils/json-util';
import {
  type Plugin,
  PLUGIN_REGISTRY_SERVER_PREFIX,
  PLUGIN_STEP_PROMPT_MAX,
  type PluginAgent,
  type PluginStepFile,
  pluginToolKey,
} from '../plugins.types';
import { pluginSteps } from './plugin-file';
import type { PluginFiles } from './plugin-folder';

/** One server of a step as its tools were looked up: every tool, those the step leaves out too. */
export interface ToolsOfServer {
  server: string;
  /** The address an account connector is allowed by, or null. */
  address: string | null;
  state: 'connected' | 'needs_sign_in' | 'unavailable' | 'missing';
  tools: { name: string; mark: AgentStepToolMark }[];
}

/**
 * The tools of a plugin's steps as they were when the user looked at them, and
 * the unmarked ones the user said only read. Kept beside the approved copy.
 */
export interface PluginToolsSnapshot {
  /** What was looked up (`stepsKey`): another account, project, server or tool needs another look. */
  key: string;
  readAt: string;
  problem: string | null;
  /** By the button and the step. */
  steps: Record<string, ToolsOfServer[]>;
  checked: string[];
}

export const stepKey = (buttonId: string, stepId: string): string =>
  `${buttonId}/${stepId}`;

/** What a look at the tools depends on; null for a plugin without an agent step. */
export function stepsKey(plugin: Pick<Plugin, 'buttons'>): string | null {
  const steps = pluginSteps(plugin);
  return steps.length === 0
    ? null
    : JSON.stringify(
        steps.map(({ buttonId, step }) => [
          stepKey(buttonId, step.id),
          step.account ?? null,
          step.project ?? null,
          Object.entries(step.tools)
            .map(([server, tools]) => [server, [...tools].sort()] as const)
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        ]),
      );
}

/** The snapshot while it is still of these steps, else null. */
export function snapshotOf(
  plugin: Pick<Plugin, 'buttons'>,
  snapshot: PluginToolsSnapshot | null,
): PluginToolsSnapshot | null {
  return snapshot !== null && snapshot.key === stepsKey(plugin)
    ? snapshot
    : null;
}

/** The steps as a card and a review word them; null for a plugin without one. */
export function describeAgent(
  plugin: Pick<Plugin, 'buttons'>,
  taken: PluginToolsSnapshot | null,
): PluginAgent | null {
  const steps = pluginSteps(plugin);
  if (steps.length === 0) {
    return null;
  }
  const snapshot = snapshotOf(plugin, taken);
  return {
    readAt: snapshot?.readAt ?? null,
    problem: snapshot?.problem ?? null,
    steps: steps.map(({ buttonId, step }) => {
      const known = snapshot?.steps[stepKey(buttonId, step.id)] ?? [];
      return {
        buttonId,
        id: step.id,
        account: step.account ?? null,
        project: step.project ?? null,
        model: step.model ?? null,
        servers: Object.entries(step.tools).map(([server, names]) => {
          const found = known.find((entry) => entry.server === server);
          return {
            server,
            state: found?.state ?? null,
            tools: names.map((name) => {
              const key = pluginToolKey(
                { buttonId, id: step.id },
                server,
                name,
              );
              return {
                name,
                key,
                mark:
                  found?.tools.find((tool) => tool.name === name)?.mark ??
                  'missing',
                checked: snapshot?.checked.includes(key) ?? false,
              };
            }),
          };
        }),
      };
    }),
  };
}

/**
 * Why these steps cannot be approved as they were looked at: a tool the server
 * marks as changing data, or an unmarked one nobody vouched for. A server that
 * was not reached holds nothing up: a step leaves it out until it answers.
 */
export function toolsProblem(
  plugin: Pick<Plugin, 'buttons'>,
  snapshot: PluginToolsSnapshot | null,
  { onlyChanges = false }: { onlyChanges?: boolean } = {},
): string | null {
  for (const step of describeAgent(plugin, snapshot)?.steps ?? []) {
    for (const { server, state, tools } of step.servers) {
      for (const tool of state === 'connected' ? tools : []) {
        if (tool.mark === 'changes') {
          return `${server} marks ${tool.name} as changing data, so an agent step may not call it`;
        }
        if (!onlyChanges && tool.mark === 'unmarked' && !tool.checked) {
          return `${server} does not say that ${tool.name} only reads`;
        }
      }
    }
  }
  return null;
}

function readObjectSchema(text: string): Record<string, unknown> | null {
  try {
    const schema = asRecord(JSON.parse(text));
    if (schema?.type !== 'object') {
      return null;
    }
    new Validator(schema, '2020-12').validate({});
    return schema;
  } catch {
    return null;
  }
}

/** A step's own files, read and checked. */
export function readStepFiles(
  files: PluginFiles,
  step: Pick<PluginStepFile, 'prompt' | 'result'>,
):
  | { ok: true; prompt: string; schema: Record<string, unknown> }
  | { ok: false; field: 'prompt' | 'result'; error: string } {
  const prompt = files.get(step.prompt)?.bytes.toString('utf8');
  if (prompt === undefined || prompt.trim() === '') {
    return {
      ok: false,
      field: 'prompt',
      error: `${step.prompt} is not in the folder, or is empty`,
    };
  }
  if (prompt.length > PLUGIN_STEP_PROMPT_MAX) {
    return {
      ok: false,
      field: 'prompt',
      error: `${step.prompt} is longer than ${PLUGIN_STEP_PROMPT_MAX / 1024} KB`,
    };
  }
  const schema = readObjectSchema(
    files.get(step.result)?.bytes.toString('utf8') ?? '',
  );
  return schema !== null
    ? { ok: true, prompt, schema }
    : {
        ok: false,
        field: 'result',
        error: `${step.result} must be a JSON schema of an object`,
      };
}

/** Whether every step's files read, as a pointer and a reason, or null. */
export function stepFilesError(
  files: PluginFiles,
  plugin: Pick<Plugin, 'buttons'>,
): string | null {
  for (const [buttonIndex, button] of plugin.buttons.entries()) {
    for (const [index, step] of (button.agent ?? []).entries()) {
      const read = readStepFiles(files, step);
      if (!read.ok) {
        return `/buttons/${buttonIndex}/agent/${index}/${read.field}: ${read.error}`;
      }
    }
  }
  return null;
}

/** An agent's answer against its step's schema: the first thing wrong, or null. */
export function answerError(
  schema: Record<string, unknown>,
  data: unknown,
): string | null {
  const { valid, errors } = new Validator(schema, '2020-12').validate(data);
  return valid
    ? null
    : (errors.at(-1)?.error ?? 'it does not match the schema');
}

/** A server's name as a person reads it, without the prefix that says whose it is. */
export function serverLabel(server: string): string {
  return server
    .replace(PLUGIN_REGISTRY_SERVER_PREFIX, '')
    .replace(/^claude\.ai /, '');
}
