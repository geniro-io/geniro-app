import { afterEach, describe, expect, it, vi } from 'vitest';

import { runtime } from '../__tests__/remote-runtime';
import { macDialogRow, ON_YOUR_MAC } from './on-your-mac';

vi.mock('./remote-session', async (importOriginal) =>
  (await import('../__tests__/remote-runtime')).remoteSessionAsRuntime(
    importOriginal,
  ),
);

afterEach(() => {
  runtime.remote = false;
});

describe('macDialogRow', () => {
  it('greys a row on a paired phone, with the words that say where it works', () => {
    runtime.remote = true;
    expect(macDialogRow()).toEqual({ disabled: true, hint: ON_YOUR_MAC });
    expect(ON_YOUR_MAC).toBe('On your Mac');
  });

  it('leaves a row alone on the Mac', () => {
    runtime.remote = false;
    expect(macDialogRow()).toEqual({});
  });
});
