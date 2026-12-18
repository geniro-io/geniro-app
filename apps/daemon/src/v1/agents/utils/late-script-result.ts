import type { AdapterConfig } from '../adapters/adapter.types';
import type { HostRowWire, ItemWire } from '../chat.types';

/**
 * Whether a late script result joins a chat's running turn: only on a CLI that
 * takes a message mid-turn without interrupting the step under way.
 */
export function lateResultJoinsTurn(
  followUp: Pick<AdapterConfig['followUp'], 'unavailableReason' | 'interrupts'>,
): boolean {
  return followUp.unavailableReason === null && !followUp.interrupts;
}

const FINISHED = ' call your execute script was waiting on has finished: ';
const NOT_RUN = ', which your execute script was waiting on, did not run: ';

/** What the agent is told when a call its `execute` script stopped waiting on finished. */
export function lateResultText(label: string, text: string): string {
  return `The ${label}${FINISHED}${text}`;
}

/**
 * What `execute` answers when it stops waiting on a call that goes on: the
 * agent keeps working on what does not need the call, and is told how its
 * result will reach it, which its CLI decides (`joins`: a message reaches its
 * running turn).
 */
export function handBackText({
  waitingFor,
  call,
  joins,
}: {
  /** `<call> to finish`, or `the user's decision on <call>`. */
  waitingFor: string;
  call: string;
  joins: boolean;
}): string {
  const arrives = joins
    ? 'Its result reaches you as a message while you keep working, or as your next message if your turn has ended by then'
    : 'Its result arrives as your next message once your turn has ended, so end your turn only when nothing is left that does not need it';
  return `waiting for ${waitingFor}: the script stopped at that call, and nothing it had after it ran. The call goes on by itself: do not make it again. Meanwhile, go on with any work that does not need its result. ${arrives}. When it arrives, do what the script had left after ${call}.`;
}

/** What the agent is told when such a call never ran. */
export function lateRefusalText(label: string, text: string): string {
  return `${label}${NOT_RUN}${text}`;
}

/** The line a late result's row carries, for logs and the agent's own transcript; the renderer never draws it. */
export function lateResultNotice(tool: string, text: string): string {
  const kb = Math.max(1, Math.round(Buffer.byteLength(text) / 1024));
  return `${tool.includes('.') ? tool : `geniro.${tool}`} finished after the script stopped waiting — its result (${kb} KB) went to the agent.`;
}

const LATE_RESULT_NOTICE =
  /^geniro\.\S+ finished after the script stopped waiting — its result \(\d+ KB\) went to the agent\.$/;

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
 * A late script result's row as the wire carries it, marked `lateResult` so
 * the renderer draws nothing for it: a row written before the mark (its
 * notice alone), and one stored before it had a geniro row of its own — a user
 * message carrying the agent's prompt — so an old transcript never shows the
 * daemon's words as the user's.
 */
export function asLateResultRow(item: ItemWire): ItemWire {
  if (item.kind === 'system') {
    return withLateResultMark(item);
  }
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
    lateResult: true,
  };
  return { ...item, kind: 'system', role: null, payload: row };
}

function withLateResultMark(item: ItemWire): ItemWire {
  const payload = item.payload as Record<string, unknown> | null;
  if (
    payload === null ||
    typeof payload !== 'object' ||
    payload.lateResult === true ||
    payload.severity !== 'info' ||
    typeof payload.message !== 'string' ||
    !LATE_RESULT_NOTICE.test(payload.message)
  ) {
    return item;
  }
  return { ...item, payload: { ...payload, lateResult: true } };
}
