import { cva } from 'class-variance-authority';
import {
  Hand,
  History,
  type LucideIcon,
  Shield,
  ShieldCheck,
  ShieldX,
} from 'lucide-react';

import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import { type GoalState, type ProofState } from './goal-state';

const stateMark = cva(
  'mt-px flex size-6 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5',
  {
    variants: {
      tone: {
        open: 'border-[1.5px] border-dashed border-border-strong',
        success: 'bg-success/10 text-success',
        destructive: 'bg-destructive/10 text-destructive',
        info: 'bg-info/10 text-info',
        attention: 'bg-attention/10 text-attention',
        muted: 'bg-muted/60 text-muted-foreground',
      },
    },
  },
);

/** A goal's state as the round glyph at the start of its row. */
export function GoalStateMark({
  state,
}: {
  state: GoalState;
}): React.JSX.Element {
  const Icon = state.icon;
  return (
    <span
      role="img"
      aria-label={state.label}
      data-goal-state={state.id}
      className={stateMark({ tone: state.tone })}>
      {Icon === null ? null : Icon === 'spinner' ? (
        <Spinner className="size-3.5" />
      ) : (
        <Icon aria-hidden="true" />
      )}
    </span>
  );
}

const PROOF_GLYPH: Record<
  Exclude<ProofState, 'checking'>,
  { icon: LucideIcon; className: string }
> = {
  waiting: { icon: Hand, className: 'text-attention' },
  failed: { icon: ShieldX, className: 'text-destructive' },
  stale: { icon: History, className: 'text-muted-foreground' },
  unproven: { icon: Shield, className: 'text-hint' },
  proven: { icon: ShieldCheck, className: 'text-success' },
};

/** What a "3/4 proven" count wears: the worst thing standing in its way. */
export function ProofGlyph({
  state,
  className,
}: {
  state: ProofState;
  className?: string;
}): React.JSX.Element {
  if (state === 'checking') {
    return (
      <Spinner data-proof="checking" className={cn('size-[13px]', className)} />
    );
  }
  const { icon: Icon, className: tone } = PROOF_GLYPH[state];
  return (
    <Icon
      aria-hidden="true"
      data-proof={state}
      className={cn('size-[13px] shrink-0', tone, className)}
    />
  );
}
