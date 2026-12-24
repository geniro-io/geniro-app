import { describe, expect, it } from 'vitest';

import { readBrowserWaitFor } from './browser-wait-for.reader';

describe('readBrowserWaitFor', () => {
  it('waits 15 s unless told otherwise, and sends only the conditions given', () => {
    expect(readBrowserWaitFor({ tab: 't1', text: ' Saved ' })).toEqual({
      ok: true,
      query: { kind: 'waitFor', tab: 't1', text: 'Saved', timeoutMs: 15_000 },
    });
    expect(
      readBrowserWaitFor({
        tab: 't1',
        gone: 'Loading',
        expression: 'ready',
        timeout_ms: 60_000,
      }),
    ).toEqual({
      ok: true,
      query: {
        kind: 'waitFor',
        tab: 't1',
        gone: 'Loading',
        expression: 'ready',
        timeoutMs: 60_000,
      },
    });
  });

  it('refuses a call with nothing to wait for', () => {
    expect(readBrowserWaitFor({ tab: 't1' })).toEqual({
      ok: false,
      error: 'give `text`, `gone` or `expression`: what to wait for',
    });
  });

  it.each([
    { tab: 't1', text: 'x', timeout_ms: 60_001 },
    { tab: 't1', text: 'x', timeout_ms: 99 },
    { tab: 't1', text: '   ' },
    { tab: 't1', text: 'x', selector: '#a' },
    { text: 'x' },
  ])('refuses %j', (args) => {
    expect(readBrowserWaitFor(args)).toMatchObject({ ok: false });
  });
});
