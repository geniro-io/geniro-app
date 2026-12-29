import { defineSettings } from '../settings-catalog';

export const ACCESS_KEYS_HELP = [
  'A program with a key can use the chats of this Geniro over HTTP, from JavaScript or with the geniro command. Read lets it see every chat. Run chats also lets it start chats, write to them and answer the agent, so it can run commands on this Mac through your agents.',
  'Revoke a key and it stops working at once; the chats it started stay.',
];

export const ACCESS_KEYS_SETTINGS = defineSettings('access-keys', {
  keys: {
    label: 'Your keys',
    words: 'access key api token script program javascript http revoke',
    help: ACCESS_KEYS_HELP.join('\n\n'),
  },
  address: {
    label: 'Address on this Mac',
    description: 'Only programs on this Mac reach it.',
    words: 'access keys api url port http',
  },
  command: {
    label: 'The geniro command',
    description: 'Add this line to ~/.zshrc to use it in a terminal.',
    words: 'access keys console cli terminal path',
  },
});
