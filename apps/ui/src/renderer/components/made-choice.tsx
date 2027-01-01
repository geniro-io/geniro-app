import { useLayoutEffect, useRef } from 'react';

import type { MadeChoiceAs } from '../repeated-create';
import { Button } from './ui/button';
import { swallowFollowingTap } from './ui/dialog';
import { focusOnNothing } from './ui/return-focus';
import { cn } from './ui/utils';

const TITLE_IN_NOTICE = 60;

/** Says what an earlier press of a changed draft made; `name` is what the record goes by beside its title. */
export function madeNotice(
  title: string,
  rewritten: boolean,
  name: string | null = null,
): string {
  const shown =
    title.length > TITLE_IN_NOTICE
      ? `${title.slice(0, TITLE_IN_NOTICE).trimEnd()}…`
      : title;
  return `${name === null ? '' : `${name} `}“${shown}” was already created${rewritten ? ' and has been edited since' : ''}.`;
}

/**
 * What becomes of a changed draft whose earlier press already made a record:
 * stands where the form's Create stood, under its {@link madeNotice}. The rest
 * of a double click or a double Enter that raised it never makes the choice,
 * so its owner gives every raising a `key` of its own.
 */
export function MadeChoice({
  label,
  update,
  noun,
  phone,
  disabled = false,
  disabledTitle,
  busy,
  onChoose,
}: {
  label: string;
  /** The button that writes onto the record made; null where it cannot be written to. */
  update: string | null;
  noun: string;
  phone: boolean;
  disabled?: boolean;
  disabledTitle?: string;
  busy: MadeChoiceAs | null;
  onChoose: (as: MadeChoiceAs) => void;
}): React.JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const choice = ref.current;
    if (choice === null) {
      return;
    }
    if (focusOnNothing(document.activeElement)) {
      choice.focus({ preventScroll: true });
    }
    return swallowFollowingTap(choice.getBoundingClientRect());
  }, []);
  const choose =
    (as: MadeChoiceAs) =>
    (event: React.MouseEvent): void => {
      if (event.detail <= 1) {
        onChoose(as);
      }
    };
  return (
    <span
      ref={ref}
      data-slot="made-choice"
      role="group"
      aria-label={label}
      tabIndex={-1}
      className={cn(
        'flex items-center gap-[8px] outline-none',
        phone ? 'min-w-0 flex-1 *:flex-1' : 'shrink-0',
      )}>
      {update === null ? null : (
        <Button
          type="button"
          variant="secondary"
          size={phone ? 'touch' : 'default'}
          disabled={disabled || busy === 'new'}
          busy={busy === 'update'}
          onClick={choose('update')}>
          {update}
        </Button>
      )}
      <Button
        type="button"
        size={phone ? 'touch' : 'default'}
        disabled={disabled || busy === 'update'}
        busy={busy === 'new'}
        title={disabled ? disabledTitle : undefined}
        onClick={choose('new')}>
        {phone ? 'Create new' : `Create a new ${noun}`}
      </Button>
    </span>
  );
}
