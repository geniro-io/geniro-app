import { cva } from 'class-variance-authority';
import { TriangleAlert } from 'lucide-react';
import { useRef, useState } from 'react';

import { type AvatarLook, AvatarStack } from '../components/member-avatar';
import { Button } from '../components/ui/button';
import { Popover } from '../components/ui/popover';
import { cn } from '../components/ui/utils';
import { WarnPill } from '../components/warn-pill';

const problemIconVariants = cva('mt-[1px] size-[16px] shrink-0', {
  variants: {
    level: { error: 'text-destructive', warning: 'text-attention' },
  },
});

/** A member a problem reaches. */
export interface TeamProblemMember {
  id: string;
  name: string;
  avatar?: AvatarLook | null;
}

/** One thing a team needs before it runs well, named for the people it reaches. */
export interface TeamProblem {
  key: string;
  /** Every member it reaches; empty for a problem of the team itself. */
  members: readonly TeamProblemMember[];
  message: string;
  /** A red problem blocks a run; an amber one only informs. */
  level: 'warning' | 'error';
  /** The CLI account it is about, e.g. "Claude Code · default profile". */
  account?: string;
  /** The names it stands for (MCP servers), listed on request. */
  details?: readonly string[];
  fix?: { label: string; run: () => void };
}

const NAMES_SHOWN = 3;

/** "1 needs setup", "2 need setup": the count of a team's open setup problems. */
export function needSetupLabel(count: number): string {
  return `${count} need${count === 1 ? 's' : ''} setup`;
}

function namesOf(members: readonly TeamProblemMember[]): string {
  const shown = members.slice(0, NAMES_SHOWN).map((member) => member.name);
  const rest = members.length - shown.length;
  return rest > 0 ? `${shown.join(', ')} +${rest}` : shown.join(', ');
}

function ProblemRow({
  problem,
  onDone,
  onGoToMember,
}: {
  problem: TeamProblem;
  onDone: () => void;
  onGoToMember: (memberId: string) => void;
}): React.JSX.Element {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const only = problem.members.length === 1 ? problem.members[0]! : null;
  const context = [
    problem.members.length === 0 ? null : namesOf(problem.members),
    problem.account ?? null,
  ].filter((part): part is string => part !== null);
  return (
    <li
      data-slot="team-problem"
      data-level={problem.level}
      className="flex items-start gap-[12px] px-[10px] py-[10px]">
      {problem.members.length === 0 ? (
        <TriangleAlert
          aria-hidden="true"
          className={problemIconVariants({ level: problem.level })}
        />
      ) : (
        <AvatarStack
          people={problem.members.map((member) => ({
            key: member.id,
            name: member.name,
            avatar: member.avatar,
          }))}
          max={3}
          size={20}
          ringClassName="ring-popover"
          className="mt-[1px] shrink-0"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
        <p className="m-0 text-[13px] font-medium">{problem.message}</p>
        {context.map((line) => (
          <p
            key={line}
            data-slot="team-problem-context"
            className="m-0 truncate text-[12.5px] text-muted-foreground"
            title={line}>
            {line}
          </p>
        ))}
        {detailsOpen && problem.details ? (
          <ul
            data-slot="team-problem-details"
            className="flex max-h-40 flex-wrap gap-[4px] overflow-y-auto py-[2px]">
            {problem.details.map((name) => (
              <li
                key={name}
                className="max-w-full truncate rounded-pill bg-accent px-[8px] py-[2px] text-[12px] text-muted-foreground">
                {name}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap gap-[6px] pt-[2px]">
          {problem.fix ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="px-[8px] text-[12px]"
              onClick={() => {
                onDone();
                problem.fix?.run();
              }}>
              {problem.fix.label}
            </Button>
          ) : null}
          {problem.details && problem.details.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={detailsOpen}
              className="px-[8px] text-[12px] text-muted-foreground"
              onClick={() => setDetailsOpen((open) => !open)}>
              {detailsOpen
                ? 'Hide servers'
                : `Show ${problem.details.length} servers`}
            </Button>
          ) : null}
          {only === null ? null : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="px-[8px] text-[12px] text-muted-foreground"
              onClick={() => {
                onDone();
                onGoToMember(only.id);
              }}>
              Go to {only.name}
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

function ProblemList({
  problems,
  onDone,
  onGoToMember,
}: {
  problems: readonly TeamProblem[];
  onDone: () => void;
  onGoToMember: (memberId: string) => void;
}): React.JSX.Element {
  return (
    <ul className="flex flex-col divide-y divide-border/60">
      {problems.map((problem) => (
        <ProblemRow
          key={problem.key}
          problem={problem}
          onDone={onDone}
          onGoToMember={onGoToMember}
        />
      ))}
    </ul>
  );
}

function ProblemsPopover({
  open,
  triggerRef,
  problems,
  onClose,
  onGoToMember,
}: {
  open: boolean;
  triggerRef: React.RefObject<HTMLElement | null>;
  problems: readonly TeamProblem[];
  onClose: () => void;
  onGoToMember: (memberId: string) => void;
}): React.JSX.Element | null {
  return (
    <Popover
      open={open}
      onClose={onClose}
      triggerRef={triggerRef}
      side="bottom"
      align="start"
      anchor="viewport"
      label="Setup problems"
      className="w-96 max-w-[calc(100vw-2rem)] p-[6px]">
      <ProblemList
        problems={problems}
        onDone={onClose}
        onGoToMember={onGoToMember}
      />
    </Popover>
  );
}

/**
 * "⚠ N need setup": the team's open problems behind one pill — one row per
 * distinct problem, naming every member it reaches, with its fix. Draws
 * nothing while there is nothing to fix.
 */
export function WarningPill({
  problems,
  onGoToMember,
  className,
}: {
  problems: readonly TeamProblem[];
  onGoToMember: (memberId: string) => void;
  className?: string;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  if (problems.length === 0) {
    return null;
  }
  const blocking = problems.some((problem) => problem.level === 'error');
  return (
    <span className={cn('relative inline-flex', className)}>
      <WarnPill
        ref={triggerRef}
        asButton
        tone={blocking ? 'destructive' : 'attention'}
        data-slot="warning-pill"
        data-menu-trigger
        aria-haspopup="dialog"
        aria-expanded={open}
        icon={<TriangleAlert aria-hidden="true" className="size-[14px]" />}
        onClick={() => setOpen((wasOpen) => !wasOpen)}>
        {needSetupLabel(problems.length)}
      </WarnPill>
      <ProblemsPopover
        open={open}
        triggerRef={triggerRef}
        problems={problems}
        onClose={() => setOpen(false)}
        onGoToMember={onGoToMember}
      />
    </span>
  );
}

/**
 * The phone's setup line under the summary: the first problem, its member and
 * its fix in one row. `+N more` opens the whole list, the one the pill opens.
 */
export function ProblemBanner({
  problems,
  onGoToMember,
  className,
}: {
  problems: readonly TeamProblem[];
  onGoToMember: (memberId: string) => void;
  className?: string;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [first] = problems;
  if (first === undefined) {
    return null;
  }
  const more = problems.length - 1;
  const blocking = first.level === 'error';
  const text =
    first.members.length === 1
      ? `${first.members[0]!.name} · ${first.message}`
      : first.message;
  return (
    <div
      data-slot="problem-banner"
      data-level={first.level}
      className={cn(
        'flex min-h-[40px] flex-wrap items-center gap-x-[10px] gap-y-[6px] rounded-control px-[12px] py-[8px] text-[13px]',
        blocking ? 'bg-destructive-soft' : 'bg-attention-soft',
        className,
      )}>
      <TriangleAlert
        aria-hidden="true"
        className={cn(
          'size-[14px] shrink-0',
          blocking ? 'text-destructive' : 'text-attention',
        )}
      />
      <span
        title={text}
        className="line-clamp-2 min-w-0 flex-1 basis-[calc(100%-24px)] break-words">
        {text}
      </span>
      {first.fix || more > 0 ? (
        <div
          data-slot="problem-banner-actions"
          className="flex basis-full items-center gap-[6px] pl-[24px]">
          {first.fix ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={() => first.fix?.run()}>
              {first.fix.label}
            </Button>
          ) : null}
          {more > 0 ? (
            <Button
              ref={triggerRef}
              type="button"
              size="sm"
              variant="ghost"
              aria-haspopup="dialog"
              aria-expanded={open}
              className="shrink-0 px-[8px] text-[12px] text-muted-foreground"
              onClick={() => setOpen((wasOpen) => !wasOpen)}>
              +{more} more
            </Button>
          ) : null}
        </div>
      ) : null}
      <ProblemsPopover
        open={open}
        triggerRef={triggerRef}
        problems={problems}
        onClose={() => setOpen(false)}
        onGoToMember={onGoToMember}
      />
    </div>
  );
}
