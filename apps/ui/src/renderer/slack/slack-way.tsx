import { useId } from 'react';

import { type Guide, GuideScene } from '../components/guide-scene';
import { NumberedStep, type StepState } from '../components/numbered-steps';
import { SecretField } from '../components/secret-field';
import { FieldError } from '../components/ui/input';
import { cn } from '../components/ui/utils';
import {
  type SlackTokensEntry,
  type TokenKind,
  tokenNote,
} from './slack-tokens';

export const STEP_TITLE_CLASS = 'text-[13px] leading-[20px] font-medium';
export const HINT_CLASS =
  'text-[12.5px] leading-[1.45] text-muted-foreground max-sm:text-[13px]';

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
}: {
  refusal: string | null;
  /** Said while nothing was refused. */
  children: React.ReactNode;
  actions?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-h-[41px] items-center gap-[12px] border-t border-border pt-[12px]">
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
