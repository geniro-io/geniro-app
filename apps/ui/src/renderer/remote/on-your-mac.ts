import { serverName } from './host-name';
import { isRemoteRuntime } from './remote-session';

/** What a control says where it is greyed because the dialog it opens is the Mac's. */
export const ON_YOUR_MAC =
  serverName() === null ? 'On your Mac' : 'Needs a Mac';

/** Where a setting only a Mac has is set up, inside a sentence. */
export const IN_GENIRO_ON_YOUR_MAC =
  serverName() === null ? 'in Geniro on your Mac' : 'in Geniro on a Mac';

export const BROWSER_ON_YOUR_MAC =
  serverName() === null
    ? 'The browser runs on your Mac'
    : 'The browser needs Geniro on a Mac';

/** Why a call to one of the Mac's own dialogs was refused, as the end of a sentence. */
export const ONLY_ON_YOUR_MAC =
  serverName() === null
    ? 'that can only be done on your Mac.'
    : 'that needs Geniro with a window, on a Mac.';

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

/**
 * Whether a folder can be chosen only on the Mac. Not on the page of a machine
 * without a window: it asks for the path itself (`folder-prompt.ts`).
 */
export function foldersOnTheMac(): boolean {
  return isRemoteRuntime() && serverName() === null;
}

/** {@link macDialogRow} for a row that opens the folder dialog alone. */
export function folderDialogRow(): { disabled?: true; hint?: string } {
  return foldersOnTheMac() ? macDialogRow() : {};
}
