import {
  AgentActionBlock,
  agentActionOf,
} from '../components/agent-action-block';
import type { BlockStatus } from './block-shell';
import { browserToolEntryOf, BrowserToolRow } from './browser-tool-row';
import { flagToolEntryOf, FlagToolRow } from './flag-tool-row';
import { ANSWER_QUESTION, geniroToolOf } from './geniro-tool';
import { knowledgeToolEntryOf, KnowledgeToolRow } from './knowledge-tool-row';
import { memoryToolEntryOf, MemoryToolRow } from './memory-tool-row';
import { ThreadAnswerCard } from './thread-answer-card';
import type { ToolPair } from './transcript-groups';
import { payloadString, type TranscriptNodeMeta } from './transcript-payload';

/**
 * The element a tool call draws in place of a plain tool row: an agent's
 * message or stop, a memory, knowledge or flag row, a browser step, or a
 * thread's question answered for the user.
 */
export type ToolPairElement =
  | { kind: 'action'; action: NonNullable<ReturnType<typeof agentActionOf>> }
  | {
      kind: 'memory';
      entry: NonNullable<ReturnType<typeof memoryToolEntryOf>>;
    }
  | {
      kind: 'knowledge';
      entry: NonNullable<ReturnType<typeof knowledgeToolEntryOf>>;
    }
  | { kind: 'flag'; entry: NonNullable<ReturnType<typeof flagToolEntryOf>> }
  | {
      kind: 'browser';
      entry: NonNullable<ReturnType<typeof browserToolEntryOf>>;
    }
  | { kind: 'thread-answer' };

/** The elements a tool group lifts out of its fold, so they stay visible between its ordinary steps. */
export function liftedToolElementOf(pair: ToolPair): ToolPairElement | null {
  const action = agentActionOf(pair);
  if (action !== null) {
    return { kind: 'action', action };
  }
  const memory = memoryToolEntryOf(pair);
  if (memory !== null) {
    return { kind: 'memory', entry: memory };
  }
  const knowledge = knowledgeToolEntryOf(pair);
  if (knowledge !== null) {
    return { kind: 'knowledge', entry: knowledge };
  }
  const flag = flagToolEntryOf(pair);
  return flag === null ? null : { kind: 'flag', entry: flag };
}

/** Every element a tool call can draw inside a script's card. */
export function toolPairElementOf(pair: ToolPair): ToolPairElement | null {
  const lifted = liftedToolElementOf(pair);
  if (lifted !== null) {
    return lifted;
  }
  const { payload, runId } = pair.call;
  if (
    geniroToolOf(payloadString(payload, 'name') ?? '', runId) ===
    ANSWER_QUESTION
  ) {
    return { kind: 'thread-answer' };
  }
  const browser = browserToolEntryOf(pair);
  return browser === null ? null : { kind: 'browser', entry: browser };
}

export function ToolPairElementView({
  pair,
  element,
  status,
  nodes,
}: {
  pair: ToolPair;
  element: ToolPairElement;
  status: BlockStatus;
  nodes?: ReadonlyMap<string, TranscriptNodeMeta>;
}): React.JSX.Element {
  switch (element.kind) {
    case 'action':
      return (
        <AgentActionBlock
          pair={pair}
          action={element.action}
          status={status}
          nodes={nodes}
        />
      );
    case 'memory':
      return <MemoryToolRow entry={element.entry} status={status} />;
    case 'knowledge':
      return <KnowledgeToolRow entry={element.entry} status={status} />;
    case 'flag':
      return <FlagToolRow entry={element.entry} status={status} />;
    case 'browser':
      return <BrowserToolRow entry={element.entry} status={status} />;
    case 'thread-answer':
      return <ThreadAnswerCard pair={pair} />;
  }
}
