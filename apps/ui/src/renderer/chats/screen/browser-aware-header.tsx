import { BROWSER_PANE_OPEN_KEY } from '../browser/browser-pane-store';
import { ChatHeader } from '../chat-header';
import { type HeaderActionProps, HeaderActionsFoot } from '../header-actions';
import { useThreadFlag } from '../thread-ui-memory';

/** The chat header with the browser pane's toggle, which reads the open thread's flag. */
export function BrowserAwareHeader({
  browserEnabled,
  ...header
}: React.ComponentProps<typeof ChatHeader> & {
  browserEnabled: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(BROWSER_PANE_OPEN_KEY, false);
  return (
    <ChatHeader
      {...header}
      browserOpen={open}
      onToggleBrowser={browserEnabled ? () => setOpen(!open) : undefined}
    />
  );
}

/** The chat's actions at the foot of a phone's Details, the browser's among them. */
export function BrowserAwareActions({
  browserEnabled,
  onLeave,
  ...actions
}: HeaderActionProps & {
  browserEnabled: boolean;
  /** Closes the Details, which the browser opens in place of. */
  onLeave: () => void;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(BROWSER_PANE_OPEN_KEY, false);
  return (
    <HeaderActionsFoot
      {...actions}
      browserOpen={open}
      onToggleBrowser={
        browserEnabled
          ? () => {
              onLeave();
              setOpen(!open);
            }
          : undefined
      }
    />
  );
}
