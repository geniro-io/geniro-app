import { useEffect, useRef, useState } from 'react';

import { Input } from './ui/input';
import { useFocusBack } from './ui/return-focus';
import { cn } from './ui/utils';

/**
 * A name edited in place: focused and selected on mount, saved on Enter or on
 * leaving the field, abandoned on Escape.
 *
 * The edge cases are why this is one component. An Enter that confirms an IME
 * composition must not save a half-composed name; keys typed here must not
 * reach the row's own handlers (a group folding shut, a terminal's shortcuts);
 * and an UNCHANGED name is a cancel, not a save, or confirming without editing
 * would pin a default label as though the user had chosen it.
 *
 * The caller unmounts it on either outcome — unmounting a focused field fires
 * no blur, so an abandoned draft cannot leak through the save-on-blur path.
 * After Enter or Escape the keyboard goes to `returnFocus()`.
 */
export function InlineRenameInput({
  value,
  onCommit,
  onCancel,
  ariaLabel,
  maxLength,
  disabled,
  invalid,
  className,
  returnFocus,
}: {
  /** The name as it stands, which the draft starts from. */
  value: string;
  /** Called with the edited name, untrimmed; only when it differs from `value`. */
  onCommit: (name: string) => void;
  onCancel: () => void;
  ariaLabel: string;
  maxLength?: number;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  returnFocus?: () => HTMLElement | null | undefined;
}): React.JSX.Element {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const closedByKey = useFocusBack(true, () => returnFocus?.());

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const finish = (): void => {
    if (draft.trim() === value.trim()) {
      onCancel();
    } else {
      onCommit(draft);
    }
  };

  return (
    <Input
      ref={inputRef}
      data-slot="inline-rename"
      value={draft}
      maxLength={maxLength}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      className={cn('min-w-0 px-1.5 py-0 text-sm', className)}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) {
          return;
        }
        if (event.key === 'Enter') {
          // Focus moves before `keypress`, which would press what it lands on.
          event.preventDefault();
          closedByKey();
          finish();
        } else if (event.key === 'Escape') {
          closedByKey();
          onCancel();
        }
      }}
      onBlur={() => {
        if (!disabled) {
          finish();
        }
      }}
    />
  );
}
