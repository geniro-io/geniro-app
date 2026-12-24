import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchKeepingRetryAfter, rateLimitOf } from './rate-limit';

describe('rateLimitOf', () => {
  it('knows the wordings a server refuses a too frequent call with', () => {
    for (const said of [
      'Burst rate limit exceeded. Please slow down.',
      'datadog: Too many requests (HTTP 429)',
      'ThrottlingException: Rate exceeded',
      'Request failed with status code 429',
      'rate_limit_error',
      'You have hit your API rate limit',
      'The rate limit has been exceeded',
      'Ratelimited',
      'AWS: Rate exceeded',
      'Request was throttled',
    ]) {
      expect(rateLimitOf(said)).toEqual({ retryAfterMs: null });
    }
  });

  it('reads the wait the text names, in seconds unless it says milliseconds', () => {
    expect(rateLimitOf('Retry-After: 7\nrate limit hit')).toEqual({
      retryAfterMs: 7000,
    });
    expect(rateLimitOf('Too many requests, retry after 250 ms')).toEqual({
      retryAfterMs: 250,
    });
    expect(rateLimitOf('{"error":"rate_limited","retry_after": 1.5}')).toEqual({
      retryAfterMs: 1500,
    });
  });

  it('takes no other failure for a rate limit', () => {
    for (const said of [
      'Issue 429 was not found',
      'You have reached the limit of 10 projects',
      'Connection refused',
      "Field 'rate_limit' must be an integer",
      'Rate limit policy checkout was not found',
      'Unknown throttling rule',
    ]) {
      expect(rateLimitOf(said)).toBeNull();
    }
  });
});

describe('fetchKeepingRetryAfter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function answering(status: number, headers: Record<string, string>): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('slow down', { status, headers })),
    );
  }

  it("writes a 429's Retry-After ahead of its body", async () => {
    answering(429, { 'retry-after': '3' });

    const response = await fetchKeepingRetryAfter('http://server.test/mcp');

    expect(response.status).toBe(429);
    expect(await response.text()).toBe('Retry-After: 3\nslow down');
  });

  it('turns a date into the seconds left until it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T10:00:00Z'));
    answering(429, { 'retry-after': 'Thu, 24 Dec 2026 10:00:09 GMT' });

    const response = await fetchKeepingRetryAfter('http://server.test/mcp');

    expect(await response.text()).toBe('Retry-After: 9\nslow down');
  });

  it('leaves every other answer as it came', async () => {
    answering(503, { 'retry-after': '3' });

    const response = await fetchKeepingRetryAfter('http://server.test/mcp');

    expect(await response.text()).toBe('slow down');
  });
});
