// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { QrCode } from './qr-code';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

describe('QrCode', () => {
  it('encodes the given value into a real, non-empty symbol', () => {
    const el = render(<QrCode value="http://geniro-mac.local:47616" />);
    const path = el.querySelector('path')!;
    // A `d` this short could not possibly encode a URL — the assertion pins
    // that the library's module matrix actually ran, not merely that some
    // path attribute exists.
    expect(path.getAttribute('d')!.length).toBeGreaterThan(50);
  });

  it('draws a DIFFERENT symbol for a different value', () => {
    const a = render(<QrCode value="http://one.local:47616/#/chats/a" />);
    const pathA = a.querySelector('path')!.getAttribute('d');
    const b = render(<QrCode value="http://two.local:47616/#/chats/b" />);
    const pathB = b.querySelector('path')!.getAttribute('d');
    expect(pathA).not.toBe(pathB);
  });

});
