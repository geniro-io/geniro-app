import { defineSettings } from '../settings-catalog';

export const REMOTE_ACCESS_SETTINGS = defineSettings('remote-access', {
  remoteAccess: {
    label: 'Remote access',
    description: 'Use Geniro from your phone on the same Wi-Fi, after pairing.',
    hint: 'Turn this on to use Geniro from your phone while this Mac is running. The Mac serves the app to devices on the same Wi-Fi, and a device has to pair first with a code shown here. Nothing goes through a Geniro server.\n\nOn: this Mac listens for devices on your network and shows a link, a QR code and a pairing code below. Off: nothing is listening, and every paired device stops working until you turn it back on. Turning it off also closes a public address.',
  },
  pairingCode: {
    label: 'Pairing code',
    hint: 'Type this 6-digit code on the new device when it asks. The code changes by itself every few minutes and after each device pairs, so an old code cannot be reused. New code gives you a fresh one at once, for example if you showed the code to someone by mistake.',
  },
  accessKeys: {
    label: 'Access keys',
    description: 'Let your own programs and scripts use chats here.',
    hint: 'A program with a key can use the chats of this Geniro over HTTP, from JavaScript or with the geniro command. Read lets it see every chat. Run chats also lets it start chats, write to them and answer the agent, so it can run commands on this Mac through your agents.\n\nThe address works on this Mac only: not on your network and not through a public address. Revoke a key and it stops working at once; the chats it started stay.',
  },
  internetAddress: {
    label: 'Internet address',
    hint: 'Runs a tunnel client on this Mac (cloudflared, else ngrok) and forwards a public address to it. Anyone with the link reaches the pairing screen, so the 6-digit code becomes the only thing in front of your agents.\n\nPressing Get an address starts the tunnel program (cloudflared, else ngrok) and shows a public link once it connects. Anyone who gets that link sees the pairing screen, so keep the pairing code private. The link may change each time it opens (cloudflared always gives a new one), and Close address shuts it down; Cancel stops a connection that is still starting.',
  },
});

/** What the switch's current state means, under the catalog line. */
export const REMOTE_ACCESS_STATE_LINE = {
  on: 'This Mac listens for devices on your network.',
  off: 'Off, the port is never opened at all.',
  offFromPhone: 'Off. Turn it on again in Geniro on your Mac.',
} as const;
