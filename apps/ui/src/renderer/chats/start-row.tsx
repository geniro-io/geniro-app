import { FoldChevron } from '../components/ui/fold-chevron';
import { Tag } from '../components/ui/tag';

/** The mark of a chat worked by whoever its project runs, since nobody was named. */
export function ProjectDefaultTag(): React.JSX.Element {
  return (
    <Tag data-slot="project-default" className="shrink-0 font-normal">
      project default
    </Tag>
  );
}

/**
 * One line of a card that starts agents or chats: who, what for and what it
 * runs on. A press opens the rest under it; `aside` stands beside the press.
 */
export function StartRow({
  slot,
  face,
  name,
  tag,
  what,
  runsOn,
  open,
  onToggle,
  aside,
  children,
}: {
  slot: string;
  face: React.ReactNode;
  name: string;
  tag?: React.ReactNode;
  what: string;
  runsOn: string;
  open: boolean;
  onToggle: () => void;
  aside?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <li data-slot={slot} className="@container/start-row flex min-w-0 flex-col">
      <div className="flex min-w-0 items-start">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-start gap-[10px] px-[12px] py-[8px] text-left font-normal transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent/50 max-sm:py-[10px]">
          <span className="flex h-[36px] shrink-0 items-center">{face}</span>
          <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
            <span className="flex min-w-0 items-baseline gap-x-[6px] text-[13px] leading-[18px] max-sm:text-[15px] @max-[400px]/start-row:flex-wrap max-sm:leading-[20px]">
              <span
                title={name}
                className="max-w-[60%] shrink-0 truncate font-medium">
                {name}
              </span>
              {tag}
              <span
                title={what}
                className="min-w-0 truncate text-muted-foreground @max-[400px]/start-row:line-clamp-2 @max-[400px]/start-row:basis-full @max-[400px]/start-row:whitespace-normal">
                {what}
              </span>
            </span>
            <span className="text-[12px] leading-[16px] break-words text-muted-foreground max-sm:text-[13px] max-sm:leading-[18px]">
              {runsOn}
            </span>
          </span>
          <span className="flex h-[36px] shrink-0 items-center text-hint">
            <FoldChevron open={open} className="size-[14px]" />
          </span>
        </button>
        {aside}
      </div>
      {open ? (
        <div className="flex min-w-0 flex-col gap-[6px] pr-[12px] pb-[10px] pl-[46px] text-[12.5px] max-sm:text-[13.5px]">
          {children}
        </div>
      ) : null}
    </li>
  );
}
