import { vi } from 'vitest';

import { failOnProcessStateLeftBehind } from '../../../../vitest.process-state';
import { limitTestsByHeartbeat } from '../../../../vitest.test-limit';
import { startOnFreshGlobals } from './fresh-globals';

// Files share one worker process (`isolate: false`), so each file starts on the
// globals and the window a worker of its own would have, and on an empty module
// registry: a spec's `vi.mock` only reaches a module evaluated after it
// registers, never one an earlier file already loaded.
await startOnFreshGlobals();
vi.resetModules();
failOnProcessStateLeftBehind();
limitTestsByHeartbeat();
