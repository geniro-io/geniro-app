import { describe, expect, it } from 'vitest';

import { surfaceErrorData } from './grok-error-frame.utils';

describe('surfaceErrorData', () => {
  it('puts a string data in the message (recorded frame)', () => {
    expect(
      surfaceErrorData({
        jsonrpc: '2.0',
        id: 3,
        error: {
          code: -32602,
          message: 'Invalid params',
          data: "Permission Denied: Grok Build isn't available for this account yet.",
        },
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 3,
      error: {
        code: -32602,
        message:
          "Permission Denied: Grok Build isn't available for this account yet.",
      },
    });
  });

  it('leaves an object data, a plain error and a request alone (documented shape)', () => {
    const objectData = {
      id: 1,
      error: { message: 'x', data: { message: 'y' } },
    };
    const plain = {
      id: 1,
      error: { code: -32000, message: 'Authentication required' },
    };
    const request = { id: 1, method: 'm', error: { data: 'z' } };
    expect(surfaceErrorData(objectData)).toBe(objectData);
    expect(surfaceErrorData(plain)).toBe(plain);
    expect(surfaceErrorData(request)).toBe(request);
    expect(surfaceErrorData('text')).toBe('text');
  });
});
