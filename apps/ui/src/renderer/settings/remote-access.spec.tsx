// @vitest-environment jsdom
import * as QRCode from 'qrcode';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import { type RemoteAccessState, TUNNEL_OFF } from '../../shared/remote';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import type * as hostNameModule from '../remote/host-name';
import type * as remoteSessionModule from '../remote/remote-session';
import { REMOTE_ACCESS_SETTINGS } from './catalog/remote-access';
import {
  REMOTE_ACCESS_ANSWER_MS,
  REMOTE_ACCESS_POLL_MS,
  REMOTE_ACCESS_POLL_WINDOW_MS,
  RemoteAccess,
} from './remote-access';

const page = vi.hoisted(() => ({
  guest: false,
  server: null as string | null,
}));
vi.mock('../remote/host-name', async (importOriginal) => ({
  ...(await importOriginal<typeof hostNameModule>()),
  serverName: () => page.server,
}));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteSessionModule>()),
  isGuestDevice: () => page.guest,
}));

/**
 * The same `d` attribute `QrCode` would draw for `value` — built straight
 * from the library's own module matrix, exactly as the component does, so
 * this pins WHICH url is encoded rather than merely that some symbol is.
 */
function qrPathFor(value: string): string {
  const modules = QRCode.create(value, { errorCorrectionLevel: 'M' }).modules;
  let d = '';
  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (modules.get(row, col)) {
        d += `M${col},${row}h1v1h-1z`;
      }
    }
  }
  return d;
}

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = 'q'.repeat(22);

const OFF: RemoteAccessState = {
  enabled: false,
  listening: false,
  port: null,
  hostUrl: null,
  addressUrl: null,
  pairingCode: null,
  pairingKey: null,
  pairingCodeExpiresAt: null,
  devices: [],
  unavailableReason: null,
  tunnel: TUNNEL_OFF,
};

const NOT_LISTENING: RemoteAccessState = {
  ...OFF,
  enabled: true,
  unavailableReason: 'Port 47616 is already in use and no fallback was free.',
};

const LISTENING: RemoteAccessState = {
  enabled: true,
  listening: true,
  port: 47616,
  hostUrl: 'http://geniro-mac.local:47616',
  addressUrl: 'http://192.168.1.42:47616',
  pairingCode: '482917',
  pairingKey: KEY,
  // Ahead of the clock, as main always answers — it mints a fresh code on any
  // read past the expiry — so the page's expiry re-read is not due mid-test.
  pairingCodeExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
  devices: [
    {
      id: 'device-1',
      label: 'iPhone — Safari',
      pairedAt: '2026-09-20T12:00:00.000Z',
      lastSeenAt: '2026-09-21T11:00:00.000Z',
    },
  ],
  unavailableReason: null,
  tunnel: TUNNEL_OFF,
};

const geniro = {
  getRemoteAccess: vi.fn(),
  updateSettings: vi.fn(),
  regenerateRemotePairingCode: vi.fn(),
  revokeRemoteDevice: vi.fn(),
  removeOldRemoteDevices: vi.fn(),
  startRemoteTunnel: vi.fn(),
  stopRemoteTunnel: vi.fn(),
};

let container: HTMLDivElement;
let root: Root | null;

async function mount({
  remote = false,
  onTurnedOff,
}: { remote?: boolean; onTurnedOff?: () => void } = {}): Promise<void> {
  container = document.createElement('div');
  document.body.appendChild(container);
  const mountedRoot = createRoot(container);
  root = mountedRoot;
  await act(async () => {
    mountedRoot.render(
      <RemoteAccess remote={remote} onTurnedOff={onTurnedOff} />,
    );
  });
}

beforeEach(() => {
  geniro.getRemoteAccess.mockReset().mockResolvedValue(OFF);
  geniro.updateSettings.mockReset().mockResolvedValue({});
  geniro.regenerateRemotePairingCode.mockReset().mockResolvedValue(LISTENING);
  geniro.revokeRemoteDevice.mockReset().mockResolvedValue(LISTENING);
  geniro.startRemoteTunnel.mockReset().mockResolvedValue(LISTENING);
  geniro.stopRemoteTunnel.mockReset().mockResolvedValue(LISTENING);
  window.geniro = createPreloadStub(geniro);
});

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount());
  }
  container.remove();
});

describe('RemoteAccess', () => {
  it('shows a failed first read with Retry', async () => {
    geniro.getRemoteAccess
      .mockRejectedValueOnce(new Error('gateway down'))
      .mockResolvedValue(OFF);
    await mount();

    expect(container.querySelector('[data-slot="load-failed"]')).not.toBeNull();
    await act(async () => {
      [...container.querySelectorAll('button')]
        .find((b) => b.textContent === 'Retry')
        ?.click();
    });
    await act(async () => undefined);

    expect(container.querySelector('#settings-remote-access')).not.toBeNull();
  });

  it('explains an on-but-not-listening state with the daemon-given reason', async () => {
    geniro.getRemoteAccess.mockResolvedValue(NOT_LISTENING);
    await mount();
    expect(container.textContent).toContain(
      'Port 47616 is already in use and no fallback was free.',
    );
    // Still nothing to copy or scan — there is no link to show.
    expect(container.textContent).not.toContain('Pair a phone');
  });

  it('shows both links, the QR for the primary one, the code and its devices once listening', async () => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await mount();
    expect(container.textContent).toContain('geniro-mac.local:47616');
    expect(container.textContent).toContain('192.168.1.42:47616');
    // The QR is labelled with a fixed instruction rather than the URL, so the
    // encoded VALUE is what pins which link it is — the primary (.local) one,
    // never the fallback.
    const qr = container.querySelector('svg[role="img"]')!;
    expect(qr.getAttribute('aria-label')).toBe(
      'Scan to open Geniro on your phone',
    );
    const primaryPath = qrPathFor(`http://geniro-mac.local:47616/#pair=${KEY}`);
    const fallbackPath = qrPathFor(`http://192.168.1.42:47616/#pair=${KEY}`);
    expect(qr.querySelector('path')!.getAttribute('d')).toBe(primaryPath);
    expect(qr.querySelector('path')!.getAttribute('d')).not.toBe(fallbackPath);
    expect(container.textContent).toContain('482 917');
    expect(container.textContent).toContain('iPhone — Safari');
    expect(container.textContent).toContain('Pair a phone');
  });

  it('lists the first five paired devices and the rest behind Show all', async () => {
    const [device] = LISTENING.devices;
    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      devices: Array.from({ length: 7 }, (_, index) => ({
        ...device!,
        id: `device-${index}`,
        label: `Phone ${index}`,
      })),
    });
    await mount();
    const labels = (): string[] =>
      [...container.querySelectorAll('li')]
        .map((row) => row.textContent ?? '')
        .filter((text) => text.includes('Phone '));
    expect(labels()).toHaveLength(5);

    const toggle = container.querySelector(
      '[data-slot="show-all"]',
    ) as HTMLButtonElement;
    expect(toggle.textContent).toBe('Show all 7 devices');
    await act(async () => toggle.click());

    expect(labels()).toHaveLength(7);
    expect(toggle.textContent).toBe('Show fewer');
  });

  it('flips the switch, persists it and re-reads the whole state', async () => {
    geniro.getRemoteAccess
      .mockResolvedValueOnce(OFF)
      .mockResolvedValueOnce(LISTENING);
    await mount();
    const toggle = container.querySelector(
      '#settings-remote-access',
    ) as HTMLButtonElement;
    await act(async () => {
      toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(geniro.updateSettings).toHaveBeenCalledWith({
      remoteAccessEnabled: true,
    });
    // Re-fetched rather than assumed on: enabling the setting does not by
    // itself mean the gateway bound its port.
    expect(geniro.getRemoteAccess).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('482 917');
  });

  it('rolls the switch back when the write is refused', async () => {
    geniro.getRemoteAccess.mockResolvedValue(OFF);
    geniro.updateSettings.mockRejectedValue(new Error('refused'));
    await mount();
    const toggle = container.querySelector(
      '#settings-remote-access',
    ) as HTMLButtonElement;
    await act(async () => {
      toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(container.textContent).toContain('refused');
  });

  it('regenerates the pairing code and redraws from the reply', async () => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    geniro.regenerateRemotePairingCode.mockResolvedValue({
      ...LISTENING,
      pairingCode: '110033',
    });
    await mount();
    const regenerate = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('New number'),
    )!;
    await act(async () => {
      regenerate.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(geniro.regenerateRemotePairingCode).toHaveBeenCalled();
    expect(container.textContent).toContain('110 033');
    expect(container.textContent).not.toContain('482 917');
  });

  // A paired device is never sent the code (`redactRemoteAccessForRemote`),
  // so its reply to Regenerate is indistinguishable from the state before the
  // press. Reported from a phone as "nothing happens".
  it('on a paired device, says where the number is instead of "No number yet"', async () => {
    const REDACTED = {
      ...LISTENING,
      pairingCode: null,
      pairingKey: null,
      pairingCodeExpiresAt: null,
    };
    geniro.getRemoteAccess.mockResolvedValue(REDACTED);
    geniro.regenerateRemotePairingCode.mockResolvedValue(REDACTED);
    await mount({ remote: true });
    expect(container.textContent).not.toContain('No number yet');
    expect(
      container.querySelector('[data-slot="pairing-code-elsewhere"]')
        ?.textContent,
    ).toBe('Its number is in Geniro on your Mac.');

    const regenerate = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('New number'),
    )!;
    await act(async () => {
      regenerate.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await Promise.resolve();
    });
    expect(geniro.regenerateRemotePairingCode).toHaveBeenCalled();
    expect(
      container.querySelector('[data-slot="pairing-code-elsewhere"]')
        ?.textContent,
    ).toBe('The new number is on your Mac’s screen.');
  });

  it('shows a server’s owner the code to type on a phone', async () => {
    page.server = 'box';
    onTestFinished(() => {
      page.server = null;
    });
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await mount({ remote: true });

    expect(container.textContent).toContain('482 917');
    expect(container.textContent).not.toContain('Run geniro pair');
    // A server listens on its loopback alone, so these would open nothing.
    expect(container.textContent).not.toContain('192.168.1.42');
    expect(container.textContent).not.toContain('Link outside your Wi-Fi');
  });

  it('gives a paired phone no press that would end the owner’s session', async () => {
    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      devices: [
        ...LISTENING.devices,
        { ...LISTENING.devices[0]!, id: 'o', label: 'Ann’s Mac', owner: true },
      ],
    });
    page.guest = true;
    onTestFinished(() => {
      page.guest = false;
    });
    await mount({ remote: true });

    expect(container.textContent).toContain('Ann’s Mac');
    expect(
      [...container.querySelectorAll('button[aria-label^="Remove"]')].map(
        (button) => button.getAttribute('aria-label'),
      ),
    ).toHaveLength(1);
  });

  it('on the desktop, an absent number still reads "No number yet"', async () => {
    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      pairingCode: null,
      pairingKey: null,
      pairingCodeExpiresAt: null,
    });
    await mount();
    expect(container.textContent).toContain('No number yet');
    expect(
      container.querySelector('[data-slot="pairing-code-elsewhere"]'),
    ).toBeNull();
  });

  it('asks before removing a device, then revokes the pressed one by its id and redraws the list', async () => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    geniro.revokeRemoteDevice.mockResolvedValue({ ...LISTENING, devices: [] });
    await mount();
    const remove = container.querySelector(
      'button[aria-label="Remove iPhone — Safari"]',
    ) as HTMLButtonElement;
    await act(async () => remove.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'Remove iPhone — Safari?',
    );
    expect(geniro.revokeRemoteDevice).not.toHaveBeenCalled();
    await act(async () =>
      [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[role="dialog"] button',
        ),
      ]
        .find((button) => button.textContent?.trim() === 'Remove')!
        .click(),
    );
    expect(geniro.revokeRemoteDevice).toHaveBeenCalledWith('device-1');
    expect(container.textContent).toContain('No device has paired yet');
  });

  it('keeps the device when the question to remove it is cancelled', async () => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await mount();
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Remove iPhone — Safari"]',
        )!
        .click(),
    );
    await act(async () =>
      [
        ...document.querySelectorAll<HTMLButtonElement>(
          '[role="dialog"] button',
        ),
      ]
        .find((button) => button.textContent?.trim() === 'Cancel')!
        .click(),
    );

    expect(geniro.revokeRemoteDevice).not.toHaveBeenCalled();
    expect(container.textContent).toContain('iPhone — Safari');
  });
});

describe('RemoteAccess — the paired devices', () => {
  // The gateway keeps the first 120 characters of what the browser calls itself.
  const BROWSERS: readonly (readonly [string, string])[] = [
    [
      'iPhone',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    ],
    [
      'iPad',
      'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    ],
    [
      'Android phone',
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    ],
    [
      'Android tablet',
      'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ],
    [
      'Mac',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    ],
    [
      'Windows PC',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ],
    [
      'Device',
      'Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15',
    ],
    ['Living room tablet', 'Living room tablet'],
  ];
  const devicesOf = (labels: readonly string[]): RemoteAccessState => ({
    ...LISTENING,
    devices: labels.map((label, index) => ({
      ...LISTENING.devices[0]!,
      id: `device-${index}`,
      label: label.slice(0, 120),
    })),
  });
  const rows = (): HTMLElement[] => [
    ...container.querySelectorAll<HTMLElement>(
      '[data-slot="remote-device-row"]',
    ),
  ];

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(BROWSERS)('names a device in words: %s', async (word, label) => {
    geniro.getRemoteAccess.mockResolvedValue(devicesOf([label]));
    await mount();

    const [row] = rows();
    expect(row!.querySelector('button')!.getAttribute('aria-label')).toBe(
      `Remove ${word}`,
    );
    expect(row!.textContent).not.toContain('Mozilla');
  });

  it('marks the device the page is open on as This device, and never shows it the number', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ paired: true, deviceId: 'device-1' }),
        }),
      ),
    );
    geniro.getRemoteAccess.mockResolvedValue(
      devicesOf(['Living room tablet', 'Kitchen phone']),
    );
    await mount({ remote: true });
    await act(async () => undefined);

    expect(rows()[1]!.textContent).toContain('This device');
    expect(rows()[0]!.textContent).not.toContain('This device');
    expect(container.textContent).not.toContain('482 917');
    expect(container.textContent).not.toContain('482917');
    expect(container.querySelector('svg[role="img"]')).toBeNull();
  });
});

describe('RemoteAccess — the old devices', () => {
  const DAY_MS = 24 * 60 * 60_000;
  const used = (id: string, days: number) => ({
    id,
    label: `Phone ${id}`,
    pairedAt: new Date(Date.now() - 30 * DAY_MS).toISOString(),
    lastSeenAt: new Date(Date.now() - days * DAY_MS).toISOString(),
  });
  const WITH_OLD: RemoteAccessState = {
    ...LISTENING,
    devices: [used('a', 1), used('b', 8), used('c', 20)],
  };
  const removeOld = (): HTMLButtonElement | undefined =>
    [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Remove old…',
    );

  it('lists what was not used for a week, and removes exactly that once confirmed', async () => {
    geniro.getRemoteAccess.mockResolvedValue(WITH_OLD);
    geniro.removeOldRemoteDevices.mockResolvedValue({
      ...LISTENING,
      devices: [used('a', 1)],
    });
    await mount();
    await act(async () => removeOld()!.click());

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Phone b');
    expect(dialog.textContent).toContain('Phone c');
    expect(dialog.textContent).not.toContain('Phone a');
    expect(geniro.removeOldRemoteDevices).not.toHaveBeenCalled();
    await act(async () =>
      [...dialog.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === 'Remove')!
        .click(),
    );

    expect(geniro.removeOldRemoteDevices).toHaveBeenCalledWith(['b', 'c']);
    expect(removeOld()).toBeUndefined();
  });

  it('takes the question back when another device turns old under it', async () => {
    geniro.getRemoteAccess.mockResolvedValue(WITH_OLD);
    await mount();
    await act(async () => removeOld()!.click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      devices: [...WITH_OLD.devices, used('d', 7)],
    });
    await act(async () => window.dispatchEvent(new Event('focus')));

    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')).toBeNull(),
    );
    expect(geniro.removeOldRemoteDevices).not.toHaveBeenCalled();
  });

  it('is offered to a server’s owner, whose own session is never old', async () => {
    const mac = {
      ...used('mac', 30),
      label: 'Ann’s Mac',
      owner: true as const,
    };
    geniro.getRemoteAccess.mockResolvedValue({
      ...WITH_OLD,
      devices: [...WITH_OLD.devices, mac],
    });
    await mount({ remote: true });
    await act(async () => removeOld()!.click());

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Phone b');
    expect(dialog.textContent).not.toContain('Ann’s Mac');
  });

  it('is not offered on a paired device, nor with nothing old', async () => {
    geniro.getRemoteAccess.mockResolvedValue(WITH_OLD);
    page.guest = true;
    await mount({ remote: true });
    expect(removeOld()).toBeUndefined();
    page.guest = false;
    await act(async () => root?.unmount());
    container.remove();

    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      devices: [used('a', 1)],
    });
    await mount();
    expect(removeOld()).toBeUndefined();
  });
});

describe('RemoteAccess — turning it off', () => {
  const toggle = (): HTMLButtonElement =>
    container.querySelector<HTMLButtonElement>('#settings-remote-access')!;
  const inDialog = (label: string): HTMLButtonElement =>
    [
      ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ].find((button) => button.textContent?.trim() === label)!;
  const press = (target: HTMLElement): Promise<void> =>
    act(async () => {
      target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  const noAnswer = (): Error => new Error('Failed to fetch');
  const error = (): string | null | undefined =>
    container.querySelector('[data-slot="remote-access-error"]')?.textContent;
  const UNCONFIRMED =
    'Your Mac isn’t answering, so phone access may still be on. Geniro checks again when it answers.';

  beforeEach(() => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
  });

  it('turns off on the Mac without asking', async () => {
    await mount();
    await press(toggle());

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(geniro.updateSettings).toHaveBeenCalledExactlyOnceWith({
      remoteAccessEnabled: false,
    });
  });

  it('asks on a paired device first, and Cancel changes nothing', async () => {
    await mount({ remote: true });
    await press(toggle());

    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      'only in Geniro on your Mac',
    );
    await press(inDialog('Cancel'));

    expect(geniro.updateSettings).not.toHaveBeenCalled();
    expect(toggle().getAttribute('aria-checked')).toBe('true');
  });

  it('shows off once the Mac confirms it, and stays off without an error when the Mac is then gone', async () => {
    const onTurnedOff = vi.fn();
    await mount({ remote: true, onTurnedOff });
    let confirm: (settings: object) => void = () => undefined;
    geniro.updateSettings.mockReturnValue(
      new Promise((resolve) => {
        confirm = resolve;
      }),
    );
    geniro.getRemoteAccess.mockRejectedValue(noAnswer());

    await press(toggle());
    await press(inDialog('Turn off'));
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(toggle().disabled).toBe(true);

    await act(async () => confirm({}));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(toggle().disabled).toBe(true);
    expect(container.textContent).toContain(
      'Off. Turn it on again in Geniro on your Mac.',
    );
    expect(container.textContent).not.toContain('Failed to fetch');
    expect(onTurnedOff).toHaveBeenCalledOnce();

    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(toggle().disabled).toBe(false);
  });

  it('never calls it off when no answer came, and says how it stands once the Mac answers', async () => {
    const onTurnedOff = vi.fn();
    await mount({ remote: true, onTurnedOff });
    geniro.updateSettings.mockRejectedValue(noAnswer());
    geniro.getRemoteAccess.mockRejectedValue(noAnswer());

    await press(toggle());
    await press(inDialog('Turn off'));

    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(error()).toBe(UNCONFIRMED);
    expect(onTurnedOff).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(error()).toBe(UNCONFIRMED);

    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(error()).toBe('Your Mac answers again: phone access is on.');
  });

  it('stops waiting for a Mac that never answers, and keeps asking past the ordinary poll', async () => {
    vi.useFakeTimers();
    try {
      await mount({ remote: true });
      geniro.updateSettings.mockReturnValue(new Promise(() => {}));
      geniro.getRemoteAccess.mockReturnValue(new Promise(() => {}));
      await press(toggle());
      await press(inDialog('Turn off'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * REMOTE_ACCESS_ANSWER_MS);
      });
      expect(toggle().getAttribute('aria-checked')).toBe('true');
      expect(error()).toBe(UNCONFIRMED);

      geniro.getRemoteAccess.mockRejectedValue(noAnswer());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * REMOTE_ACCESS_POLL_WINDOW_MS);
      });
      geniro.getRemoteAccess.mockResolvedValue(LISTENING);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS);
      });
      expect(error()).toBe('Your Mac answers again: phone access is on.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts the switch back with the reason when the Mac still answers that it is on', async () => {
    const onTurnedOff = vi.fn();
    await mount({ remote: true, onTurnedOff });
    geniro.updateSettings.mockRejectedValue(new Error('refused'));

    await press(toggle());
    await press(inDialog('Turn off'));

    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(toggle().disabled).toBe(false);
    expect(error()).toBe('refused');
    // The reason stands where the row's description was, so nothing below moves.
    const line = container
      .querySelector('[data-slot="remote-access-error"]')!
      .closest('[data-slot="settings-panel-error"]');
    expect(line).not.toBeNull();
    expect(container.textContent).not.toContain(
      'Turning it off disconnects this device.',
    );
    expect(onTurnedOff).not.toHaveBeenCalled();
  });
});

describe('RemoteAccess — the public address', () => {
  const OPEN: RemoteAccessState = {
    ...LISTENING,
    tunnel: {
      status: 'open',
      provider: 'cloudflared',
      url: 'https://keyword-portsmouth.trycloudflare.com',
      error: null,
      detail: null,
      unchecked: false,
    },
  };

  const CONNECTING: RemoteAccessState = {
    ...LISTENING,
    tunnel: {
      status: 'starting',
      provider: 'cloudflared',
      url: null,
      error: null,
      detail:
        'cloudflared: lookup argotunnel.com on 100.95.0.253:53: i/o timeout',
      unchecked: false,
    },
  };

  /** The panel's one button, whichever of its states it is in. */
  function tunnelButton(): HTMLButtonElement {
    const button = [...container.querySelectorAll('button')].find((el) =>
      /Get a link|Close the link|Cancel|Try again/.test(el.textContent ?? ''),
    );
    if (!button) {
      throw new Error('expected the tunnel button to be rendered');
    }
    return button;
  }

  it('offers the press only once the gateway is listening', async () => {
    geniro.getRemoteAccess.mockResolvedValue(NOT_LISTENING);
    await mount();
    // A tunnel forwards to this listener, so there is nothing to publish.
    expect(container.textContent).not.toContain('Get a link');
  });

  it('opens an address on the press, and redraws from the one reply', async () => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    geniro.startRemoteTunnel.mockResolvedValue(OPEN);
    await mount();

    await act(async () => tunnelButton().click());

    expect(geniro.startRemoteTunnel).toHaveBeenCalledOnce();
    expect(container.textContent).toContain(
      'keyword-portsmouth.trycloudflare.com',
    );
  });

  /** Each code on screen, by its label, with what it encodes. */
  const codes = (): [string | null, string | null | undefined][] =>
    [...container.querySelectorAll('svg[role="img"]')].map((qr) => [
      qr.getAttribute('aria-label'),
      qr.querySelector('path')?.getAttribute('d'),
    ]);

  it('shows one code to scan: the open link’s, and the Wi-Fi one on a press', async () => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    geniro.startRemoteTunnel.mockResolvedValue(OPEN);
    await mount();
    const wifi = [
      'Scan to open Geniro on your phone',
      qrPathFor(`http://geniro-mac.local:47616/#pair=${KEY}`),
    ];
    const link = [
      'Scan to open the link on your phone',
      qrPathFor(`https://keyword-portsmouth.trycloudflare.com/#pair=${KEY}`),
    ];
    expect(codes()).toEqual([wifi]);

    await act(async () => tunnelButton().click());
    expect(codes()).toEqual([link]);

    const pick = (label: string): Promise<void> =>
      act(async () =>
        [...container.querySelectorAll<HTMLButtonElement>('[aria-pressed]')]
          .find((button) => button.textContent === label)!
          .click(),
      );
    await pick('This Wi-Fi');
    expect(codes()).toEqual([wifi]);
    await pick('Anywhere');
    expect(codes()).toEqual([link]);
  });

  it('shows and copies every address without the key the codes carry', async () => {
    geniro.getRemoteAccess.mockResolvedValue(OPEN);
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    await mount();
    const copyAll = async (): Promise<unknown[]> => {
      writeText.mockClear();
      for (const button of container.querySelectorAll('button')) {
        if (button.getAttribute('aria-label')?.startsWith('Copy')) {
          await act(async () => button.click());
        }
      }
      expect(container.innerHTML).not.toContain(KEY);
      return writeText.mock.calls.flat();
    };

    expect(await copyAll()).toEqual([OPEN.tunnel.url, LISTENING.hostUrl]);

    await act(async () =>
      [...container.querySelectorAll<HTMLButtonElement>('[aria-pressed]')]
        .at(-1)!
        .click(),
    );
    expect(await copyAll()).toEqual([LISTENING.hostUrl, LISTENING.addressUrl]);
  });

  it('warns, beside the address, when this Mac could not verify it', async () => {
    geniro.getRemoteAccess.mockResolvedValue({
      ...OPEN,
      tunnel: { ...OPEN.tunnel, unchecked: true },
    } satisfies RemoteAccessState);
    await mount();

    const warning = container.querySelector('[data-slot="tunnel-unchecked"]');
    expect(warning?.textContent).toContain(
      'This Mac could not check the link.',
    );
    expect(container.textContent).toContain(
      'keyword-portsmouth.trycloudflare.com',
    );
  });

  it('closes it on the second press, through the other channel', async () => {
    geniro.getRemoteAccess.mockResolvedValue(OPEN);
    geniro.stopRemoteTunnel.mockResolvedValue(LISTENING);
    await mount();

    await act(async () => tunnelButton().click());

    expect(geniro.stopRemoteTunnel).toHaveBeenCalledOnce();
    expect(geniro.startRemoteTunnel).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain(
      'keyword-portsmouth.trycloudflare.com',
    );
  });

  it('shows the tunnel client’s own words when it refuses, and tries again on the press', async () => {
    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      tunnel: {
        status: 'error',
        provider: 'ngrok',
        url: null,
        error: 'ngrok stopped (exit 1): authentication failed',
        detail: null,
        unchecked: false,
      },
    } satisfies RemoteAccessState);
    await mount();

    // The failure the user can act on is the CLIENT's, not a generic one —
    // an expired authtoken names its own fix.
    expect(container.textContent).toContain('authentication failed');

    geniro.startRemoteTunnel.mockResolvedValue(OPEN);
    expect(tunnelButton().textContent).toBe('Try again');
    await act(async () => tunnelButton().click());
    expect(geniro.startRemoteTunnel).toHaveBeenCalledOnce();
  });

  it.each([{ remote: false }, { remote: true }])(
    'stands with the code and the addresses, above the paired devices, with a refusal under its own row (remote: $remote)',
    async ({ remote }) => {
      geniro.getRemoteAccess.mockResolvedValue({
        ...LISTENING,
        tunnel: {
          ...CONNECTING.tunnel,
          status: 'error',
          error: 'cloudflared stopped (exit 1): a long reason.',
          detail: null,
        },
      } satisfies RemoteAccessState);
      await mount({ remote });

      const row = container.querySelector(
        `[data-setting-id="${REMOTE_ACCESS_SETTINGS.internetAddress.id}"]`,
      )!;
      const panel = row.closest('[data-slot="settings-panel"]')!;
      expect(panel.textContent).toContain('geniro-mac.local:47616');
      expect(
        panel.compareDocumentPosition(
          container.querySelector('[data-slot="remote-device-row"]')!,
        ),
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(row.textContent).not.toContain('a long reason');
      expect(container.textContent).toContain(
        'cloudflared stopped (exit 1): a long reason.',
      );
    },
  );

  it('gives a paired device no press the Mac would refuse, and says where the link is made', async () => {
    const said = async (state: RemoteAccessState): Promise<string> => {
      geniro.getRemoteAccess.mockResolvedValue(state);
      await mount({ remote: true });
      expect(() => tunnelButton()).toThrow();
      const row = container.querySelector(
        `[data-setting-id="${REMOTE_ACCESS_SETTINGS.internetAddress.id}"]`,
      );
      const text = row?.textContent ?? '';
      await act(async () => root?.unmount());
      root = null;
      container.remove();
      return text;
    };

    expect(await said(LISTENING)).toContain(
      'Get a link in Geniro on your Mac.',
    );
    expect(await said(CONNECTING)).toContain('lookup argotunnel.com');
    expect(await said(OPEN)).toContain('Close it in Geniro on your Mac.');
    expect(
      await said({
        ...LISTENING,
        tunnel: {
          ...CONNECTING.tunnel,
          status: 'error',
          error: 'Cloudflare did not publish the link.',
          detail: null,
        },
      }),
    ).toContain('Get a link in Geniro on your Mac.');
  });

  it('says why the second client was no help, below the row, while the wait goes on', async () => {
    geniro.getRemoteAccess.mockResolvedValue({
      ...CONNECTING,
      tunnel: {
        ...CONNECTING.tunnel,
        error: 'ngrok could not start: authentication failed',
      },
    } satisfies RemoteAccessState);
    await mount();

    const row = container.querySelector(
      `[data-setting-id="${REMOTE_ACCESS_SETTINGS.internetAddress.id}"]`,
    )!;
    expect(row.textContent).not.toContain('authentication failed');
    const refusal = container.querySelector(
      '[data-slot="tunnel-backup-failed"]',
    );
    expect(refusal?.textContent).toBe(
      'ngrok could not start: authentication failed',
    );
    expect(refusal?.classList).toContain('text-attention');
    expect(tunnelButton().textContent).toBe('Cancel');
  });

  it('says beside an open address what its client told Geniro to say', async () => {
    geniro.getRemoteAccess.mockResolvedValue({
      ...OPEN,
      tunnel: { ...OPEN.tunnel, detail: 'Runs through your ngrok account.' },
    } satisfies RemoteAccessState);
    await mount();

    expect(
      container.querySelector('[data-slot="tunnel-note"]')?.textContent,
    ).toBe('Runs through your ngrok account.');
  });

  it('cancels a wait through the closing channel', async () => {
    geniro.getRemoteAccess.mockResolvedValue(CONNECTING);
    geniro.stopRemoteTunnel.mockResolvedValue(LISTENING);
    await mount();

    expect(tunnelButton().textContent).toBe('Cancel');
    await act(async () => tunnelButton().click());

    expect(geniro.stopRemoteTunnel).toHaveBeenCalledOnce();
    expect(geniro.startRemoteTunnel).not.toHaveBeenCalled();
    expect(container.querySelector('[data-slot="tunnel-detail"]')).toBeNull();
  });

  it('keeps reading through a wait that outlasts the polling window', async () => {
    vi.useFakeTimers();
    try {
      geniro.getRemoteAccess.mockResolvedValue(LISTENING);
      await mount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(
          REMOTE_ACCESS_POLL_WINDOW_MS - 2 * REMOTE_ACCESS_POLL_MS,
        );
      });
      geniro.getRemoteAccess.mockResolvedValue(CONNECTING);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS);
      });
      expect(
        container.querySelector('[data-slot="tunnel-detail"]')?.textContent,
      ).toContain('cloudflared: lookup argotunnel.com');

      const before = geniro.getRemoteAccess.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS * 3);
      });
      expect(geniro.getRemoteAccess.mock.calls.length).toBeGreaterThan(before);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * REMOTE_ACCESS_POLL_WINDOW_MS);
      });
      geniro.getRemoteAccess.mockResolvedValue(OPEN);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS);
      });
      expect(container.textContent).toContain(
        'keyword-portsmouth.trycloudflare.com',
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('RemoteAccess — staying current without a press', () => {
  // The code rotates and devices appear with nothing pressed here: a phone
  // pairing rotates the code, so does a tripped lockout, so does its TTL. The
  // page read the gateway only at mount and after its own actions, so it went
  // on showing a code that no longer worked and a device list without the
  // phone that had just paired.
  const PAIRED: RemoteAccessState = {
    ...LISTENING,
    pairingCode: '730512',
    devices: [
      ...LISTENING.devices,
      {
        id: 'device-2',
        label: 'Pixel — Chrome',
        pairedAt: '2026-09-21T11:30:00.000Z',
        lastSeenAt: '2026-09-21T11:30:00.000Z',
      },
    ],
  };

  let visibility: DocumentVisibilityState = 'visible';
  beforeEach(() => {
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    // Back to jsdom's own getter on the prototype.
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  async function setVisibility(next: DocumentVisibilityState): Promise<void> {
    visibility = next;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }

  it('re-reads when the window regains focus', async () => {
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await mount();
    geniro.getRemoteAccess.mockResolvedValue(PAIRED);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(container.textContent).toContain('730 512');
    expect(container.textContent).toContain('Pixel — Chrome');
  });

  it('takes back a failed read once the Mac answers again, however long that took', async () => {
    vi.useFakeTimers();
    try {
      geniro.getRemoteAccess.mockResolvedValue(LISTENING);
      await mount({ remote: true });
      const error = (): string | undefined =>
        container.querySelector('[data-slot="remote-access-error"]')
          ?.textContent ?? undefined;

      geniro.getRemoteAccess.mockRejectedValue(new Error('Failed to fetch'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * REMOTE_ACCESS_POLL_WINDOW_MS);
      });
      expect(error()).toBeDefined();

      geniro.getRemoteAccess.mockResolvedValue(LISTENING);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS);
      });
      expect(error()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the reason a press was refused through the reads that follow', async () => {
    vi.useFakeTimers();
    try {
      geniro.getRemoteAccess.mockResolvedValue(LISTENING);
      geniro.regenerateRemotePairingCode.mockRejectedValue(
        new Error('refused'),
      );
      await mount();
      const press = [...container.querySelectorAll('button')].find(
        (el) => el.textContent === 'New number',
      )!;
      await act(async () => press.click());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2 * REMOTE_ACCESS_POLL_MS);
      });
      expect(
        container.querySelector('[data-slot="remote-access-error"]')
          ?.textContent,
      ).toContain('refused');
    } finally {
      vi.useRealTimers();
    }
  });

  it('polls while visible, so a phone that pairs shows up with no focus change', async () => {
    // Pairing happens on the PHONE while this window keeps its focus, so no
    // focus event will ever say to look again.
    vi.useFakeTimers();
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await mount();
    geniro.getRemoteAccess.mockResolvedValue(PAIRED);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS);
    });

    expect(container.textContent).toContain('730 512');
    expect(container.textContent).toContain('Pixel — Chrome');
  });

  it('stops polling while hidden, and when its window runs out', async () => {
    vi.useFakeTimers();
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    await mount();

    await setVisibility('hidden');
    const whileHidden = geniro.getRemoteAccess.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS * 6);
    });
    expect(geniro.getRemoteAccess.mock.calls.length).toBe(whileHidden);

    // Revealed: read at once, then polled again — for a bounded window only.
    await setVisibility('visible');
    expect(geniro.getRemoteAccess.mock.calls.length).toBe(whileHidden + 1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_WINDOW_MS);
    });
    const atWindowEnd = geniro.getRemoteAccess.mock.calls.length;
    expect(atWindowEnd).toBeGreaterThan(whileHidden + 1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REMOTE_ACCESS_POLL_MS * 6);
    });
    expect(geniro.getRemoteAccess.mock.calls.length).toBe(atWindowEnd);
  });

  it('re-reads just past the code’s own expiry, even with the poll stopped', async () => {
    // The expiry outlives the poll's window, and a hidden window stops the
    // poll — the code's clock is what still has to redraw it.
    vi.useFakeTimers();
    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      pairingCodeExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await mount();
    await setVisibility('hidden');
    geniro.getRemoteAccess.mockResolvedValue({
      ...LISTENING,
      pairingCode: '905114',
      pairingCodeExpiresAt: new Date(Date.now() + 11 * 60_000).toISOString(),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_000);
    });
    expect(container.textContent).toContain('482 917');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(container.textContent).toContain('905 114');
  });

  it('never lets a read issued BEFORE a press land over that press', async () => {
    // A poll already in flight when Regenerate is pressed answers with the
    // OLD code; applied last, it would put a code back that no longer works.
    geniro.getRemoteAccess.mockResolvedValue(LISTENING);
    geniro.regenerateRemotePairingCode.mockResolvedValue({
      ...LISTENING,
      pairingCode: '110033',
    });
    await mount();
    let answerStaleRead: (state: RemoteAccessState) => void = () => {};
    geniro.getRemoteAccess.mockReturnValue(
      new Promise<RemoteAccessState>((resolve) => {
        answerStaleRead = resolve;
      }),
    );
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    const regenerate = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('New number'),
    )!;
    await act(async () => {
      regenerate.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).toContain('110 033');

    await act(async () => {
      answerStaleRead(LISTENING);
    });
    expect(container.textContent).toContain('110 033');
    expect(container.textContent).not.toContain('482 917');
  });
});
