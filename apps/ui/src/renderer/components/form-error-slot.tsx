import { ErrorText } from './error-text';

/**
 * The line of a form that says why it was refused. Its two lines of room are
 * kept while there is nothing to say, so a refusal moves no field and no
 * button; a longer message scrolls inside.
 */
export function FormErrorSlot({
  children,
}: {
  children: string | null;
}): React.JSX.Element {
  return (
    <div
      data-slot="form-error-slot"
      className="h-[34px] shrink-0 overflow-y-auto">
      {children === null ? null : (
        <ErrorText className="text-[12px] leading-[17px]">{children}</ErrorText>
      )}
    </div>
  );
}
