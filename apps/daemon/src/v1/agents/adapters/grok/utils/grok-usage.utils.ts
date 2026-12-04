import { asNumber, asRecord, asString } from '../../../utils/json-util';
import {
  type AccountSpendEvent,
  type AgentPlanLimits,
  type AgentPlanWindow,
  NO_PLAN_LIMITS,
} from '../../adapter.types';
import { GROK_TICKS_PER_CENT } from '../grok.const';

/**
 * The prompt reply's `_meta.usage` (grok's PromptUsage) moved to `usage`, where
 * the shared driver reads a turn's tokens. Every other frame comes back untouched.
 */
export function hoistPromptUsage(frame: unknown): unknown {
  const root = asRecord(frame);
  const result = asRecord(root?.result);
  if (root === null || result === null || 'method' in root || result.usage) {
    return frame;
  }
  const usage = asRecord(asRecord(result._meta)?.usage);
  return usage === null ? frame : { ...root, result: { ...result, usage } };
}

function parseJson(stdout: string): Record<string, unknown> | null {
  try {
    return asRecord(JSON.parse(stdout));
  } catch {
    return null;
  }
}

/**
 * The charges in `grok usage <session-id>`'s reply, one per recorded turn.
 * A turn whose cost is partial, incomplete or missing is left out rather than
 * counted as free. Null when the reply is not that envelope.
 */
export function readGrokSessionSpend(
  stdout: string,
  conversationId: string,
): AccountSpendEvent[] | null {
  const root = parseJson(stdout);
  const turns = root?.turns;
  if (root === null || !Array.isArray(turns)) {
    return null;
  }
  const sessionModel = asString(asRecord(root.session)?.primaryModelId);
  const events: AccountSpendEvent[] = [];
  for (const entry of turns) {
    const turn = asRecord(entry);
    const ticks = asNumber(turn?.costUsdTicks);
    const atMs = Date.parse(asString(turn?.endedAt) ?? '');
    const number = asNumber(turn?.turnNumber);
    const key =
      asString(turn?.turnId) ?? (number === null ? null : `turn-${number}`);
    if (
      turn === null ||
      ticks === null ||
      key === null ||
      Number.isNaN(atMs) ||
      turn.costIsPartial === true ||
      turn.usageIsIncomplete === true
    ) {
      continue;
    }
    events.push({
      conversationId,
      key,
      atMs,
      model: asString(turn.primaryModelId) ?? sessionModel,
      cents: ticks / GROK_TICKS_PER_CENT,
    });
  }
  return events;
}

/** The plan windows a `grok usage --json` reply can carry, by `period`. */
const PERIOD_LABELS: Readonly<Record<string, string>> = {
  weekly: 'Weekly limit',
  monthly: 'Monthly limit',
};

function windowOf(value: unknown): AgentPlanWindow | null {
  const row = asRecord(value);
  const percent = asNumber(row?.usedPercent);
  if (row === null || percent === null) {
    return null;
  }
  const period = asString(row.period) ?? 'plan';
  const resetsAtMs = asNumber(row.resetsAtMs);
  return {
    key: period,
    label: PERIOD_LABELS[period] ?? 'Usage limit',
    percent,
    resetsAt: resetsAtMs === null ? null : new Date(resetsAtMs).toISOString(),
  };
}

/**
 * `grok usage --json`'s reply, tagged by `status`. A status that carries no
 * plan of the user's own — limits managed by the team (seen live), an API key,
 * a model endpoint, a self-metered deployment, no billing data — is
 * {@link NO_PLAN_LIMITS}. Otherwise the windows are read from the reply or its
 * `planUsage` / `limits`; null when it names none, or is not JSON.
 */
export function readGrokPlanLimits(
  stdout: string,
): AgentPlanLimits | typeof NO_PLAN_LIMITS | null {
  const root = parseJson(stdout);
  if (root === null) {
    return null;
  }
  const status = asString(root.status);
  if (
    status === 'managedByTeam' ||
    status === 'apiKey' ||
    status === 'modelEndpoint' ||
    status === 'selfMetered' ||
    status === 'noBillingData'
  ) {
    return NO_PLAN_LIMITS;
  }
  const limits: unknown[] = Array.isArray(root.limits) ? root.limits : [];
  const candidates: unknown[] = [root, root.planUsage, ...limits];
  const windows = candidates
    .map(windowOf)
    .filter((window): window is AgentPlanWindow => window !== null);
  return windows.length === 0
    ? null
    : { plan: asString(root.plan), windows, estimated: false };
}
