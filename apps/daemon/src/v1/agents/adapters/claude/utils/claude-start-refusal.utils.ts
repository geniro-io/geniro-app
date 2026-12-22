import { asRecord, asString } from '../../../utils/json-util';
import type { AgentEvent, StartRefusal } from '../../adapter.types';
import {
  CLAUDE_NOTIFICATION_SUBTYPE,
  CLAUDE_POLICY_UNREAD_CAUSE,
  CLAUDE_POLICY_UNREAD_MESSAGE,
  CLAUDE_POLICY_UNREAD_REFUSAL_SUFFIX,
} from '../claude.const';

export interface ClaudeStartRefusal {
  code: string;
  message: string | null;
  cliMessage: string | null;
  startRefused: StartRefusal | null;
}

/** What an error `result` line says about a Code Mode session the CLI would not resume, or null. */
export function readClaudeStartRefusal(
  root: Record<string, unknown>,
): ClaudeStartRefusal | null {
  const code = asString(root.code_mode_refusal);
  if (!code) {
    return null;
  }
  const said = Array.isArray(root.errors)
    ? (asString(root.errors[0])?.trim() ?? '')
    : '';
  if (!code.endsWith(CLAUDE_POLICY_UNREAD_REFUSAL_SUFFIX)) {
    return {
      code,
      message: said || null,
      cliMessage: null,
      startRefused: null,
    };
  }
  return {
    code,
    message: CLAUDE_POLICY_UNREAD_MESSAGE,
    cliMessage: said || null,
    startRefused: { cause: CLAUDE_POLICY_UNREAD_CAUSE },
  };
}

/**
 * Holds the CLI's "Code Mode isn't available … Starting with the ordinary
 * tools" until the session opens. A session the CLI then refuses to resume
 * starts with no tools at all, so there the refusal alone is told.
 */
export class ClaudeCodeModeNotice {
  private held: AgentEvent[] = [];

  onMessage(obj: unknown, events: AgentEvent[]): AgentEvent[] {
    const root = asRecord(obj);
    if (root === null) {
      return events;
    }
    if (root.type === 'system' && root.subtype !== 'init') {
      if (
        root.subtype === CLAUDE_NOTIFICATION_SUBTYPE &&
        asString(root.code_mode_refusal) !== null
      ) {
        this.held.push(...events);
        return [];
      }
      return events;
    }
    const held = this.held;
    this.held = [];
    return root.type === 'result' && readClaudeStartRefusal(root) !== null
      ? events
      : [...held, ...events];
  }
}
