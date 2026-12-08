import type { HostRowWire, ItemWire } from '../chat.types';

const FINISHED = ' call your execute script was waiting on has finished: ';
const NOT_RUN = ', which your execute script was waiting on, did not run: ';

/** What the agent is told when a call its `execute` script stopped waiting on finished. */
export function lateResultText(label: string, text: string): string {
  return `The ${label}${FINISHED}${text}`;
}

/** What the agent is told when such a call never ran. */
export function lateRefusalText(label: string, text: string): string {
  return `${label}${NOT_RUN}${text}`;
}

/** The transcript's line for a result that reached the agent after its script stopped waiting. */
export function lateResultNotice(tool: string, text: string): string {
  const kb = Math.max(1, Math.round(Buffer.byteLength(text) / 1024));
  return `geniro.${tool} finished after the script stopped waiting — its result (${kb} KB) went to the agent.`;
}

/**
 * The tool a late result's text names, and that it is one: the label opens
 * the text (`geniro.<tool>(<input>)`, or a namespace's `<ns>.<tool>(<input>)`)
 * and one of the two sentences above follows it.
 */
function lateResultTool(text: string): string | null {
  const finished = /^The ((?:geniro\.)?[a-z_]+(?:\.[a-z_]+)?)\(/.exec(text);
  if (finished !== null && text.includes(FINISHED)) {
    return finished[1]!.replace(/^geniro\./, '');
  }
  const refused = /^((?:geniro\.)?[a-z_]+(?:\.[a-z_]+)?)\(/.exec(text);
  if (refused !== null && text.includes(NOT_RUN)) {
    return refused[1]!.replace(/^geniro\./, '');
  }
  return null;
}

/**
 * A row a late script result was stored as before it had a geniro row of its
 * own — a user message carrying the agent's prompt — drawn as that geniro row,
 * so an old transcript never shows the daemon's words as the user's.
 */
export function asLateResultRow(item: ItemWire): ItemWire {
  if (item.kind !== 'message' || item.role !== 'user') {
    return item;
  }
  const payload = item.payload as { text?: unknown } | null;
  const text = typeof payload?.text === 'string' ? payload.text : null;
  const tool = text === null ? null : lateResultTool(text);
  if (text === null || tool === null) {
    return item;
  }
  const row: HostRowWire = {
    severity: 'info',
    message: lateResultNotice(tool, text),
    woke: true,
  };
  return { ...item, kind: 'system', role: null, payload: row };
}
