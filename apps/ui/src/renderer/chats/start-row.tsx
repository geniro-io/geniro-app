import { Server } from 'lucide-react';
import { Fragment } from 'react';

import { FoldChevron } from '../components/ui/fold-chevron';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';

// A hovered row takes the tag's own ground, so the tag then stands on the card's.
const TAG_ON_ROW =
  'font-normal [@media(hover:hover)]:[[data-slot=work-row-header]:hover_&]:bg-card [@media(hover:hover)]:[[data-slot=work-under]:hover_&]:bg-card [@media(hover:hover)]:[[data-slot=work-row-header]:hover+[data-slot=work-under]_&]:bg-card';

/** The mark of a chat worked by whoever its project runs, since nobody was named. */
export function ProjectDefaultTag(): React.JSX.Element {
  return (
    <Tag data-slot="project-default" className={TAG_ON_ROW}>
      project default
    </Tag>
  );
}

/** The server a chat works on, whatever else its row says; a chat of this Mac has none. */
export function ServerTag({ name }: { name: string }): React.JSX.Element {
  return (
    <Tag
      data-slot="work-server"
      title={`Works on ${name}`}
      icon={<Server />}
      className={cn('max-w-[160px] min-w-0 shrink', TAG_ON_ROW)}>
      {/* The tag's own line is no taller than its letters, and a cut line clips their tails. */}
      <span className="truncate leading-[16px]">{name}</span>
    </Tag>
  );
}

/** Wraps between "acme-web", "claude-opus-5" and "auto-approves", never inside one. */
function WholeParts({ text }: { text: string }): React.JSX.Element {
  const parts = text.split(' · ');
  return (
    <>
      {parts.map((part, at) => (
        <Fragment key={at}>
          <span className="inline-block max-w-full truncate align-bottom">
            {at === parts.length - 1 ? part : `${part} ·`}
          </span>{' '}
        </Fragment>
      ))}
    </>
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
  stacks = false,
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
  /** In a narrow card the name takes the first line and what it is for its own. */
  stacks?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <li
      data-slot={slot}
      className={cn('flex min-w-0 flex-col', stacks && '@container/start-row')}>
      <div className="flex min-w-0 items-start">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-start gap-[10px] px-[12px] py-[8px] text-left font-normal transition-colors duration-fast ease-standard focus-outline-inset is-hover:bg-accent/50 max-sm:py-[10px]">
          <span className="flex h-[36px] shrink-0 items-center">{face}</span>
          <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
            <span
              className={cn(
                'flex min-w-0 items-baseline gap-x-[6px] text-[13px] leading-[18px] max-sm:text-[15px] max-sm:leading-[20px]',
                stacks && '@max-[400px]/start-row:flex-wrap',
              )}>
              <span
                title={name}
                className={cn(
                  'truncate font-medium',
                  stacks ? 'min-w-0' : 'max-w-[60%] shrink-0',
                )}>
                {name}
              </span>
              {tag}
              <span
                title={what}
                className={cn(
                  'truncate text-muted-foreground',
                  // The title gives way first, down to a few words, so the name is whole while there is room.
                  stacks
                    ? 'min-w-[80px] shrink-[9999] @max-[400px]/start-row:line-clamp-2 @max-[400px]/start-row:basis-full @max-[400px]/start-row:whitespace-normal'
                    : 'min-w-0',
                )}>
                {what}
              </span>
            </span>
            <span className="text-[12px] leading-[16px] break-words text-muted-foreground max-sm:text-[13px] max-sm:leading-[18px]">
              {stacks ? <WholeParts text={runsOn} /> : runsOn}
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
