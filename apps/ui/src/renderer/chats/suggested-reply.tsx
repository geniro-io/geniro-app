import { primaryKeys } from '../../shared/shortcuts';
import { hasEscapeLayerAbove } from '../components/ui/escape-layers';
import { swallowHeldKey } from '../components/ui/held-key';
import { Kbd } from '../components/ui/kbd';
import { cn } from '../components/ui/utils';
import { useTouchDevice } from '../components/use-touch-device';
import {
  isComposerSendKey,
  isComposerStopKey,
  isSuggestionKey,
} from './composer-keys';

/** The user's likely next message, drawn in an empty message field until they take it or write their own. */
export interface SuggestedReply {
  text: string;
  /** Puts the text in the field. Sends nothing. */
  take: () => void;
  dismiss: () => void;
  /** Told once the text is drawn; null while nobody looks at this window. */
  onShown: (() => void) | null;
}

/**
 * What a key does in an empty field that shows a suggestion; true once it is
 * taken. A key held on from the press that took, hid or met the suggestion goes
 * no further: Enter would send and Escape would stop the agent.
 */
export function takeSuggestionKey(
  event: React.KeyboardEvent<HTMLTextAreaElement>,
  suggestion: SuggestedReply,
): boolean {
  if (isSuggestionKey(event)) {
    event.preventDefault();
    swallowHeldKey();
    suggestion.take();
    return true;
  }
  if (isComposerSendKey(event)) {
    event.preventDefault();
    swallowHeldKey();
    return true;
  }
  if (isComposerStopKey(event) && !hasEscapeLayerAbove(event.currentTarget)) {
    event.preventDefault();
    if (!event.repeat) {
      swallowHeldKey();
      suggestion.dismiss();
    }
    return true;
  }
  return false;
}

/**
 * The grey text over an empty field, at the field's own font and line, with the
 * press that takes it. Drawn over the field and never as its placeholder, which
 * would grow the field and cannot be cut at two lines.
 */
export function SuggestedReplyLayer({
  text,
  describedById,
  oneLine,
  onUse,
}: {
  text: string;
  describedById: string;
  oneLine: boolean;
  onUse: () => void;
}): React.JSX.Element {
  const touch = useTouchDevice();
  const key = primaryKeys('accept-suggestion');
  return (
    <div
      data-slot="suggested-reply"
      className={cn(
        'pointer-events-none absolute inset-0 flex animate-[fade-in_120ms_var(--motion-ease)] items-start gap-[8px] text-[14px]/[21px] text-muted-foreground motion-reduce:animate-none max-sm:text-[16px]',
        oneLine && 'max-sm:pl-[6px] sm:leading-[24px]',
      )}>
      <span
        aria-hidden="true"
        className={cn(
          'min-w-0 [overflow-wrap:anywhere]',
          oneLine ? 'line-clamp-1' : 'line-clamp-2',
          touch && 'flex-1',
        )}>
        {text}
      </span>
      <span
        className={cn(
          'flex h-[21px] shrink-0 items-center',
          oneLine && 'sm:h-[24px]',
        )}>
        <button
          type="button"
          tabIndex={touch ? undefined : -1}
          aria-label="Use the suggested reply"
          className={cn(
            'group/use pointer-events-auto relative flex cursor-pointer items-center rounded-[5px] outline-none focus-outline',
            touch &&
              cn(
                'rounded-[8px] bg-accent px-[12px] text-[14px] font-medium text-foreground after:absolute after:-inset-x-[4px]',
                oneLine
                  ? 'h-[24px] after:-top-[8px] after:bottom-0'
                  : 'h-[30px] after:-inset-y-[5px]',
              ),
          )}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onUse}>
          {touch ? (
            'Use'
          ) : (
            <Kbd
              variant="tone"
              className="h-[24px] cursor-pointer transition-colors duration-fast ease-standard group-hover/use:text-foreground">
              {key}
            </Kbd>
          )}
        </button>
      </span>
      <span id={describedById} className="sr-only">
        {`Suggested reply: ${text}. Press ${touch ? 'Use' : key} to use it.`}
      </span>
    </div>
  );
}
