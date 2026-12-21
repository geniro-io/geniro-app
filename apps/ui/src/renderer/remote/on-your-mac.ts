import { isRemoteRuntime } from './remote-session';

/** What a control says where it is greyed because the dialog it opens is the Mac's. */
export const ON_YOUR_MAC = 'On your Mac';

/** The line under a path field whose Browse button is greyed on a paired phone. */
export const BROWSE_ON_YOUR_MAC = 'Type the path — Browse is on your Mac.';

/**
 * The fields that grey a menu row opening one of the Mac's own dialogs: a paired
 * phone cannot open it, so the row stays in the list, saying where it works.
 * None on the Mac itself.
 */
export function macDialogRow(): { disabled?: true; hint?: string } {
  return isRemoteRuntime() ? { disabled: true, hint: ON_YOUR_MAC } : {};
}
