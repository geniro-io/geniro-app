import { ChevronDown, ChevronUp } from 'lucide-react';

import { TranscriptCard } from '../components/transcript-card';
import { RowText } from '../components/ui/row';
import { useWorkFold } from './block-shell';

/**
 * A work block that folds to its header: the kind icon, the title, a hint
 * count, the state, and a chevron at the right. Open, its rows sit under the
 * header with no rule between.
 */
export function WorkFoldCard({
  icon,
  title,
  meta,
  state,
  toggleLabel,
  toggleTitle,
  memoryKey,
  defaultOpen,
  children,
  ...props
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  state?: React.ReactNode;
  toggleLabel: string;
  toggleTitle?: string;
  memoryKey: string;
  defaultOpen: boolean;
  children: React.ReactNode;
} & Omit<React.ComponentProps<'div'>, 'title'>): React.JSX.Element {
  const fold = useWorkFold({ memoryKey, collapsible: true, defaultOpen });
  const Chevron = fold.open ? ChevronDown : ChevronUp;
  return (
    <TranscriptCard {...props}>
      <div ref={fold.rootRef}>
        <button
          type="button"
          data-slot="work-fold-toggle"
          aria-expanded={fold.open}
          aria-label={toggleLabel}
          title={toggleTitle}
          onClick={fold.toggle}
          className="flex min-h-[36px] w-full min-w-0 items-center gap-[8px] pr-[10px] pl-[12px] text-left text-[13px] transition-colors duration-fast hover:bg-accent focus-outline">
          <span className="flex shrink-0 items-center text-muted-foreground [&_svg]:size-[14px]">
            {icon}
          </span>
          <RowText className="font-medium text-foreground">{title}</RowText>
          {meta === undefined || meta === null ? null : (
            <span className="shrink-0 text-[12px] whitespace-nowrap text-hint">
              {meta}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-[8px] pl-[8px]">
            {state}
            <Chevron
              aria-hidden="true"
              data-slot="work-fold-chevron"
              className="size-[14px] shrink-0 text-hint"
            />
          </span>
        </button>
        {fold.open ? children : null}
      </div>
    </TranscriptCard>
  );
}
