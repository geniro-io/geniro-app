import { LiveInput } from './live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from './live-value';
import { Button } from './ui/button';
import { cn } from './ui/utils';

/** Takes the code a sign-in page may show instead of finishing by itself. */
export function SignInCodeForm({
  onSubmit,
  onlyWay = false,
  small = false,
  short = false,
}: {
  onSubmit: (code: string) => void;
  /**
   * No browser finishes this sign-in without the code. Elsewhere the field
   * takes no focus: a focused one reads as the step the user is waiting on.
   */
  onlyWay?: boolean;
  small?: boolean;
  /** The field is too narrow for the whole of its words. */
  short?: boolean;
}): React.JSX.Element {
  const code = useOwnLiveValue('');
  const filled = useLiveValueFact(code, (text) => text.trim() !== '');
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const typed = code.get();
        if (typed.trim() !== '') {
          onSubmit(typed);
          code.set('');
        }
      }}>
      <LiveInput
        type="text"
        aria-label="Sign-in code from the browser"
        placeholder={
          onlyWay || short
            ? 'Paste the code here'
            : 'Browser shows a code? Paste it here'
        }
        className={small ? 'text-xs' : undefined}
        text={code}
        autoFocus={onlyWay}
      />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className={cn('shrink-0', small && 'px-1.5 text-[11px]')}
        disabled={!filled}>
        Submit
      </Button>
    </form>
  );
}
