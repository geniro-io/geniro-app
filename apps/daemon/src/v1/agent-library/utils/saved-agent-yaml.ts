import { BadRequestException } from '@packages/common';
import { parseDocument } from 'yaml';
import type { z } from 'zod';

import { serializeYaml } from '../../../utils/yaml-merge';
import { ApprovalModeSchema } from '../../teams/teams.types';
import {
  type AgentDefinition,
  BasedAgentDefinitionSchema,
  isBasedAgent,
  OwnAgentDefinitionSchema,
} from '../agent-library.types';

const OwnAgentYamlSchema = OwnAgentDefinitionSchema.extend({
  approval: ApprovalModeSchema.default('auto'),
});

function invalid(message: string): never {
  throw new BadRequestException('AGENT_YAML_INVALID', message);
}

function issuesOf(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
}

export function readAgentDocument(value: unknown): AgentDefinition {
  const based =
    value !== null && typeof value === 'object' && 'basedOn' in value;
  const parsed = based
    ? BasedAgentDefinitionSchema.safeParse({ changes: {}, ...value })
    : OwnAgentYamlSchema.safeParse(value);
  return parsed.success ? parsed.data : invalid(issuesOf(parsed.error));
}

export function parseAgentYaml(source: string): AgentDefinition {
  const doc = parseDocument(source);
  if (doc.errors.length > 0) {
    return invalid(`YAML parse error: ${doc.errors[0]!.message}`);
  }
  return readAgentDocument(doc.toJS());
}

export function serializeAgentYaml(
  definition: AgentDefinition,
  existing?: string | null,
): string {
  return serializeYaml(
    isBasedAgent(definition)
      ? { ...definition, changes: compactChanges(definition.changes) }
      : definition,
    existing,
    existing ? readOrNull(() => parseAgentYaml(existing)) : null,
  );
}

/** What a file says, or null for one that cannot be read, of which nothing is kept. */
export function readOrNull<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** Differences with the empty ones dropped, so a cleared one leaves no key behind. */
export function compactChanges<T extends object>(changes: T): T {
  const kept = Object.entries(changes).filter(([, value]) => {
    if (value === undefined) {
      return false;
    }
    if (typeof value === 'string') {
      return value.trim() !== '';
    }
    return !(
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value as object).length === 0
    );
  });
  const out = Object.fromEntries(kept) as T & {
    forAgent?: unknown;
    settings?: { agent?: unknown };
  };
  if (out.settings === undefined || out.settings.agent !== undefined) {
    delete out.forAgent;
  }
  return out;
}
