import { RowText } from '../components/ui/row';
import { clip } from './script-describe';
import { TranscriptDivider } from './transcript-divider';

const TOOL_NAME_CHARS = 40;

const NO_TOOL_SENTENCE = 'The agent continued with a script result';

function nameOf(tool: string): string {
  return tool.includes('.') ? tool : `geniro.${tool}`;
}

function listOf(names: readonly string[]): string {
  const last = names.at(-1) ?? '';
  return names.length < 2
    ? last
    : `${names.slice(0, -1).join(', ')} and ${last}`;
}

function sentenceOf(names: readonly string[]): string {
  return names.length === 0
    ? NO_TOOL_SENTENCE
    : `The agent continued with the result${names.length > 1 ? 's' : ''} of ${listOf(names)}`;
}

/**
 * What the divider says where a late script result opened the agent's turn:
 * `text` names every tool, each cut to {@link TOOL_NAME_CHARS}; `title` is
 * the same sentence with every name whole.
 */
export function lateResultSentence(tools: readonly string[]): {
  text: string;
  title: string;
} {
  const names = tools.map(nameOf);
  return {
    text: sentenceOf(names.map((name) => clip(name, TOOL_NAME_CHARS))),
    title: sentenceOf(names),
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
