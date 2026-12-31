import { Check, Circle, X } from 'lucide-react';
import { useId, useState } from 'react';

import { type Guide, GuideScene } from '../components/guide-scene';
import { NumberedStep, type StepState } from '../components/numbered-steps';
import { SecretField } from '../components/secret-field';
import { Expand } from '../components/ui/expand';
import { FoldChevron } from '../components/ui/fold-chevron';
import { FieldError } from '../components/ui/input';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import {
  type SlackTokensEntry,
  type TokenKind,
  tokenNote,
} from './slack-tokens';

export const STEP_TITLE_CLASS = 'text-[13px] leading-[20px] font-medium';
export const HINT_CLASS =
  'text-[12.5px] leading-[1.45] text-muted-foreground max-sm:text-[13px]';

/** The steps of a way at the left and its one scene at the right; under each other where there is no room for both. */
export const WAY_WITH_ONE_SCENE_CLASS =
  'grid grid-cols-[minmax(0,1fr)_280px] gap-[20px] @max-[600px]:grid-cols-[minmax(0,1fr)_206px] @max-[600px]:gap-[14px] @max-[440px]:grid-cols-1';

/** The heading of a way to connect: what it is called and what it gives. */
export function WayHeading({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex items-start gap-[16px]">
      <div className="min-w-0 flex-1">
        <h3 className="text-[13px] leading-[20px] font-semibold">{title}</h3>
        <p className={HINT_CLASS}>{children}</p>
      </div>
      {action}
    </div>
  );
}

/** The foot of a way: what holds for it, or why it was refused, and its buttons. */
export function WayFoot({
  refusal,
  children,
  actions,
  className,
}: {
  refusal: string | null;
  /** Said while nothing was refused. */
  children: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex min-h-[41px] items-center gap-[12px] border-t border-border pt-[12px]',
        className,
      )}>
      <p
        aria-live="polite"
        className={cn(
          HINT_CLASS,
          'min-w-0 flex-1',
          refusal !== null && 'text-destructive',
        )}>
        {refusal ?? children}
      </p>
      {actions === undefined ? null : (
        <div className="flex shrink-0 items-center gap-[6px]">{actions}</div>
      )}
    </div>
  );
}

/** The step one token is copied at, beside its picture. */
export function TokenStep({
  number,
  kind,
  title,
  hint,
  guide,
  state,
  entry,
  children,
}: {
  number: number;
  kind: TokenKind;
  title: string;
  hint: string;
  guide: Guide;
  state: StepState;
  entry: SlackTokensEntry;
  children?: React.ReactNode;
}): React.JSX.Element {
  const id = useId();
  const token = entry.tokens[kind];
  const note = tokenNote(kind, token);
  return (
    <NumberedStep
      number={number}
      state={state}
      scene={
        <GuideScene
          guide={guide}
          label={title}
          cue={state === 'now' ? title : null}
        />
      }>
      <label htmlFor={id} className={STEP_TITLE_CLASS}>
        {title}
      </label>
      <span className={HINT_CLASS}>{hint}</span>
      <SecretField
        id={id}
        className="pt-[4px]"
        placeholder={kind === 'bot' ? 'xoxb-…' : 'xapp-…'}
        caption={null}
        value={token}
        aria-invalid={note !== null}
        aria-describedby={`${id}-note`}
        onChange={(event) => entry.put(kind, event.target.value)}
      />
      <FieldError id={`${id}-note`} className="mt-[3px]">
        {note}
      </FieldError>
      {children}
    </NumberedStep>
  );
}

/** Which step is to be taken: the first token that is missing. */
export function tokenStepState(
  kind: TokenKind,
  { tokens }: SlackTokensEntry,
  started = true,
): StepState {
  const has = (one: TokenKind): boolean =>
    tokens[one] !== '' && tokenNote(one, tokens[one]) === null;
  if (has(kind)) {
    return 'done';
  }
  const next = has('bot') ? 'app' : 'bot';
  return started && kind === next ? 'now' : 'ahead';
}

/** How far one thing Geniro does by itself is; `held` waits for somebody or is tried again. */
export type WorkState = 'done' | 'busy' | 'held' | 'failed' | 'ahead';

const WORK_CLASS: Record<WorkState, string> = {
  done: 'text-foreground',
  busy: 'text-foreground',
  held: 'text-attention',
  failed: 'text-destructive',
  ahead: 'text-muted-foreground',
};

export function WorkList({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ul className="m-0 mt-[2px] flex list-none flex-col gap-[2px] p-0">
      {children}
    </ul>
  );
}

export function Work({
  state,
  children,
}: {
  state: WorkState;
  children: string;
}): React.JSX.Element {
  return (
    <li
      data-state={state}
      className={cn(
        'flex items-center gap-[7px] text-[12.5px] leading-[20px]',
        WORK_CLASS[state],
      )}>
      {state === 'done' ? (
        <Check aria-hidden="true" className="size-[12px] text-success" />
      ) : state === 'busy' ? (
        <Spinner className="size-[12px]" />
      ) : state === 'failed' ? (
        <X aria-hidden="true" className="size-[12px]" />
      ) : (
        <Circle
          aria-hidden="true"
          className={cn('size-[12px]', state === 'ahead' && 'text-hint')}
        />
      )}
      {children}
    </li>
  );
}

/** What only some need, folded under the steps, with a scene of its own. */
export function StepFold({
  title,
  guide,
  label,
  children,
}: {
  title: string;
  guide: Guide;
  /** What the scene shows, for assistive tech. */
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-border pt-[12px]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-[24px] items-center gap-[6px] rounded-sm text-left text-[12.5px] text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground">
        <FoldChevron open={open} className="size-[14px]" />
        {title}
      </button>
      <Expand id={id} open={open}>
        <div className="grid grid-cols-[minmax(0,1fr)_270px] gap-[20px] pt-[10px] @max-[600px]:grid-cols-1">
          <div className={cn(HINT_CLASS, 'flex flex-col gap-[6px]')}>
            {children}
          </div>
          <div className="min-w-0 pl-[10px] @max-[600px]:pl-0">
            <GuideScene
              guide={guide}
              label={label}
              cue={open ? 'open' : null}
            />
          </div>
        </div>
      </Expand>
    </div>
  );
}
