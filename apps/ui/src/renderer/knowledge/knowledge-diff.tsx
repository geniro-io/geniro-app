import { UnifiedDiff } from '../chats/diff-view';

/** Drops the file header the daemon's diff opens with: a document has one file, so it names nothing. */
export function withoutFileHeader(diff: string): string {
  const lines = diff.split('\n');
  const firstHunk = lines.findIndex((line) => line.startsWith('@@'));
  return firstHunk <= 0 ? diff : lines.slice(firstHunk).join('\n');
}

/** One space after each line's marker, as the design draws it: `- - item`, `+ - item`, `  - item`. */
export function withSpacedMarkers(diff: string): string {
  return diff
    .split('\n')
    .map((line) =>
      line.startsWith('@@') || line === ''
        ? line
        : `${line[0]} ${line.slice(1)}`,
    )
    .join('\n');
}

/** A unified diff on the page's tonal block, the shared drawing over its colours. */
export function KnowledgeDiff({ diff }: { diff: string }): React.JSX.Element {
  return (
    <div
      data-slot="knowledge-diff"
      className="min-w-0 overflow-x-auto rounded-card bg-card py-[8px] [font-variant-ligatures:none] [&_[data-slot=unified-diff]]:rounded-none [&_[data-slot=unified-diff]]:border-0 [&_[data-slot=unified-diff]]:text-[12px] [&_[data-slot=unified-diff]]:leading-[1.65] [&_[data-slot=unified-diff]>div]:px-[14px] [&_[data-slot=unified-diff]>div]:[word-break:normal] [&_[data-slot=unified-diff]>div]:wrap-anywhere">
      <UnifiedDiff diff={withSpacedMarkers(withoutFileHeader(diff))} />
    </div>
  );
}
