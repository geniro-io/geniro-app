/**
 * A document's source as an agent reads it. Rendered Markdown leaves parts of
 * it out (`hidesSource`), so text under review is never shown that way.
 */
export function KnowledgeRawText({
  text,
}: {
  text: string;
}): React.JSX.Element {
  return (
    <pre
      data-slot="knowledge-raw"
      className="m-0 min-w-0 overflow-x-auto rounded-card bg-card px-[14px] py-[12px] font-mono text-[12px] leading-[1.6] break-words whitespace-pre-wrap [font-variant-ligatures:none]">
      {text}
    </pre>
  );
}
