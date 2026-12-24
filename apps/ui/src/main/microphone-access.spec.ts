import type { Session, WebContents } from 'electron';
import { describe, expect, it, vi } from 'vitest';

import {
  askMicrophoneAccess,
  installMicrophonePermission,
  readFakeMicrophone,
} from './microphone-access';

const main = { id: 1 } as WebContents;
const other = { id: 2 } as WebContents;

function handlers() {
  const session = {
    setPermissionRequestHandler:
      vi.fn<Session['setPermissionRequestHandler']>(),
    setPermissionCheckHandler: vi.fn<Session['setPermissionCheckHandler']>(),
  };
  installMicrophonePermission(session, () => main);
  const request = session.setPermissionRequestHandler.mock.calls[0]![0]!;
  const check = session.setPermissionCheckHandler.mock.calls[0]![0]!;
  return {
    request: (
      contents: WebContents,
      permission: string,
      details: { isMainFrame: boolean; mediaTypes?: string[] },
    ): boolean => {
      const answer = vi.fn();
      request(contents, permission as 'media', answer, details as never);
      return answer.mock.calls[0]![0] as boolean;
    },
    check: (
      contents: WebContents | null,
      permission: string,
      details: { isMainFrame: boolean; mediaType?: string },
    ): boolean =>
      check(contents, permission as 'media', 'file://', details as never),
  };
}

describe('the main session', () => {
  it("gives sound to the Geniro window's own page alone", () => {
    const { request, check } = handlers();
    const sound = { isMainFrame: true, mediaTypes: ['audio'] };

    expect(request(main, 'media', sound)).toBe(true);
    expect(request(main, 'media', { ...sound, isMainFrame: false })).toBe(
      false,
    );
    expect(request(other, 'media', sound)).toBe(false);
    expect(
      request(main, 'media', { ...sound, mediaTypes: ['audio', 'video'] }),
    ).toBe(false);
    expect(request(main, 'media', { isMainFrame: true })).toBe(false);
    expect(check(main, 'media', { isMainFrame: false })).toBe(false);
    expect(check(null, 'media', { isMainFrame: true })).toBe(false);
    expect(
      check(main, 'media', { isMainFrame: true, mediaType: 'video' }),
    ).toBe(false);
  });

  it('answers every other permission as a session with no handler does', () => {
    const { request, check } = handlers();

    expect(request(other, 'clipboard-read', { isMainFrame: false })).toBe(true);
    expect(check(other, 'notifications', { isMainFrame: false })).toBe(true);
  });
});

describe('askMicrophoneAccess', () => {
  it.each([
    ['granted', 'granted', 0],
    ['denied', 'denied', 0],
    ['restricted', 'denied', 0],
    ['not-determined', 'granted', 1],
  ] as const)('with macOS at %s answers %s', async (status, answer, asked) => {
    const preferences = {
      getMediaAccessStatus: () => status,
      askForMediaAccess: vi.fn(() => Promise.resolve(true)),
    };

    expect(await askMicrophoneAccess(preferences, null)).toBe(answer);
    expect(preferences.askForMediaAccess).toHaveBeenCalledTimes(asked);
  });
});

it('a stand booted without a fake microphone never reaches the real one', async () => {
  const fake = readFakeMicrophone({ GENIRO_STAND_LAUNCH: 'stand-1' }, false);
  const preferences = {
    getMediaAccessStatus: () => 'not-determined' as const,
    askForMediaAccess: vi.fn(() => Promise.resolve(true)),
  };

  expect(await askMicrophoneAccess(preferences, fake)).toBe('denied');
  expect(preferences.askForMediaAccess).not.toHaveBeenCalled();
  expect(readFakeMicrophone({}, false)).toBeNull();
});

it('a packaged app never takes a fake microphone', () => {
  const env = {
    GENIRO_FAKE_MICROPHONE: '/tmp/a.wav',
    GENIRO_STAND_LAUNCH: 'stand-1',
  };

  expect(readFakeMicrophone(env, false)).toBe('/tmp/a.wav');
  expect(readFakeMicrophone(env, true)).toBeNull();
});
