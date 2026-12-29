import { Button } from '../../components/ui/button';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../../components/ui/touch-reach';

/** Why the chat list shows no chat, and the press that takes the narrowing off. */
export function EmptyChatList({
  message,
  reset,
}: {
  message: string;
  reset: { label: string; onPress: () => void } | null;
}): React.JSX.Element {
  return (
    <li
      data-slot="empty-chat-list"
      className="flex flex-col items-start gap-[6px] px-[16px] py-[8px] text-[13px] text-muted-foreground">
      <span>{message}</span>
      {reset === null ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={PHONE_TOUCH_REACH_TALL_CLASS}
          onClick={reset.onPress}>
          {reset.label}
        </Button>
      )}
    </li>
  );
}
