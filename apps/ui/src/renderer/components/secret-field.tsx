import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';

import { Button } from './ui/button';
import { Input } from './ui/input';
import { cn } from './ui/utils';

/**
 * A secret value's text field: the sheet's field with a show and hide press at
 * its right, and the line under it saying where the value is kept. The value is
 * the caller's state and goes nowhere else; the field only decides whether its
 * characters are drawn.
 */
export function SecretField({
  caption = 'Stored in the macOS Keychain',
  className,
  ...inputProps
}: Omit<React.ComponentProps<'input'>, 'type'> & {
  /** The line under the field; null draws none. */
  caption?: string | null;
}): React.JSX.Element {
  const [revealed, setRevealed] = useState(false);
  const toggleLabel = revealed ? 'Hide secret' : 'Show secret';

  return (
    <div
      data-slot="secret-field"
      className={cn('flex flex-col gap-[5px]', className)}>
      <div className="relative">
        <Input
          {...inputProps}
          type={revealed ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          className="pr-[40px]"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={toggleLabel}
          aria-pressed={revealed}
          title={toggleLabel}
          className="absolute top-[2px] right-[2px]"
          onClick={() => setRevealed((shown) => !shown)}>
          {revealed ? (
            <EyeOff aria-hidden="true" />
          ) : (
            <Eye aria-hidden="true" />
          )}
        </Button>
      </div>
      {caption ? <p className="text-[12px] text-hint">{caption}</p> : null}
    </div>
  );
}
