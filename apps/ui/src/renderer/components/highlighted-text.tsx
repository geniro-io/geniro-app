/** `text` cut into runs, those matching a word of `query` flagged. */
export function highlightRuns(
  text: string,
  query: string,
): { text: string; hit: boolean }[] {
  const words = [
    ...new Set(
      query
        .trim()
        .split(/\s+/)
        .filter((word) => word.length > 0),
    ),
  ];
  if (words.length === 0) {
    return [{ text, hit: false }];
  }
  const pattern = new RegExp(
    `(${words
      .toSorted((a, b) => b.length - a.length)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|')})`,
    'giu',
  );
  return text
    .split(pattern)
    .map((run, index) => ({ text: run, hit: index % 2 === 1 }))
    .filter((run) => run.text.length > 0);
}

/** `text` with every word of `query` marked, for a search's result rows. */
export function HighlightedText({
  text,
  query,
}: {
  text: string;
  query: string;
}): React.JSX.Element {
  return (
    <>
      {highlightRuns(text, query).map((run, index) =>
        run.hit ? (
          <mark
            key={index}
            className="rounded-[3px] bg-attention-soft px-[2px] text-attention">
            {run.text}
          </mark>
        ) : (
          <span key={index}>{run.text}</span>
        ),
      )}
    </>
  );
}
