import { writeClipboard } from '../clipboard';
import { useFlash } from './use-flash';
import { useLatestCallback } from './use-latest-callback';

/** Copying from a menu, which closes on its press: `note` says beside the menu, for a moment, whether it worked. */
export function useCopiedNote(): {
  copy: (text: string, what: string) => void;
  note: React.JSX.Element | null;
} {
  const { flash, show } = useFlash<string>();
  const copy = useLatestCallback(
    (text: string, what: string): void => {
      writeClipboard(text).then(
        () => show(`${what} copied`),
        () => show(`${what} not copied`),
      );
    },
    [show],
  );
  return { copy, note: flash === null ? null : <CopiedNote text={flash} /> };
}

export function CopiedNote({ text }: { text: string }): React.JSX.Element {
  return (
    <span
      role="status"
      data-slot="copied-note"
      className="shrink-0 text-[12px] font-normal whitespace-nowrap text-muted-foreground max-sm:text-[13px]">
      {text}
    </span>
  );
}
