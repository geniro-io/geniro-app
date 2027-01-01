// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { submitPairingMock, answerSameDeviceMock } = vi.hoisted(() => ({
  submitPairingMock: vi.fn(),
  answerSameDeviceMock: vi.fn(),
}));

vi.mock('../remote/remote-session', () => ({
  submitPairing: submitPairingMock,
  answerSameDevice: answerSameDeviceMock,
}));

import { PairingScreen } from './pairing-screen';
import type * as buttonModule from './ui/button';

const renders = vi.hoisted(() => ({ button: 0 }));

vi.mock('./ui/button', async (importOriginal) => {
  const actual = await importOriginal<typeof buttonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      renders.button += 1;
      return actual.Button(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  submitPairingMock.mockReset();
  answerSameDeviceMock.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(
  onPaired: () => void = vi.fn(),
  scannedKey: string | null = null,
): void {
  act(() => {
    root.render(<PairingScreen onPaired={onPaired} scannedKey={scannedKey} />);
  });
}

function codeInput(): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('#pairing-code');
  if (!input) {
    throw new Error('pairing code input not found');
  }
  return input;
}

function submitButton(): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(
    'button[type="submit"]',
  );
  if (!button) {
    throw new Error('submit button not found');
  }
  return button;
}

/** Drives React's own `onChange` the way a real keystroke does. */
function typeCode(value: string): void {
  const input = codeInput();
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/**
 * Dispatched on the form directly rather than via a button click, so the
 * assertions about the SUBMIT GUARD (below) are not accidentally proven by
 * the browser's own "a disabled button cannot be clicked" behaviour instead
 * of by the component's own `complete && !submitting` check.
 */
function submitForm(): void {
  const form = container.querySelector('form');
  if (!form) {
    throw new Error('form not found');
  }
  act(() => {
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
  });
}

describe('PairingScreen', () => {
  it('keeps the submit control disabled until a full code is entered', () => {
    render();
    expect(submitButton().disabled).toBe(true);

    typeCode('123');
    expect(submitButton().disabled).toBe(true);

    typeCode('123456');
    expect(submitButton().disabled).toBe(false);
  });

  it('strips non-digit characters and caps the length at PAIRING_CODE_LENGTH', () => {
    render();
    typeCode('12a3-4567890');
    expect(codeInput().value).toBe('123456');
  });

  it('takes the number as the Mac shows it, and what is typed after a refused one starts the next', async () => {
    submitPairingMock.mockResolvedValue({ ok: false, message: 'Old.' });
    render();
    typeCode('123 456');
    expect(codeInput().value).toBe('123456');
    await act(async () => {
      submitForm();
      await Promise.resolve();
    });

    typeCode('1234567');
    expect(codeInput().value).toBe('7');
    typeCode('765432');
    typeCode('765432 111 222');
    expect(codeInput().value).toBe('111222');
  });

  it('submits the code and calls onPaired on success', async () => {
    submitPairingMock.mockResolvedValue({ ok: true, similar: [] });
    const onPaired = vi.fn();
    render(onPaired);
    typeCode('123456');

    await act(async () => {
      submitForm();
      await Promise.resolve();
    });

    expect(submitPairingMock).toHaveBeenCalledWith({ code: '123456' });
    expect(onPaired).toHaveBeenCalledTimes(1);
  });

  it('shows the server’s own refusal message and stays on the screen', async () => {
    submitPairingMock.mockResolvedValue({
      ok: false,
      message: 'Wrong code. 3 attempts left.',
    });
    const onPaired = vi.fn();
    render(onPaired);
    typeCode('000000');

    await act(async () => {
      submitForm();
      await Promise.resolve();
    });

    expect(onPaired).not.toHaveBeenCalled();
    const alert = container.querySelector('[data-slot="field-error"]');
    expect(alert?.textContent).toBe('Wrong code. 3 attempts left.');
  });

  it('appends when a lockout may be retried, from retryAfterMs', async () => {
    submitPairingMock.mockResolvedValue({
      ok: false,
      message: 'Too many tries.',
      retryAfterMs: 125_000,
    });
    render();
    typeCode('000000');

    await act(async () => {
      submitForm();
      await Promise.resolve();
    });

    const alert = container.querySelector('[data-slot="field-error"]');
    expect(alert?.textContent).toBe('Too many tries. Try again in 3 minutes.');
  });

  it('holds the button while a lockout stands, until the code is edited', async () => {
    submitPairingMock.mockResolvedValue({
      ok: false,
      message: 'Too many tries.',
      retryAfterMs: 30_000,
    });
    render();
    typeCode('000000');

    await act(async () => {
      submitForm();
      await Promise.resolve();
    });
    expect(submitButton().disabled).toBe(true);
    submitForm();
    expect(submitPairingMock).toHaveBeenCalledTimes(1);

    typeCode('00000');
    typeCode('000001');
    expect(submitButton().disabled).toBe(false);
  });

  it('lets the button go once the lockout runs out', async () => {
    vi.useFakeTimers();
    try {
      submitPairingMock.mockResolvedValue({
        ok: false,
        message: 'Too many tries.',
        retryAfterMs: 30_000,
      });
      render();
      typeCode('000000');

      await act(async () => {
        submitForm();
        await Promise.resolve();
      });
      expect(submitButton().disabled).toBe(true);

      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(submitButton().disabled).toBe(false);
      expect(
        container.querySelector('[data-slot="field-error"]')?.textContent,
      ).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('disables the form while the request is in flight, and re-enables it after', async () => {
    let resolveCall: (value: { ok: true; similar: [] }) => void = () =>
      undefined;
    submitPairingMock.mockReturnValue(
      new Promise((resolve) => {
        resolveCall = resolve;
      }),
    );
    render();
    typeCode('123456');

    act(() => {
      submitForm();
    });

    expect(submitButton().disabled).toBe(true);
    expect(codeInput().readOnly).toBe(true);

    await act(async () => {
      resolveCall({ ok: true, similar: [] });
      await Promise.resolve();
    });
  });

  it('never submits an incomplete code, whatever dispatches the submit event', () => {
    render();
    typeCode('12');

    submitForm();

    expect(submitPairingMock).not.toHaveBeenCalled();
  });

  it('reserves the error line before any refusal, so an error never moves the button', () => {
    render();

    const alert = container.querySelector('[data-slot="field-error"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toBe('');
  });

  it('clears a previous refusal as soon as the user edits the code again', async () => {
    submitPairingMock.mockResolvedValue({
      ok: false,
      message: 'Wrong code.',
    });
    render();
    typeCode('123456');
    await act(async () => {
      submitForm();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-slot="field-error"]')).not.toBeNull();

    typeCode('654321');

    expect(
      container.querySelector('[data-slot="field-error"]')?.textContent,
    ).toBe('');
  });
});

describe('PairingScreen — a scanned code', () => {
  const settle = (): Promise<void> => act(async () => undefined);

  it('signs the phone in without the number', async () => {
    submitPairingMock.mockResolvedValue({ ok: true, similar: [] });
    const onPaired = vi.fn();
    render(onPaired, 'scanned-key');
    expect(container.querySelector('#pairing-code')).toBeNull();
    await settle();

    expect(submitPairingMock).toHaveBeenCalledExactlyOnceWith({
      key: 'scanned-key',
    });
    expect(onPaired).toHaveBeenCalledOnce();
  });

  it('takes no answer to a scan that a newer one replaced', async () => {
    const { promise, resolve } = Promise.withResolvers<{
      ok: true;
      similar: [];
    }>();
    submitPairingMock.mockReturnValueOnce(promise);
    submitPairingMock.mockReturnValueOnce(Promise.withResolvers().promise);
    const onPaired = vi.fn();
    for (const key of ['first', 'second']) {
      act(() => {
        root.render(
          <PairingScreen key={key} onPaired={onPaired} scannedKey={key} />,
        );
      });
    }

    resolve({ ok: true, similar: [] });
    await settle();

    expect(submitPairingMock).toHaveBeenCalledTimes(2);
    expect(onPaired).not.toHaveBeenCalled();
  });

  it('asks for the number with the reason once the code no longer works', async () => {
    submitPairingMock.mockResolvedValue({ ok: false, message: 'Used.' });
    const onPaired = vi.fn();
    render(onPaired, 'scanned-key');
    await settle();

    expect(codeInput().readOnly).toBe(false);
    expect(container.textContent).toContain('Used.');
    expect(submitPairingMock).toHaveBeenCalledOnce();
    expect(onPaired).not.toHaveBeenCalled();
  });
});

describe('PairingScreen — which device this is', () => {
  const device = (id: string, pairedAt = '2026-12-01T10:00:00.000Z') => ({
    id,
    label: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)',
    pairedAt,
    lastSeenAt: '2026-12-24T10:00:00.000Z',
  });
  const buttons = (): HTMLButtonElement[] => [
    ...container.querySelectorAll('button'),
  ];
  const onPaired = vi.fn();

  beforeEach(async () => {
    onPaired.mockReset();
    submitPairingMock.mockResolvedValue({
      ok: true,
      similar: [device('one'), device('two', '2026-12-01T10:01:00.000Z')],
    });
    render(onPaired, 'scanned-key');
    await act(async () => undefined);
  });

  const showOthers = (): Promise<void> =>
    act(async () =>
      buttons()
        .find((button) => button.textContent === 'Another iPhone')!
        .click(),
    );

  it('asks about the one used last, and shows the others on a press', async () => {
    const rows = (): (string | null)[] =>
      [...container.querySelectorAll('li')].map((row) => row.textContent);
    const [asked, ...others] = rows();
    expect(asked).toContain('Used');
    expect(others).toEqual([]);

    await showOthers();

    expect(rows()).toEqual([asked, expect.stringContaining('Used')]);
    expect(container.textContent).not.toContain('Another iPhone');
  });

  it('tells two phones paired on one day apart', async () => {
    await showOthers();
    const [one, two] = buttons().map((button) => button.textContent);
    expect(one).not.toBe(two);
  });

  it('shows the times of the Mac’s own zone, wherever the phone is', async () => {
    submitPairingMock.mockResolvedValue({
      ok: true,
      similar: [
        {
          ...device('one', '2025-12-29T13:45:00.000Z'),
          lastSeenAt: '2025-12-30T23:00:00.000Z',
        },
      ],
      timeZone: 'Asia/Tbilisi',
    });
    act(() => root.render(null));
    render(onPaired, 'scanned-key');
    await act(async () => undefined);

    expect(container.textContent).toContain('Used Dec 31, 2025');
    expect(container.textContent).toContain('Paired Dec 29, 2025, 17:45');
  });

  it('offers none of the phones that read the same, and opens the app when that is all of them', async () => {
    const twins = [device('three'), device('four')];
    const show = async (similar: object[]): Promise<void> => {
      submitPairingMock.mockResolvedValue({ ok: true, similar });
      act(() => root.render(null));
      render(onPaired, 'scanned-key');
      await act(async () => undefined);
    };

    await show([...twins, device('two', '2026-12-01T10:01:00.000Z')]);
    expect(buttons()).toHaveLength(2);
    expect(onPaired).not.toHaveBeenCalled();

    await show(twins);
    expect(onPaired).toHaveBeenCalledOnce();
  });

  it('asks before the app opens, and opens it as the picked device', async () => {
    expect(onPaired).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Is this your iPhone?');
    answerSameDeviceMock.mockResolvedValue({ ok: true });
    await showOthers();
    await act(async () => buttons()[1]!.click());

    expect(answerSameDeviceMock).toHaveBeenCalledExactlyOnceWith('two');
    expect(onPaired).toHaveBeenCalledOnce();
  });

  it('opens the app at once for a new device', async () => {
    answerSameDeviceMock.mockResolvedValue({ ok: true });
    await act(async () => buttons().at(-1)!.click());

    expect(answerSameDeviceMock).toHaveBeenCalledExactlyOnceWith(null);
    expect(onPaired).toHaveBeenCalledOnce();
  });

  it('lets a pick the Mac never got be tried again, and one it refused only be left', async () => {
    answerSameDeviceMock.mockResolvedValue({
      ok: false,
      final: false,
      message: 'No answer.',
    });
    await act(async () => buttons()[0]!.click());
    expect(container.textContent).toContain('No answer.');
    expect(buttons()[0]!.disabled).toBe(false);

    answerSameDeviceMock.mockResolvedValue({
      ok: false,
      final: true,
      message: 'Too late.',
    });
    await act(async () => buttons()[0]!.click());
    expect(container.textContent).toContain('Too late.');
    expect(buttons()[0]!.disabled).toBe(true);
    expect(onPaired).not.toHaveBeenCalled();

    await act(async () => buttons().at(-1)!.click());
    expect(onPaired).toHaveBeenCalledOnce();
    expect(answerSameDeviceMock).toHaveBeenCalledTimes(2);
  });
});

describe('PairingScreen — typing the code redraws the field, not the card', () => {
  it('leaves the button alone while the digits are typed, and submits the typed code', async () => {
    submitPairingMock.mockResolvedValue({ ok: true, similar: [] });
    const onPaired = vi.fn();
    act(() => {
      root.render(<PairingScreen onPaired={onPaired} />);
    });
    const field = container.querySelector<HTMLInputElement>('#pairing-code')!;
    const setValue = (text: string): void => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      act(() => {
        setter.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    setValue('1');
    const before = renders.button;

    setValue('12');
    setValue('123');

    expect(renders.button).toBe(before);
    setValue('123456');
    await act(async () => {
      field.form?.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      await Promise.resolve();
    });
    expect(submitPairingMock).toHaveBeenCalledWith({ code: '123456' });
  });
});
