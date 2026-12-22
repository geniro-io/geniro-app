import { describe, expect, it } from 'vitest';

import { queuedBehind, runBusy } from './run-busy';

describe('run-busy', () => {
  it('refuses RUN_BUSY with that sentence', () => {
    expect(runBusy('this run is stopping')).toMatchObject({
      errorCode: 'RUN_BUSY',
      statusCode: 409,
      message:
        'this run is stopping — your message goes out as soon as that is done',
    });
  });
});
