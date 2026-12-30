import { ON_YOUR_MAC } from '../remote/on-your-mac';

/** A paired device's row for a setting only the Mac changes: its value, and where it is changed. */
export function OnYourMacValue({
  value,
}: {
  value?: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      data-slot="on-your-mac-value"
      className="flex min-w-0 flex-col items-end text-right text-[13px] leading-[1.4] text-hint">
      {value === undefined ? null : (
        <span className="text-muted-foreground max-sm:text-[15px]">
          {value}
        </span>
      )}
      {ON_YOUR_MAC}
    </span>
  );
}
