import * as React from 'react';

import { FIELD_SURFACE } from './input';
import { cn } from './utils';

/**
 * The text field's surface over several lines: padding 9/11, 13/1.5.
 *
 * `ref` rides the PROPS, which React 19 supports directly — no `forwardRef`,
 * which nothing else in this directory uses either. It exists because
 * `ExpandableTextarea` measures the element to grow it with its text.
 */
function Textarea({
  className,
  ...props
}: React.ComponentProps<'textarea'>): React.JSX.Element {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        FIELD_SURFACE,
        'flex min-h-[64px] w-full resize-none rounded-lg px-[11px] py-[9px] leading-[1.5]',
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
