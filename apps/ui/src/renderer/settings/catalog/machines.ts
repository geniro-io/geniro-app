import { defineSettings } from '../settings-catalog';

export const MACHINES_HELP = [
  'A machine here is a Linux computer of yours where Geniro runs as a service, so its agents go on while this Mac sleeps. This Mac reaches it with your own ssh command: the keys and the ssh settings stay where they are, and Geniro keeps only the name and the address.',
  'Open shows that machine in a window of its own. Its chats, settings and sign-ins live there, apart from the ones on this Mac.',
];

export const MACHINES_SETTINGS = defineSettings('machines', {
  machines: {
    label: 'Your machines',
    words: 'machine remote work server linux ssh add open',
    help: MACHINES_HELP.join('\n\n'),
  },
});
