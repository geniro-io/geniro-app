import { afterEach, vi } from 'vitest';

import { failOnProcessStateLeftBehind } from '../../../../vitest.process-state';
import { limitTestsByHeartbeat } from '../../../../vitest.test-limit';
import { installHostSignalGuard } from './host-signal-guard';

// Files share one worker process (`isolate: false`), so each file starts on an
// empty module registry: a spec's `vi.mock` only reaches a module evaluated
// after it registers, never one an earlier file already loaded.
vi.resetModules();
// The words for this computer are a Mac's in every spec, on the Linux runner too.
vi.mock('../utils/host-noun', () => ({
  HOST_NOUN: 'Mac',
  SECRETS_NOUN: 'the macOS Keychain',
}));
const { sleepWatch } = await import('../utils/sleep-watch');

installHostSignalGuard();
failOnProcessStateLeftBehind();
limitTestsByHeartbeat();

afterEach(() => {
  sleepWatch.reset();
});
