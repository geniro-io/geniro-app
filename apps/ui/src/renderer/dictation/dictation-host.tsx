import { Mic } from 'lucide-react';
import { useEffect } from 'react';

import { matchesShortcut } from '../../shared/shortcuts';
import { writeClipboard } from '../clipboard';
import { useNotice } from '../components/action-notice';
import { chordBlockedAt } from '../components/use-global-chord';
import { useLatestCallback } from '../components/use-latest-callback';
import type { DictationPlace } from './dictation';
import {
  isVoiceInputReady,
  useVoiceInput,
  voiceSettingsNow,
} from './voice-input';
import { dictation, setDictationSurroundings } from './window-dictation';

/** Long enough to come back to: these words are nowhere else. */
const HOMELESS_NOTICE_MS = 10 * 60_000;

/** A field for a secret, its characters shown or not: a person in it never means to be heard. */
const isSecret = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.matches('input[type="password"], [data-secret]');

/** A press of the microphone button or the shortcut on one field. */
export function pressDictation(place: DictationPlace, at: number): void {
  if (dictation.state.get().active !== null || isVoiceInputReady()) {
    dictation.press(place, at);
  } else {
    dictation.offer(place.key);
  }
}

/**
 * The parts of dictation that belong to the window: its shortcut, and the
 * notices for words and failures whose field is not on screen. Mount it once
 * inside the notice provider, on the desktop only.
 */
export function DictationHost({
  onOpenVoiceSettings,
}: {
  onOpenVoiceSettings: () => void;
}): null {
  useVoiceInput();
  const notice = useNotice();
  const openVoiceSettings = useLatestCallback(() => onOpenVoiceSettings(), []);
  useEffect(() => {
    setDictationSurroundings({
      openVoiceSettings,
      showHomeless: (spoken) =>
        notice.show({
          id: 'dictation-homeless',
          icon: <Mic />,
          title: 'The field you dictated into is gone',
          detail: spoken,
          action: {
            label: 'Copy',
            onAction: () => void writeClipboard(spoken),
          },
          durationMs: HOMELESS_NOTICE_MS,
        }),
      showUnseenFailure: (key) =>
        notice.show({
          id: 'dictation-failed',
          icon: <Mic />,
          title: 'Couldn’t finish the dictated text',
          detail: 'The recording is kept.',
          action: { label: 'Retry', onAction: () => dictation.retry(key) },
          durationMs: HOMELESS_NOTICE_MS,
        }),
    });
    return () => setDictationSurroundings(null);
  }, [notice, openVoiceSettings]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        !matchesShortcut(event, 'dictate') ||
        voiceSettingsNow().mode === 'off' ||
        (isSecret(event.target) && dictation.state.get().active === null)
      ) {
        return;
      }
      const target = dictation.target(event.target);
      if (
        target === null ||
        (target.field() !== event.target && chordBlockedAt(event.target))
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) {
        pressDictation(target.place, event.timeStamp);
      }
    };
    // macOS holds back a letter's keyup while ⌘ is down, so letting go of ⌘ ends a hold too.
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'KeyD' || event.key === 'Meta') {
        dictation.release(event.timeStamp);
      }
    };
    const onRelease = (event: Event): void =>
      dictation.release(event.timeStamp);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onRelease);
    window.addEventListener('pointerup', onRelease, true);
    window.addEventListener('pointercancel', onRelease, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onRelease);
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('pointercancel', onRelease, true);
    };
  }, []);
  return null;
}
