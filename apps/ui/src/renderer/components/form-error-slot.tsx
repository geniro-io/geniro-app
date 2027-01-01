import { ErrorText } from './error-text';
import { cn } from './ui/utils';

/**
 * The line of a form that says why it was refused. Its two lines of room are
 * kept while there is nothing to say, so a refusal moves no field and no
 * button; a longer message scrolls inside.
 */
export function FormErrorSlot({
  children,
  tone = 'error',
}: {
  children: string | null;
  /** `attention` asks for a decision where nothing failed. */
  tone?: 'error' | 'attention';
}): React.JSX.Element {
  return (
    <div
      data-slot="form-error-slot"
      className="h-[34px] shrink-0 overflow-y-auto">
      {children === null ? null : (
        <ErrorText
          className={cn(
            'text-[12px] leading-[17px]',
            tone === 'attention' && 'text-attention',
          )}>
          {children}
        </ErrorText>
      )}
    </div>
  );
}
