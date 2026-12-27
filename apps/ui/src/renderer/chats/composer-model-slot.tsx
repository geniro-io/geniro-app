import type { ReactNode } from 'react';

/** Holds the model button of a composer; a phone's one-line field has no room for it until something is typed, and offers it in + meanwhile. */
export function ModelSlot({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-slot="composer-model"
      className="inline-flex min-w-0 max-sm:in-data-[empty]:hidden [&>*]:min-w-0">
      {children}
    </span>
  );
}
