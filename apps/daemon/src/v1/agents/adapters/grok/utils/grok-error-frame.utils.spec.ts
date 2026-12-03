import { describe, expect, it } from 'vitest';

import { surfaceErrorData } from './grok-error-frame.utils';

describe('surfaceErrorData', () => {
  it('puts the refusal in the message, followed by what to do about it (recorded frame)', () => {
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
          "Permission Denied: Grok Build isn't available for this account yet. An admin of your Cursor team has to unify the team with Grok Build first. Until then, use Cursor (legacy).",
      },
    });
  });

  it('puts any other string data in the message as it is (documented shape)', () => {
    expect(
      surfaceErrorData({
        id: 4,
        error: {
          code: -32602,
          message: 'Invalid params',
          data: 'Permission Denied: model composer-2.5 is not in this plan.',
        },
      }),
    ).toEqual({
      id: 4,
      error: {
        code: -32602,
        message: 'Permission Denied: model composer-2.5 is not in this plan.',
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
