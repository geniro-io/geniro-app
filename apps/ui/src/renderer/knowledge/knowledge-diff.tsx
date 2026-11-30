import { UnifiedDiff } from '../chats/diff-view';

/** A unified diff on the page's tonal block, the shared drawing over its colours. */
export function KnowledgeDiff({ diff }: { diff: string }): React.JSX.Element {
  return (
    <div
      data-slot="knowledge-diff"
      className="min-w-0 overflow-x-auto rounded-card bg-card py-[8px] [font-variant-ligatures:none] [&_[data-slot=unified-diff]]:rounded-none [&_[data-slot=unified-diff]]:border-0 [&_[data-slot=unified-diff]]:text-[12px] [&_[data-slot=unified-diff]]:leading-[1.65] [&_[data-slot=unified-diff]>div]:px-[14px]">
      <UnifiedDiff diff={diff} />
    </div>
  );
}
