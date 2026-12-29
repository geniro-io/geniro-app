import {
  GALLERY_ACTION_CLASS,
  useCardLayout,
} from '../components/transcript-card';
import { FoldChevron } from '../components/ui/fold-chevron';
import { cn } from '../components/ui/utils';
import { MarkdownContent } from './markdown-content';
import { useThreadFlag } from './thread-ui-memory';

/** The look of every Show more / Show less toggle in a transcript. */
export const SHOW_MORE_TOGGLE_CLASS =
  'flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground';

export function ShowMoreLabel({
  expanded,
  more = 'Show more',
}: {
  expanded: boolean;
  /** What the folded toggle says. */
  more?: string;
}): React.JSX.Element {
  return (
    <>
      <FoldChevron open={expanded} className="size-3" />{' '}
      {expanded ? 'Show less' : more}
    </>
  );
}

/** Whether a text runs past `lines` lines once drawn, judged from the text itself. */
export function isLongMarkdown(text: string, lines: number): boolean {
  return text.split('\n').length > lines || text.length > lines * 80;
}

/**
 * Any content clamped to a few lines with a bottom fade and a Show more / Show
 * less toggle, remembered within the thread; in the gallery its last line ends
 * in an ellipsis and stays readable. `long` says whether the content
 * runs past the clamp; the caller judges it from what it draws.
 */
export function ClampedBlock({
  children,
  long,
  lines,
  slot,
  toggleClassName,
  memoryKey,
  more,
}: {
  children: React.ReactNode;
  long: boolean;
  lines: number;
  slot: string;
  toggleClassName?: string;
  /** Where Show more is remembered within the thread. */
  memoryKey?: string;
  /** What the folded toggle says, when not Show more. */
  more?: string;
}): React.JSX.Element {
  const [expanded, setExpanded] = useThreadFlag(memoryKey, false);
  const gallery = useCardLayout() === 'gallery';
  const clamped = !expanded && long;
  return (
    <div data-slot={slot} data-clamped={clamped ? 'true' : undefined}>
      {/*
        `overflow-clip`, not `overflow-hidden`: `hidden` also makes the box a
        scroll container, which focusing a descendant (a fence's Copy button)
        scrolls for good, so the clamp then cuts through its first line.
      */}
      <div
        className={cn(clamped && 'overflow-clip')}
        style={
          clamped && gallery
            ? {
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: lines,
              }
            : clamped
              ? {
                  maxHeight: `${lines * 1.8}em`,
                  maskImage:
                    'linear-gradient(to bottom, black 40%, transparent)',
                  WebkitMaskImage:
                    'linear-gradient(to bottom, black 40%, transparent)',
                }
              : undefined
        }>
        {children}
      </div>
      {long ? (
        <button
          type="button"
          data-slot={`${slot}-toggle`}
          className={cn(
            'mt-1.5',
            SHOW_MORE_TOGGLE_CLASS,
            gallery && ['max-sm:mt-0', GALLERY_ACTION_CLASS],
            toggleClassName,
          )}
          onClick={() => setExpanded((value) => !value)}>
          <ShowMoreLabel expanded={expanded} more={more} />
        </button>
      ) : null}
    </div>
  );
}

/**
 * A text drawn as markdown and clamped to a few lines with a bottom fade and
 * a Show more / Show less toggle, remembered within the thread.
 */
export function ClampedMarkdown({
  text,
  lines,
  slot,
  className,
  toggleClassName,
  memoryKey,
  more,
}: {
  text: string;
  lines: number;
  slot: string;
  /** The markdown's own text size and colour. */
  className?: string;
  toggleClassName?: string;
  /** Where Show more is remembered within the thread. */
  memoryKey?: string;
  /** What the folded toggle says, when not Show more. */
  more?: string;
}): React.JSX.Element {
  return (
    <ClampedBlock
      long={isLongMarkdown(text, lines)}
      lines={lines}
      slot={slot}
      toggleClassName={toggleClassName}
      memoryKey={memoryKey}
      more={more}>
      <MarkdownContent content={text} className={className} />
    </ClampedBlock>
  );
}
