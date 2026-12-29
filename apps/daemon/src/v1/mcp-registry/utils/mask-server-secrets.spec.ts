import { describe, expect, it } from 'vitest';

import { maskIn, maskOf } from './mask-server-secrets';

const MASK = '‹MCP server secret redacted›';

describe('maskOf', () => {
  it('masks a key with its scheme, without it, JSON-escaped and URL-encoded', () => {
    const mask = maskOf(['Bearer a"b/c+123']);

    expect(mask('got Bearer a"b/c+123')).toBe(`got ${MASK}`);
    expect(mask('got a"b/c+123.')).toBe(`got ${MASK}.`);
    expect(mask('{"got":"a\\"b/c+123"}')).toBe(`{"got":"${MASK}"}`);
    expect(mask('?key=a%22b%2Fc%2B123')).toBe(`?key=${MASK}`);
  });

  it('masks a short key only where it stands as a word of its own', () => {
    expect(maskOf(['ab1'])('ab1 refused, tab10 kept')).toBe(
      `${MASK} refused, tab10 kept`,
    );
  });

  it('leaves a text alone when the connection has no secret', () => {
    expect(maskOf([undefined, '', ' '])('plain words')).toBe('plain words');
  });
});

describe('maskIn', () => {
  it('masks an error, its stack, its data and its causes, and keeps its class and code', () => {
    const error = Object.assign(
      new TypeError('refused short-key', {
        cause: new Error('upstream said short-key'),
      }),
      { code: 'E_REFUSED', data: { text: ['short-key'] } },
    );

    maskIn(error, maskOf(['short-key']));

    expect(error).toBeInstanceOf(TypeError);
    expect(error.code).toBe('E_REFUSED');
    expect(error.message).toBe(`refused ${MASK}`);
    expect(error.stack).not.toContain('short-key');
    expect((error.cause as Error).message).toBe(`upstream said ${MASK}`);
    expect(error.data).toEqual({ text: [MASK] });
  });
});
