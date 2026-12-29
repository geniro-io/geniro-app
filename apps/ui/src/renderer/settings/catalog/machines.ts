import { defineSettings } from '../settings-catalog';

export const MACHINES_HELP = [
  'A machine here is a Linux computer of yours where Geniro runs as a service, so its agents go on while this Mac sleeps. One command puts it there and prints a line; pasted here, it lets this Mac in once, and from then on the Mac has a key of its own for that machine, kept in your Keychain. Remove takes it back.',
  'Open window shows that machine in a window of its own. Its chats, settings and sign-ins live there, apart from the ones on this Mac.',
];

export const MACHINES_SETTINGS = defineSettings('machines', {
  machines: {
    label: 'Your machines',
    words: 'machine remote work server linux ssh add open rename line connect',
    help: MACHINES_HELP.join('\n\n'),
  },
});
