import {
  type PendingTexts,
  useCommittedText,
} from '../components/committed-text';
import { ErrorText } from '../components/error-text';
import { LiveExpandableTextarea } from '../components/expandable-textarea';
import { LiveInput } from '../components/live-text-fields';
import { useLiveValueFact } from '../components/live-value';
import { Label } from '../components/ui/label';
import { AUTOSAVE_DELAY_MS } from './use-autosave';

/** A field's label at the left, its hint at the right of the same line. */
export function FieldRow({
  label,
  htmlFor,
  hint,
  title,
  children,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  hint?: React.ReactNode;
  /** What the field is for, as the label's tooltip. */
  title?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-[6px]">
      <div className="flex min-w-0 items-baseline justify-between gap-[8px]">
        <Label
          htmlFor={htmlFor}
          title={title}
          className="text-[12px] font-normal text-muted-foreground max-sm:text-[13px]">
          {label}
        </Label>
        {hint === undefined ? null : (
          <span className="min-w-0 truncate text-[12px] text-hint max-sm:text-[13px]">
            {hint}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

/** A member's prompt-length text, kept in the field while it is typed. */
export function MemberTextField({
  value,
  onCommit,
  pending,
  ...props
}: Omit<
  React.ComponentProps<typeof LiveExpandableTextarea>,
  'text' | 'onChange'
> & {
  value: string;
  onCommit: (text: string) => void;
  pending: PendingTexts | null;
}): React.JSX.Element {
  const { text, typed } = useCommittedText(value, onCommit, {
    pauseMs: AUTOSAVE_DELAY_MS,
    pending,
  });
  return <LiveExpandableTextarea {...props} text={text} onChange={typed} />;
}

/**
 * A member's one-line text, kept in the field while it is typed. A `problem`
 * reads the typed text and answers the line shown under the field, or null.
 * `onLeave` runs as the field loses the focus, its text committed.
 */
export function MemberInputField({
  value,
  onCommit,
  pending,
  problem,
  onLeave,
  ...props
}: Omit<
  React.ComponentProps<typeof LiveInput>,
  'text' | 'onChange' | 'onBlur'
> & {
  value: string;
  onCommit: (text: string) => void;
  pending: PendingTexts | null;
  problem?: (typed: string) => string | null;
  onLeave?: () => void;
}): React.JSX.Element {
  const { text, typed, commit } = useCommittedText(value, onCommit, {
    pauseMs: AUTOSAVE_DELAY_MS,
    pending,
  });
  const message = useLiveValueFact(
    text,
    (current) => problem?.(current) ?? null,
  );
  return (
    <>
      <LiveInput
        {...props}
        aria-invalid={
          props['aria-invalid'] ?? (message === null ? undefined : true)
        }
        text={text}
        onChange={typed}
        onBlur={
          onLeave === undefined
            ? undefined
            : () => {
                commit();
                onLeave();
              }
        }
      />
      {problem === undefined ? null : (
        <div
          data-slot="field-error-line"
          className="min-h-[1lh] text-xs max-sm:text-[13px]">
          {message === null ? null : (
            <ErrorText className="text-xs break-words max-sm:text-[13px]">
              {message}
            </ErrorText>
          )}
        </div>
      )}
    </>
  );
}
