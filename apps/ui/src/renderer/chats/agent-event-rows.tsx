import { useContext } from 'react';

import {
  AgentEventStack,
  type EventOutcome,
  MemberEventCard,
  type MemberEventKind,
  MemberEventLine,
  MonitorEventCard,
} from './agent-event-card';
import { type AgentCallEvent, memberIdOfEvent } from './agent-event-payload';
import {
  type CallAnswerPairs,
  CallAnswerPairsContext,
  callEventKey,
  type PairedCallAnswer,
} from './call-answers';
import { callErrorOf } from './call-error';
import { drawnMonitorEntries, type MonitorNotice } from './monitor-payload';
import type { TranscriptNodeMeta } from './transcript-payload';

type Nodes = ReadonlyMap<string, TranscriptNodeMeta> | undefined;

/** Why an answer never reached the callee that asked, in words. */
export function unansweredWords(
  outcome: Exclude<PairedCallAnswer['outcome'], 'answered'> | string | null,
): string {
  switch (outcome) {
    case 'timeout':
      return 'Timed out — the caller never answered.';
    case 'undelivered':
      return 'Undelivered — the callee ended before the answer arrived.';
    default:
      return 'Orphaned — the caller ended before answering.';
  }
}

/** What a callee did once no turn of its caller was left to answer, in words. */
export function noAnswerWords(
  noAnswer: NonNullable<AgentCallEvent['noAnswer']>,
): string {
  return noAnswer === 'continues'
    ? 'No turn of its caller was left to answer, so it went on without an answer.'
    : 'No turn of its caller was left to answer, so it was stopped.';
}

/**
 * What a question's card reads once its caller passed it on to the user or its
 * answer settled it: the kind it is drawn as and its outcome line. A
 * `call_question` card and the told or woken 'asked' event of its caller both
 * read it, so the words exist once.
 */
export function questionOutcomeOf(
  caller: string,
  passedOn: boolean,
  paired: PairedCallAnswer | undefined,
): { kind: 'asked' | 'answered' | 'no-answer'; outcome: EventOutcome } {
  if (paired === undefined) {
    return {
      kind: 'asked',
      outcome: {
        text: passedOn
          ? `${caller} passed this on to you as its own question.`
          : `${caller} answers this — or passes it on to you as its own question.`,
      },
    };
  }
  if (paired.outcome === 'answered') {
    return {
      kind: 'answered',
      outcome: { text: `${caller} answered: ${paired.answer ?? ''}` },
    };
  }
  return {
    kind: 'no-answer',
    outcome: {
      text:
        paired.noAnswer === null
          ? unansweredWords(paired.outcome)
          : noAnswerWords(paired.noAnswer),
      tone: 'destructive',
    },
  };
}

function eventKindOf(event: AgentCallEvent): MemberEventKind {
  if (event.kind === 'asked') {
    return 'asked';
  }
  if (event.kind === 'no-answer') {
    return 'no-answer';
  }
  return event.status === 'failed' || event.status === 'cancelled'
    ? event.status
    : 'finished';
}

function eventOutcomeOf(event: AgentCallEvent): EventOutcome | null {
  if (event.kind === 'no-answer') {
    return {
      text: noAnswerWords(event.noAnswer ?? 'stopped'),
      tone: 'destructive',
    };
  }
  if (
    event.kind === 'finished' &&
    (event.status === 'failed' || event.status === 'cancelled') &&
    event.error !== null
  ) {
    const why = callErrorOf(event.error);
    return { text: why.text, tone: 'destructive', detail: why.detail };
  }
  return null;
}

function tailOf(event: AgentCallEvent, agent: string | null): string | null {
  if (agent === null || event.delivery === null) {
    return null;
  }
  if (event.delivery === 'woke') {
    return `woke ${agent}`;
  }
  return event.kind === 'asked'
    ? `passed to ${agent} mid-turn`
    : `told ${agent} mid-turn`;
}

const ENDED_WORDS: Partial<Record<MemberEventKind, string>> = {
  failed: 'failed',
  cancelled: 'was cancelled',
};

/**
 * The one line of a wake whose ending an earlier card already shows in full, or
 * null for an event drawn as a card.
 */
function repeatLineOf(
  event: AgentCallEvent,
  rowId: string,
  agent: string | null,
  callee: string,
  pairs: CallAnswerPairs,
): string | null {
  if (!pairs.repeatedEndings.has(callEventKey(rowId, event.callId))) {
    return null;
  }
  const ended = ENDED_WORDS[eventKindOf(event)] ?? 'finished';
  return `woke ${agent ?? 'the caller'} after ${callee} ${ended}`;
}

/**
 * What an event's card draws. An 'asked' event is drawn as its caller's question
 * card is, from the pairing of its own row; the other kinds as they always were.
 */
function eventCardOf(
  event: AgentCallEvent,
  rowId: string,
  caller: string,
  pairs: CallAnswerPairs,
): {
  kind: MemberEventKind;
  text: string | null;
  options: string[];
  outcome: EventOutcome | null;
} {
  if (event.kind !== 'asked') {
    return {
      kind: eventKindOf(event),
      text: event.result,
      options: [],
      outcome: eventOutcomeOf(event),
    };
  }
  const key = callEventKey(rowId, event.callId);
  const passedOn = pairs.passedOn.has(key);
  const drawn = questionOutcomeOf(caller, passedOn, pairs.byQuestion.get(key));
  return {
    kind: drawn.kind,
    text: passedOn ? null : event.question,
    options: passedOn ? [] : event.options,
    outcome: drawn.outcome,
  };
}

/**
 * A row telling an agent what became of its calls, one card per call — one line
 * for a call whose ending an earlier card already shows, nothing for one whose
 * own row says it.
 */
export function AgentCallEventRow({
  events,
  nodes,
  agent,
  rowId,
  memoryKey,
}: {
  events: readonly AgentCallEvent[];
  nodes: Nodes;
  /** The agent whose transcript holds the row. */
  agent: string | null;
  /** The id of the `system` row that carries the events. */
  rowId: string;
  memoryKey: string;
}): React.JSX.Element | null {
  const pairs = useContext(CallAnswerPairsContext);
  const onItsCall = (event: AgentCallEvent): boolean =>
    pairs.shownOnCall.has(callEventKey(rowId, event.callId));
  if (events.every(onItsCall)) {
    return null;
  }
  return (
    <AgentEventStack>
      {events.map((event, index) => {
        if (onItsCall(event)) {
          return null;
        }
        const memberId = memberIdOfEvent(event, nodes);
        const meta = memberId === null ? undefined : nodes?.get(memberId);
        const name = meta?.name ?? event.callee;
        const repeat = repeatLineOf(event, rowId, agent, name, pairs);
        if (repeat !== null) {
          return (
            <MemberEventLine
              key={`${event.callId}:${index}`}
              kind={eventKindOf(event)}
              memberId={memberId}
              callId={event.callId}
              text={repeat}
            />
          );
        }
        const drawn = eventCardOf(event, rowId, agent ?? 'The caller', pairs);
        return (
          <MemberEventCard
            key={`${event.callId}:${index}`}
            kind={drawn.kind}
            name={name}
            memberId={memberId}
            meta={meta}
            callId={event.callId}
            tail={tailOf(event, agent)}
            text={drawn.text}
            options={drawn.options}
            outcome={drawn.outcome}
            memoryKey={`${memoryKey}:${index}`}
          />
        );
      })}
    </AgentEventStack>
  );
}

/**
 * What a monitor notice row draws: nothing for a monitor that only started
 * (the tool call row already shows its command), a card per batch or end.
 */
export function MonitorEventRow({
  notice,
  agent,
  memoryKey,
  seq,
}: {
  notice: MonitorNotice;
  agent: string | null;
  memoryKey: string;
  /** The notice row's own seq. */
  seq: number;
}): React.JSX.Element | null {
  const shown = drawnMonitorEntries(notice);
  if (shown.length === 0) {
    return null;
  }
  return (
    <AgentEventStack>
      {shown.map((entry, index) => (
        <MonitorEventCard
          key={`${entry.id}:${index}`}
          entry={entry}
          woke={notice.woke}
          agent={agent}
          memoryKey={`${memoryKey}:${index}`}
          seq={seq}
        />
      ))}
    </AgentEventStack>
  );
}
