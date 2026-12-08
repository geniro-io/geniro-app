import type { ComponentProps } from 'react';

import { type LiveValue, useLiveValue } from './live-value';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

/**
 * A text field whose text lives in a {@link LiveValue} store rather than in its
 * owner's state: typing redraws the field alone, and the owner reads the text
 * when it acts on it (`store.get()`) or subscribes to one fact of it
 * (`useLiveValueFact`). A store holding nothing yet (an unset field of a
 * record, `liveField`) draws as empty, so the field stays controlled when it
 * is pointed at another store.
 */
export function LiveInput({
  text,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'defaultValue'> & {
  text: LiveValue<string>;
}): React.JSX.Element {
  const value = useLiveValue(text) ?? '';
  return (
    <Input
      {...props}
      value={value}
      onChange={(event) => {
        text.set(event.target.value);
        onChange?.(event);
      }}
    />
  );
}

/** {@link LiveInput}'s multi-line twin, a plain `Textarea`. */
export function LiveTextarea({
  text,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Textarea>, 'value' | 'defaultValue'> & {
  text: LiveValue<string>;
}): React.JSX.Element {
  const value = useLiveValue(text) ?? '';
  return (
    <Textarea
      {...props}
      value={value}
      onChange={(event) => {
        text.set(event.target.value);
        onChange?.(event);
      }}
    />
  );
}
