import { defineSettings } from '../settings-catalog';

export const REMOTE_ACCESS_SETTINGS = defineSettings('remote-access', {
  remoteAccess: {
    label: 'Use Geniro from your phone',
    words: 'phone access remote access wi-fi lan tablet',
    why: 'Turn this on to use Geniro from your phone while this Mac is running. The Mac serves the app to devices on the same Wi-Fi, and a device has to pair first, by scanning the code or typing the number shown in Settings. Nothing goes through a Geniro server.\n\nOff: nothing is listening, and every paired device stops working until you turn it back on. Turning it off also closes the link outside your Wi-Fi.',
  },
  pairingCode: {
    label: 'Pair a phone',
    words: 'pairing code new code qr open on a device address link',
  },
  internetAddress: {
    label: 'Link outside your Wi-Fi',
    words:
      'public address internet address get an address tunnel cloudflared ngrok from anywhere',
    help: 'Geniro starts a tunnel program you have on this Mac and shows the public link it gives. It starts cloudflared first, which needs no account. If Cloudflare fails or has no working link after about 25 seconds and ngrok is installed, Geniro starts ngrok too and keeps whichever link answers first. ngrok uses your ngrok account, may show a warning page before Geniro, and its link may contain your public IP address.\n\nThe link works from any network, on mobile data too, until you close it, and it may be a new one each time.\n\nAnyone who has or finds the link reaches only the pairing screen and still needs the 6-digit number. The code to scan signs in one phone without it and then stops working, so keep both to yourself.',
  },
  devices: {
    label: 'Paired devices',
    words: 'revoke remove old unused device phone tablet',
  },
});

/** What the switch means as it stands. */
export const REMOTE_ACCESS_STATE_LINE = {
  on: 'On the same Wi-Fi, after pairing.',
  off: 'Off: nothing listens on your network.',
  onHere: 'Turning it off disconnects this device.',
  offFromPhone: 'Off. Turn it on again in Geniro on your Mac.',
} as const;
