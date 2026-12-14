import type { ThreadAnswer } from '../../agents/chat.types';
import { redactSecrets } from '../../diagnostics/utils/redact';

/** Far past any answer an agent writes; a card folds it, so it is cut only as a last resort. */
export const THREAD_REPORT_MAX_CHARS = 20_000;

/** What a line of a card shows of a longer text: the newest news under an answer, a frozen Done row. */
export const THREAD_LINE_MAX_CHARS = 2000;

/** What a finished thread's card, its Done row and its notices say it reported. */
export interface ThreadReport {
  /** The one text: the answer its agent marked, else the outcome it recorded, else its newest news. */
  report: string | null;
  /** The agent's own message behind a recorded outcome that stands in `report`; null when `report` is it. */
  agentReport: string | null;
  /** `report` is a message the agent marked as the answer. */
  answered: boolean;
  /** News the agent wrote after the answer it marked. */
  later: string | null;
}

/** A thread's text as a card may hold it: secrets masked, capped, null for none. */
export function cardText(
  text: string | null | undefined,
  max: number = THREAD_REPORT_MAX_CHARS,
): string | null {
  const clean = redactSecrets(text?.trim() ?? '');
  if (clean === '') {
    return null;
  }
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * What a finished thread reported. `outcomeSummary` is null once something
 * came after the recorded outcome.
 */
export function threadReportOf(
  outcomeSummary: string | null | undefined,
  answer: ThreadAnswer | null,
): ThreadReport {
  const said = cardText(answer?.text);
  if (answer?.marked === true && said !== null) {
    return {
      report: said,
      agentReport: null,
      answered: true,
      later: cardText(answer.later, THREAD_LINE_MAX_CHARS),
    };
  }
  const recorded = cardText(outcomeSummary);
  return {
    report: recorded ?? said,
    agentReport: recorded !== null && said !== recorded ? said : null,
    answered: false,
    later: null,
  };
}

/**
 * The line of a settled thread: the answer its agent marked, or the news that
 * came after it. Null when nothing is marked.
 */
export function markedLineOf(answer: ThreadAnswer | null): string | null {
  return answer?.marked === true
    ? cardText(answer.later ?? answer.text, THREAD_LINE_MAX_CHARS)
    : null;
}

export const NO_THREAD_REPORT: ThreadReport = {
  report: null,
  agentReport: null,
  answered: false,
  later: null,
};
