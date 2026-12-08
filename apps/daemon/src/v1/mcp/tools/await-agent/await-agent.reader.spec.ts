import { describe, expect, it } from 'vitest';

import {
  type CheckedAwaitAgentArgs,
  validateAwaitAgentArgs,
} from './await-agent.reader';

function acceptedOf(args: Record<string, unknown>): CheckedAwaitAgentArgs {
  const checked = validateAwaitAgentArgs(args);
  if ('status' in checked) {
    throw new Error(
      `expected the wait to be accepted, got ${JSON.stringify(checked)}`,
    );
  }
  return checked;
}

function refusalOf(args: Record<string, unknown>): string {
  const checked = validateAwaitAgentArgs(args);
  if (!('status' in checked) || checked.status !== 'error') {
    throw new Error(`expected a refusal for ${JSON.stringify(args)}`);
  }
  return checked.error;
}

describe('validateAwaitAgentArgs', () => {
  it('brings a timeout past the limit into it, and says so', () => {
    const checked = acceptedOf({ timeout_ms: 290000 });

    expect(checked.args.timeout_ms).toBe(240000);
    expect(checked.note).toBe(
      'timeout_ms 290000 is past the 240000 limit, so the wait used 240000',
    );
  });

  it('brings a timeout below the floor up to it, and says so', () => {
    const checked = acceptedOf({ timeout_ms: 500 });

    expect(checked.args.timeout_ms).toBe(1000);
    expect(checked.note).toBe(
      'timeout_ms 500 is below the 1000 minimum, so the wait used 1000',
    );
  });

  it('leaves an in-range timeout untouched, with no note', () => {
    const checked = acceptedOf({ timeout_ms: 5000 });

    expect(checked.args.timeout_ms).toBe(5000);
    expect(checked.note).toBeUndefined();
  });

  it('refuses a timeout that is not a number, with the current message', () => {
    expect(refusalOf({ timeout_ms: '5 seconds' })).toBe(
      "INVALID_ARGS: 'timeout_ms' must be a whole number of milliseconds between 1000 and 240000",
    );
    expect(refusalOf({ timeout_ms: NaN })).toBe(
      "INVALID_ARGS: 'timeout_ms' must be a whole number of milliseconds between 1000 and 240000",
    );
  });

  it('refuses a fractional timeout', () => {
    expect(refusalOf({ timeout_ms: 1.5 })).toBe(
      "INVALID_ARGS: 'timeout_ms' must be a whole number of milliseconds between 1000 and 240000",
    );
  });

  it('still refuses an argument it does not read', () => {
    expect(refusalOf({ timeout_seconds: 180 })).toContain("'timeout_seconds'");
  });
});
