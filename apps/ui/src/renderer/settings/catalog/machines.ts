import { defineSettings } from '../settings-catalog';

export const MACHINES_SETTINGS = defineSettings('machines', {
  machines: {
    label: 'Machines',
    description: 'Geniro on Linux machines of your own, opened over SSH.',
    hint: 'A machine here is a Linux computer of yours where Geniro runs as a service, so its agents go on while this Mac sleeps. This Mac reaches it with your own ssh command: the keys and the ssh settings stay where they are, and Geniro keeps only the name and the address.\n\nOpen shows that machine in a window of its own. Its chats, settings and sign-ins live there, apart from the ones on this Mac.',
  },
});
