import { ChevronRight, RotateCcw } from 'lucide-react';

import { MemberAvatar } from '../components/member-avatar';
import { RowActionsMenu } from '../components/row-actions-menu';
import { FoldChevron } from '../components/ui/fold-chevron';
import type { MenuItem } from '../components/ui/menu';
import { cn } from '../components/ui/utils';
import { VALUE_ROW_PRESS_CLASS } from '../components/ui/value-row';
import type { DaemonApis } from '../daemon-api';
import { MemberModelName } from './member-model-name';
import type {
  ChangedMember,
  DifferencePart,
  MemberDifference,
} from './project-differences';

/** The round ground of a glyph that stands where an agent's face would. */
export function DifferenceGlyph({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="flex size-[32px] shrink-0 items-center justify-center rounded-full bg-accent text-muted-foreground transition-colors duration-fast group-hover/difference:bg-card [&>svg]:size-[16px]">
      {children}
    </span>
  );
}

/** One value: what it is, the old one struck through, the new one in bold. */
export function DifferenceValue({
  what = null,
  below = null,
  own,
  whole = false,
}: {
  what?: string | null;
  below?: React.ReactNode;
  own: React.ReactNode;
  /** Takes the lines it needs instead of cutting either value. */
  whole?: boolean;
}): React.JSX.Element {
  const cut = whole
    ? 'wrap-anywhere whitespace-normal'
    : 'truncate max-sm:whitespace-normal';
  const title = (value: React.ReactNode): string | undefined =>
    typeof value === 'string' ? value : undefined;
  return (
    <span
      data-slot="difference-value"
      className="flex max-w-full min-w-0 flex-wrap items-baseline justify-end gap-x-[5px] max-sm:justify-start">
      {what === null ? null : <span className="shrink-0">{what}</span>}
      {below === null ? null : (
        <s title={title(below)} className={cn('min-w-0 text-hint', cut)}>
          {below}
        </s>
      )}
      <b
        title={title(own)}
        className={cn('min-w-0 font-semibold text-foreground', cut)}>
        {own}
      </b>
    </span>
  );
}

function PartValue({
  part,
  of: { member, below },
  agentsApi,
  named = true,
}: {
  part: DifferencePart;
  of: ChangedMember;
  agentsApi: DaemonApis['agents'] | null;
  /** False where the row above already says what the value is. */
  named?: boolean;
}): React.JSX.Element {
  return part.kind === 'model' ? (
    <DifferenceValue
      below={
        <MemberModelName
          agentsApi={agentsApi}
          runsOn={below}
          withAgent={part.withAgent}
        />
      }
      own={
        <MemberModelName
          agentsApi={agentsApi}
          runsOn={member}
          withAgent={part.withAgent}
        />
      }
    />
  ) : (
    <DifferenceValue
      what={named ? part.what : null}
      below={part.below}
      own={part.own}
      whole={named && onlyWhole(part)}
    />
  );
}

const onlyWhole = (part: DifferencePart): boolean =>
  part.kind === 'words' && part.short === null;

const shortWords = (parts: readonly DifferencePart[]): string =>
  parts
    .flatMap((part) =>
      part.kind === 'model' || part.short === null ? [] : [part.short],
    )
    .join(' · ');

/** What a row says its agents run differently: the first in full, with any that only its whole words tell, and the rest in one short line. */
export function DifferenceValues({
  difference: { members, parts },
  agentsApi,
  full = members.length > 1 ? 2 : 1,
}: {
  difference: Pick<MemberDifference, 'members' | 'parts'>;
  agentsApi: DaemonApis['agents'] | null;
  /** How many of them are written in full. */
  full?: number;
}): React.JSX.Element {
  const rest = shortWords(parts.slice(full));
  const inFull = parts.filter((part, at) => at < full || onlyWhole(part));
  return (
    <>
      {inFull.map((part, index) => (
        <PartValue
          key={index}
          part={part}
          of={members[0]!}
          agentsApi={agentsApi}
        />
      ))}
      {rest === '' ? null : (
        <span
          title={rest}
          className="min-w-0 truncate text-[12px] leading-[16px] max-sm:text-[13px] max-sm:leading-[18px] max-sm:whitespace-normal">
          {rest}
        </span>
      )}
    </>
  );
}

/** The way a row's change is taken back. */
export interface DifferenceUndo {
  label: string;
  /** Why it cannot be taken back now. */
  blocked?: string;
  run: () => void;
}

/**
 * One thing a project's team does differently: who or what, and the change at
 * the right, under the name on a phone. The whole row opens it, or unfolds it
 * with `unfolded` given, and the ⋯ takes the change back.
 */
export function DifferenceRow({
  face,
  name,
  sub = null,
  label,
  onPress,
  unfolded,
  undo,
  children,
}: {
  face: React.ReactNode;
  name: string;
  /** Under the name: the agent's job, or who the row stands for. */
  sub?: string | null;
  /** The accessible name of the press. */
  label?: string;
  onPress?: () => void;
  /** Whether the agents it stands for are listed; absent for a row that opens a panel or a page. */
  unfolded?: boolean;
  undo?: DifferenceUndo;
  children?: React.ReactNode;
}): React.JSX.Element {
  const menu: MenuItem[] =
    undo === undefined
      ? []
      : [
          {
            value: 'undo',
            label: undo.label,
            icon: <RotateCcw />,
            action: true,
            ...(undo.blocked === undefined
              ? {}
              : { disabled: true, subLabel: undo.blocked }),
          },
        ];
  return (
    <div
      data-slot="difference-row"
      className={cn(
        'group/difference relative flex min-h-[56px] w-full min-w-0 items-center gap-[12px] py-[9px] pr-[7px] pl-[14px] max-sm:min-h-[60px]',
        onPress !== undefined && VALUE_ROW_PRESS_CLASS,
      )}>
      {onPress === undefined ? null : (
        <button
          type="button"
          aria-label={label ?? name}
          aria-expanded={unfolded}
          onClick={onPress}
          className="absolute inset-0 cursor-pointer focus-outline-inset"
        />
      )}
      <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-[12px] text-[13px] max-sm:text-[15px]">
        <span className="flex shrink-0">{face}</span>
        <span className="flex min-w-0 flex-1 items-center gap-[12px] max-sm:flex-col max-sm:items-start max-sm:gap-[2px]">
          <span className="flex min-w-[96px] flex-1 flex-col max-sm:w-full max-sm:flex-none">
            <span
              title={name}
              className="truncate font-medium max-sm:line-clamp-2 max-sm:whitespace-normal">
              {name}
            </span>
            {sub === null || sub === '' ? null : (
              <span
                title={sub}
                data-slot="difference-sub"
                className="truncate text-[12px] leading-[16px] text-muted-foreground max-sm:text-[13px] max-sm:leading-[18px] max-sm:whitespace-normal">
                {sub}
              </span>
            )}
          </span>
          {children === undefined ? null : (
            <span className="flex max-w-[72%] min-w-0 flex-col items-end gap-[2px] text-right text-muted-foreground max-sm:max-w-full max-sm:items-start max-sm:text-left max-sm:text-[13px] max-sm:leading-[18px]">
              {children}
            </span>
          )}
        </span>
      </span>
      <span className="pointer-events-none relative -ml-[7px] flex shrink-0 items-center gap-[4px] max-sm:ml-0">
        {onPress === undefined ? null : (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-[28px] items-center justify-center text-hint transition-opacity duration-fast',
              menu.length > 0 &&
                'sm:absolute sm:inset-0 sm:group-focus-within/difference:opacity-0 sm:group-hover/difference:opacity-0',
              unfolded === undefined && menu.length > 0 && 'max-sm:hidden',
            )}>
            {unfolded === undefined ? (
              <ChevronRight className="size-[14px]" />
            ) : (
              <FoldChevron open={unfolded} className="size-[14px]" />
            )}
          </span>
        )}
        {undo === undefined ? null : (
          <span className="pointer-events-auto relative flex transition-opacity duration-fast sm:opacity-0 sm:group-focus-within/difference:opacity-100 sm:group-hover/difference:opacity-100">
            <RowActionsMenu
              label={`Actions for ${name}`}
              items={menu}
              onSelect={undo.run}
              className="max-sm:after:min-w-touch"
              menuClassName={undo.blocked === undefined ? 'w-60' : 'w-[350px]'}
            />
          </span>
        )}
      </span>
    </div>
  );
}

/** One agent of an unfolded row, whose press opens it. */
export function DifferenceAgentRow({
  changed,
  parts,
  name,
  agentsApi,
  onPress,
}: {
  changed: ChangedMember;
  parts: readonly DifferencePart[];
  name: string;
  agentsApi: DaemonApis['agents'] | null;
  onPress: () => void;
}): React.JSX.Element {
  const rest = shortWords(parts.slice(1));
  return (
    <button
      type="button"
      data-slot="difference-agent"
      aria-label={`Open ${name}`}
      onClick={onPress}
      className={cn(
        'flex min-h-[40px] w-full border-t border-border min-w-0 items-center gap-[12px] py-[6px] pr-[14px] pl-[58px] text-left text-[13px] max-sm:min-h-[52px] max-sm:pl-[28px] max-sm:text-[15px]',
        VALUE_ROW_PRESS_CLASS,
      )}>
      <MemberAvatar
        name={changed.member.name}
        avatar={changed.member.avatar}
        colorKey={changed.member.id}
        size={24}
      />
      <span className="flex min-w-0 flex-1 items-center gap-[12px] max-sm:flex-col max-sm:items-start max-sm:gap-0">
        <span className="min-w-[72px] flex-1 truncate max-sm:w-full max-sm:flex-none">
          {name}
        </span>
        <span className="flex max-w-[72%] min-w-0 items-baseline gap-[5px] text-muted-foreground max-sm:max-w-full max-sm:text-[13px] max-sm:leading-[18px]">
          <PartValue
            part={parts[0]!}
            of={changed}
            agentsApi={agentsApi}
            named={false}
          />
          {rest === '' ? null : (
            <span title={rest} className="min-w-[40px] shrink-[4] truncate">
              · {rest}
            </span>
          )}
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-[14px] shrink-0 text-hint"
      />
    </button>
  );
}
