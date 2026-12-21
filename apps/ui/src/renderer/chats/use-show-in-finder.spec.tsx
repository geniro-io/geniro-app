// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { RemoteChannelDeniedError } from '../remote/install-remote-bridge';
import { type ShowInFinder, useShowInFinder } from './use-show-in-finder';

const render = mountIntoDocument();
let finder: ShowInFinder;
let showInFinder: ReturnType<typeof vi.fn>;

function Probe(): null {
  finder = useShowInFinder();
  return null;
}

async function press(): Promise<void> {
  await act(async () => {
    finder.show('/Users/me/reports');
  });
}

beforeEach(() => {
  showInFinder = vi.fn();
  (window as unknown as { geniro: unknown }).geniro = { showInFinder };
  Object.defineProperty(navigator, 'userActivation', {
    configurable: true,
    get: () => ({ isActive: true }),
  });
  render(<Probe />);
});

afterEach(() => {
  delete (window as unknown as { geniro?: unknown }).geniro;
  Reflect.deleteProperty(navigator, 'userActivation');
});

describe('useShowInFinder — why a path could not be shown', () => {
  it('says a paired phone can only do it on the Mac, never the name of the channel it was refused on', async () => {
    showInFinder.mockRejectedValue(
      new RemoteChannelDeniedError({
        code: 'REMOTE_CHANNEL_DENIED',
        channel: 'geniro:showInFinder',
        reason: 'opens a Finder window on the computer running geniro',
      }),
    );

    await press();

    expect(finder.failure).toBe('That can only be done on your Mac.');
  });

  it('keeps any other failure as the error’s own words', async () => {
    showInFinder.mockRejectedValue(new Error('Finder is busy'));

    await press();

    expect(finder.failure).toBe('Finder is busy');
  });

  it('keeps a rejection that is not an error as its text', async () => {
    showInFinder.mockRejectedValue('Finder is gone');

    await press();

    expect(finder.failure).toBe('Finder is gone');
  });

  it('keeps main’s own reason when it declines to show the path', async () => {
    showInFinder.mockResolvedValue({
      shown: null,
      reason: 'nothing is at that path',
    });

    await press();

    expect(finder.failure).toBe('nothing is at that path');
  });
});
