import { defineSettings } from '../settings-catalog';

export const MACHINES_HELP = [
  'A machine here is a Linux computer of yours where Geniro runs as a service, so its agents go on while this Mac sleeps. One command puts it there and prints a line; pasted here, it lets this Mac in once, and from then on the Mac has a key of its own for that machine, kept in your Keychain. Remove takes it back.',
  'The machine then sets itself up: the agent apps of this Mac, your git name and time zone, and the sign-ins. Claude and Codex are signed in to once for every machine, GitHub by the sign-in of gh here, Cursor and Grok on each machine.',
  'Open window shows that machine in a window of its own. Its chats, settings and sign-ins live there, apart from the ones on this Mac.',
];

export const MACHINES_SETTINGS = defineSettings('machines', {
  machines: {
    label: 'Your machines',
    words:
      'machine remote work server linux ssh add open rename line connect sign in setup',
    help: MACHINES_HELP.join('\n\n'),
  },
  files: {
    label: 'Settings files that go along',
    words: 'env secrets keys files project copy machine worktreeinclude',
    help: 'A chat on a machine works on a copy of the project’s folder. Files git does not hold, such as .env and what .worktreeinclude names, are copied only for the projects switched on here. Geniro asks before the first chat of a project.',
  },
});
