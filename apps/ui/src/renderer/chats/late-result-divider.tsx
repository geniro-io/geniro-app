import { RowText } from '../components/ui/row';
import { scriptCallName } from './script-payload';
import { TranscriptDivider } from './transcript-divider';

const NO_TOOL_SENTENCE = 'The agent went on with a script result';

function listOf(names: readonly string[]): string {
  const last = names.at(-1) ?? '';
  return names.length < 2
    ? last
    : `${names.slice(0, -1).join(', ')} and ${last}`;
}

function sentenceOf(names: readonly string[], named: boolean): string {
  if (names.length === 0) {
    return NO_TOOL_SENTENCE;
  }
  const result = names.length > 1 ? 'results' : 'result';
  return named
    ? `The agent went on with the ${result} of ${listOf(names)}`
    : `The agent went on with the ${result}`;
}

/**
 * What the divider says where a late script result opened the agent's turn:
 * `text` says the agent went on, `title` adds every tool's name.
 */
export function lateResultSentence(tools: readonly string[]): {
  text: string;
  title: string;
} {
  const names = tools.map(scriptCallName);
  return {
    text: sentenceOf(names, false),
    title: sentenceOf(names, true),
  };
}

/**
 * The line between a turn's end and the turn a late script result opened: a
 * transcript divider whose one line gives way with an ellipsis, its full
 * sentence in the tooltip.
 */
export function LateResultDivider({
  tools,
}: {
  tools: readonly string[];
}): React.JSX.Element {
  const { text, title } = lateResultSentence(tools);
  return (
    <TranscriptDivider data-slot="late-result-divider">
      <RowText title={title}>{text}</RowText>
    </TranscriptDivider>
  );
}
