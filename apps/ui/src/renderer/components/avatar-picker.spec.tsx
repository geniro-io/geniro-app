// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isBusyButton, unsettled } from '../__tests__/busy-button';
import {
  AvatarPicker,
  squareCropRect,
  squareOfDataUrl,
  squarePicture,
} from './avatar-picker';
import { type AvatarLook, avatarToneOf } from './member-avatar';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function paint(
  value: AvatarLook | undefined,
  onChange: (next: AvatarLook | undefined) => void,
  upload: (base64: string) => Promise<string> = async () => 'stored.png',
  preparePicture: (file: File) => Promise<string> = async () =>
    'cropped-base64',
): void {
  act(() =>
    root.render(
      <AvatarPicker
        name="Ada"
        colorKey="ada"
        value={value}
        onChange={onChange}
        upload={upload}
        preparePicture={preparePicture}
      />,
    ),
  );
}

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll('button')].find(
    (candidate) =>
      candidate.textContent?.trim() === label ||
      candidate.getAttribute('aria-label') === label,
  );
  if (found === undefined) {
    throw new Error(`no button ${label}`);
  }
  return found;
}

async function chooseFile(): Promise<void> {
  const input =
    container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File(['x'], 'face.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('squareCropRect', () => {
  it('takes the centred square of a landscape and a portrait image', () => {
    expect(squareCropRect(400, 200)).toEqual({ x: 100, y: 0, size: 200 });
    expect(squareCropRect(120, 300)).toEqual({ x: 0, y: 90, size: 120 });
  });
});

/** A browser as Chromium is: an `<img>` loads a cut-off file, only a full decode refuses it. */
function stubDecoder(decode: (picture: Blob) => Promise<unknown>): void {
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 4;
      naturalHeight = 2;
      onload: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    },
  );
  vi.stubGlobal('createImageBitmap', vi.fn(decode));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    'data:image/png;base64,U1FVQVJF',
  );
}

const cutOff = async (): Promise<never> => {
  throw new DOMException(
    'The source image could not be decoded.',
    'InvalidStateError',
  );
};

describe('a picture cut square', () => {
  it('decodes the bytes of a data URL and lets the decoded picture go', async () => {
    const close = vi.fn();
    const seen: string[] = [];
    stubDecoder(async (picture) => {
      seen.push(await picture.text());
      return { width: 4, height: 2, close };
    });

    await expect(
      squareOfDataUrl(`data:image/png;base64,${btoa('the bytes')}`),
    ).resolves.toBe('U1FVQVJF');
    expect(seen).toEqual(['the bytes']);
    expect(close).toHaveBeenCalledOnce();
  });

  it('refuses a file cut off after its header, from a card and from the picker', async () => {
    stubDecoder(cutOff);

    await expect(
      squareOfDataUrl(`data:image/jpeg;base64,${btoa('half')}`),
    ).rejects.toThrow('may be damaged');
    await expect(squarePicture(new File(['half'], 'face.png'))).rejects.toThrow(
      'may be damaged',
    );
  });
});

describe('AvatarPicker', () => {
  it('sets an emoji on the member’s tone', () => {
    const onChange = vi.fn();
    paint(undefined, onChange);
    act(() => button('Emoji').click());
    act(() => button('🦉').click());
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'emoji', value: '🦉' }),
    );
    expect(onChange.mock.lastCall?.[0].tone).toBe(avatarToneOf('ada'));
  });

  it('recolours the look it has', () => {
    const onChange = vi.fn();
    paint({ kind: 'emoji', value: '🦉', tone: 'avatar-1' }, onChange);
    act(() => button('Colour 4').click());
    expect(onChange).toHaveBeenLastCalledWith({
      kind: 'emoji',
      value: '🦉',
      tone: 'avatar-4',
    });
  });

  it('uploads the cropped picture and stores its id', async () => {
    const onChange = vi.fn();
    const upload = vi.fn(async () => 'abc.png');
    paint(undefined, onChange, upload);
    act(() => button('Picture').click());
    await chooseFile();
    expect(upload).toHaveBeenCalledWith('cropped-base64');
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'picture', value: 'abc.png' }),
    );
  });

  it('spins on Choose a picture, keeping its label, while the picture is being uploaded', async () => {
    const pending = unsettled<string>();
    paint(
      undefined,
      vi.fn(),
      vi.fn(() => pending.promise),
    );
    act(() => button('Picture').click());
    const choose = button('Choose a picture');
    choose.focus();

    await chooseFile();

    expect(isBusyButton(choose)).toBe(true);
    expect(choose.textContent).toBe('Choose a picture');
    expect(document.activeElement).toBe(choose);
    await act(async () => pending.settle('abc.png'));
  });

  it('shows a refused file under the field and keeps the avatar', async () => {
    const onChange = vi.fn();
    paint(undefined, onChange, async () => {
      throw new Error('not a png, jpeg, gif or webp image');
    });
    act(() => button('Picture').click());
    await chooseFile();
    expect(onChange).not.toHaveBeenCalled();
    const error = container.querySelector('[role="alert"]');
    expect(error?.textContent).toContain('not a png');
    expect(
      container
        .querySelector('input[type="file"]')
        ?.getAttribute('aria-describedby'),
    ).toBe(error?.id);
  });

  it('keeps the avatar and uploads nothing when the picked file is cut off', async () => {
    stubDecoder(cutOff);
    const onChange = vi.fn();
    const upload = vi.fn(async () => 'abc.png');
    paint(undefined, onChange, upload, squarePicture);
    act(() => button('Picture').click());
    await chooseFile();
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'may be damaged',
      ),
    );
    expect(upload).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('removes the avatar back to the default', () => {
    const onChange = vi.fn();
    paint({ kind: 'emoji', value: '🦉' }, onChange);
    act(() => button('Remove').click());
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});
