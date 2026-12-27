import { Zap } from 'lucide-react';
import { useRef, useState } from 'react';

import type { FastAction } from '../../shared/contracts';
import { Button } from '../components/ui/button';
import { Menu, type MenuGroup } from '../components/ui/menu';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

const MANAGE = 'manage';

/**
 * The thread composer's fast-actions button, beside the paperclip while the
 * composer is idle. A press opens the user's actions as a menu; choosing one
 * writes its description into the message box, as the new-chat chips do
 * (`FastActionBar`), and sends nothing.
 */
export function FastActionsButton({
  actions,
  onPress,
  onManage,
}: {
  actions: readonly FastAction[];
  onPress: (action: FastAction) => void;
  /** Open the screen where they are edited, or undefined where there is none. */
  onManage?: () => void;
}): React.JSX.Element | null {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (actions.length === 0 && onManage === undefined) {
    return null;
  }
  const groups: MenuGroup[] = [
    ...(actions.length === 0
      ? []
      : [
          {
            items: actions.map((action) => ({
              value: action.id,
              label: action.name,
              subLabel: action.description,
            })),
          },
        ]),
    ...(onManage === undefined
      ? []
      : [{ items: [{ value: MANAGE, label: 'Manage saved prompts…' }] }]),
  ];
  return (
    <span className="relative inline-flex shrink-0 max-sm:mx-[6px]">
      <Button
        ref={trigger}
        type="button"
        variant="ghost"
        size="icon"
        title="Saved prompts"
        aria-label="Saved prompts"
        aria-haspopup="menu"
        aria-expanded={open}
        data-slot="fast-actions-button"
        className={cn(
          'rounded-full text-muted-foreground',
          PHONE_TOUCH_REACH_CLASS,
        )}
        onClick={() => setOpen((was) => !was)}>
        <Zap aria-hidden="true" className="size-4" />
      </Button>
      <Menu
        open={open}
        groups={groups}
        side="top"
        align="start"
        triggerRef={trigger}
        onSelect={(value) => {
          setOpen(false);
          if (value === MANAGE) {
            onManage?.();
            return;
          }
          const picked = actions.find((action) => action.id === value);
          if (picked !== undefined) {
            onPress(picked);
          }
        }}
        onClose={() => setOpen(false)}
      />
    </span>
  );
}
