import { expect, it } from 'vitest';

import { speechConfigOf } from './speech-config-push';

it.each([
  ['on', true],
  ['offer', false],
  ['off', false],
] as const)(
  'voice input at %s tells the daemon enabled: %s',
  (mode, enabled) => {
    expect(speechConfigOf(mode, '/models/whisper')).toEqual({
      enabled,
      modelDir: '/models/whisper',
    });
  },
);
