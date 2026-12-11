import { Paperclip } from 'lucide-react';

import { useCardLayout } from '../components/transcript-card';
import { buttonVariants } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';

const ATTACH_LABEL = 'Attach files or images';

/**
 * The composer's paperclip: the browser's own file picker, drawn as a button.
 *
 * A `<input type="file">` rather than the Mac's native dialog over IPC, because
 * it is the one picker that works in BOTH places this composer runs — the
 * Electron window, where a picked `File` still resolves to its path
 * (`GeniroApi.filePath`), and a phone's browser over the LAN gateway, where the
 * native dialog belongs to the Mac and is refused.
 *
 * The input itself lies over the icon, so a press lands on it directly: a mobile
 * browser may ignore a scripted `click()` on a file input.
 *
 * What happens to the files is the caller's (`useFileAttach`); this only picks.
 * In a gallery card on a phone it takes the touch size.
 */
export function AttachFilesButton({
  onFiles,
  disabled = false,
  accept,
  label = ATTACH_LABEL,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  accept?: string;
  label?: string;
}): React.JSX.Element {
  const gallery = useCardLayout() === 'gallery';
  // Stable, so a redraw of the composer leaves the input's props unchanged and
  // React does not write the input again.
  const pick = useLatestCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void => {
      const picked = [...(event.target.files ?? [])];
      // Cleared so picking the SAME file again still fires `change`.
      event.target.value = '';
      if (picked.length > 0) {
        onFiles(picked);
      }
    },
    [],
  );
  return (
    <span
      data-slot="composer-attach"
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'icon' }),
        'relative shrink-0 overflow-hidden rounded-full text-muted-foreground has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring has-[:focus-visible]:outline-solid',
        gallery && 'max-sm:size-[44px]',
      )}>
      <Paperclip className="size-4" aria-hidden />
      <input
        type="file"
        multiple
        data-slot="composer-attach-input"
        className="absolute inset-0 size-full cursor-pointer opacity-0 outline-none"
        aria-label={label}
        title={label}
        accept={accept}
        disabled={disabled}
        onChange={pick}
      />
    </span>
  );
}
