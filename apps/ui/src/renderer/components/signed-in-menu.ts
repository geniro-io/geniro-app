import type { MenuItem } from './ui/menu';

export const SIGN_IN_AGAIN = 'sign-in-again';
export const SIGN_OUT = 'sign-out';

/**
 * The ⋯ menu items of a signed-in profile: Sign in again — the CLI's own
 * sign-in, run over the account it holds, to switch it or renew it — then Sign
 * out. Both wait while another sign-in owns the card, since a second browser
 * challenge invalidates the first.
 */
export function signedInMenu({
  name,
  busy,
  canSignIn,
  canSignOut,
}: {
  name: string;
  busy: boolean;
  canSignIn: boolean;
  canSignOut: boolean;
}): MenuItem[] {
  return [
    ...(canSignIn
      ? [
          {
            value: SIGN_IN_AGAIN,
            label: 'Sign in again',
            title: `Opens ${name}'s sign-in in your browser for this profile, to switch it to another account or renew its login.`,
            disabled: busy,
          },
        ]
      : []),
    ...(canSignOut
      ? [{ value: SIGN_OUT, label: 'Sign out', disabled: busy }]
      : []),
  ];
}
