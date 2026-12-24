import type {
  App,
  MediaAccessPermissionRequest,
  Session,
  SystemPreferences,
  WebContents,
} from 'electron';

import type { MicrophoneAccess } from '../shared/contracts';

/** A constant for the reason `NOTIFICATION_SETTINGS_URL` is one: the renderer names no pane. */
export const MICROPHONE_SETTINGS_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone';

/**
 * Dev only: a WAV file Chromium plays as the microphone, or `denied`. A stand
 * must neither hear the room nor make macOS ask the user, so one booted
 * without it is denied.
 */
export const FAKE_MICROPHONE_ENV = 'GENIRO_FAKE_MICROPHONE';

export function readFakeMicrophone(
  env: Record<string, string | undefined>,
  isPackaged: boolean,
): string | null {
  if (isPackaged) {
    return null;
  }
  const value = env[FAKE_MICROPHONE_ENV];
  if (value !== undefined && value !== '') {
    return value;
  }
  return env.GENIRO_STAND_LAUNCH === undefined ? null : 'denied';
}

/** Before `ready`: Chromium reads the switches as it starts. */
export function applyFakeMicrophone(
  commandLine: Pick<App['commandLine'], 'appendSwitch'>,
  fake: string | null,
): void {
  if (fake !== null) {
    commandLine.appendSwitch('use-fake-device-for-media-stream');
    if (fake !== 'denied') {
      commandLine.appendSwitch('use-file-for-fake-audio-capture', fake);
      // The audio service's own sandbox reads no file outside the app; the rest stay sandboxed.
      commandLine.appendSwitch('disable-features', 'AudioServiceSandbox');
    }
  }
}

export function microphoneAccessNow(
  preferences: Pick<SystemPreferences, 'getMediaAccessStatus'>,
  fake: string | null,
): MicrophoneAccess {
  if (fake !== null) {
    return fake === 'denied' ? 'denied' : 'granted';
  }
  const status = preferences.getMediaAccessStatus('microphone');
  return status === 'granted' || status === 'not-determined'
    ? status
    : 'denied';
}

/** macOS shows its question only while the answer is `not-determined`. */
export async function askMicrophoneAccess(
  preferences: Pick<
    SystemPreferences,
    'getMediaAccessStatus' | 'askForMediaAccess'
  >,
  fake: string | null,
): Promise<MicrophoneAccess> {
  const now = microphoneAccessNow(preferences, fake);
  if (now !== 'not-determined') {
    return now;
  }
  return (await preferences.askForMediaAccess('microphone'))
    ? 'granted'
    : 'denied';
}

/**
 * Sound for the Geniro window's own page, and nothing else that records: no
 * camera, no frame inside it (an agent's page), no other window. Every other
 * permission keeps Electron's own answer for a session with no handler, which
 * is yes.
 */
export function installMicrophonePermission(
  session: Pick<
    Session,
    'setPermissionRequestHandler' | 'setPermissionCheckHandler'
  >,
  mainContents: () => WebContents | null,
): void {
  const isMain = (contents: WebContents | null): boolean =>
    contents !== null && contents === mainContents();
  session.setPermissionRequestHandler(
    (contents, permission, callback, details) => {
      if (permission !== 'media') {
        callback(true);
        return;
      }
      const { mediaTypes = [] } = details as MediaAccessPermissionRequest;
      callback(
        isMain(contents) &&
          details.isMainFrame &&
          mediaTypes.length > 0 &&
          mediaTypes.every((type) => type === 'audio'),
      );
    },
  );
  session.setPermissionCheckHandler(
    (contents, permission, _origin, details) =>
      permission !== 'media' ||
      (isMain(contents) &&
        details.isMainFrame &&
        details.mediaType !== 'video'),
  );
}
