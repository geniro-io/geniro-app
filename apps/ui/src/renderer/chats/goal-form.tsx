import { Terminal } from 'lucide-react';
import { useId } from 'react';

import { LiveInput } from '../components/live-text-fields';
import { type LiveValue, useLiveValueFact } from '../components/live-value';
import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';

export const MARK_LABEL = 'Never goes out of date';

/** The user's mark on a check: a one-off proof that later code changes do not reset. */
export function MarkSwitch({
  checked,
  onCheckedChange,
  description,
  disabled = false,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  description: string;
  disabled?: boolean;
}): React.JSX.Element {
  const id = useId();
  return (
    <div data-slot="goal-mark" className="flex items-start gap-3">
      <Switch
        className="mt-px"
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
      />
      <span className="flex min-w-0 flex-col">
        <span
          id={`${id}-label`}
          className="text-[12.5px] leading-snug font-medium text-foreground">
          {MARK_LABEL}
        </span>
        <span
          id={`${id}-description`}
          className="text-[12px] leading-snug text-muted-foreground">
          {description}
        </span>
      </span>
    </div>
  );
}

/** A goal's text, its check command and the mark: the whole add form, and the edit form. */
export function GoalForm({
  text,
  command,
  neverStale,
  onNeverStale,
  folder,
  textLabel,
  submitLabel,
  busy,
  disabled,
  error,
  onSubmit,
  onCancel,
}: {
  text: LiveValue<string>;
  command: LiveValue<string>;
  neverStale: boolean;
  onNeverStale: (checked: boolean) => void;
  /** Where the command runs, as the user names it. */
  folder: string;
  textLabel: string;
  submitLabel: string;
  busy: boolean;
  /** Another press is out, so this one waits. */
  disabled: boolean;
  error: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  const textEmpty = useLiveValueFact(text, (value) => value.trim() === '');
  const commandEmpty = useLiveValueFact(
    command,
    (value) => value.trim() === '',
  );
  return (
    <form
      data-slot="goal-form"
      className="flex min-w-0 flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}>
      <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
        Goal
        <LiveInput aria-label={textLabel} text={text} autoFocus />
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-muted-foreground">
        Check with a command
        <span className="relative flex">
          <Terminal
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-[14px] -translate-y-1/2"
          />
          <LiveInput
            aria-label="Check command"
            placeholder="pnpm test"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            text={command}
            className="pl-8 font-mono text-[12px]"
          />
        </span>
      </label>
      <p className="m-0 text-[12px] leading-snug text-muted-foreground">
        Geniro runs it in {folder} when the agent says the goal is met. An agent
        must ask you to change it.
      </p>
      <MarkSwitch
        checked={neverStale && !commandEmpty}
        onCheckedChange={onNeverStale}
        disabled={commandEmpty}
        description="For a one-off check, like a finished migration. Later code changes will not reset it."
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          busy={busy}
          disabled={!busy && (disabled || textEmpty)}>
          {submitLabel}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {error === null ? null : (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
