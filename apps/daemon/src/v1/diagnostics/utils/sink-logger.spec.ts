import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearSecrets, registerSecret } from './redact';
import { SinkLogger } from './sink-logger';

const KEY = 'fixture-key-0123456789';

let written: string;

beforeEach(() => {
  written = '';
  const take = (chunk: unknown): boolean => {
    written += String(chunk);
    return true;
  };
  vi.spyOn(process.stdout, 'write').mockImplementation(take);
  vi.spyOn(process.stderr, 'write').mockImplementation(take);
  registerSecret(KEY, 'fixture');
});

afterEach(() => {
  vi.restoreAllMocks();
  clearSecrets();
});

describe('SinkLogger', () => {
  it('writes no registered secret to the console, in a message, an error or a stack', () => {
    const logger = new SinkLogger('Test');

    logger.warn(`refused ${KEY}`);
    logger.error(new Error(`threw ${KEY}`));
    logger.error('failed', `Error: ${KEY}\n    at somewhere`);
    logger.log({ token: KEY });

    expect(written).toContain('refused');
    expect(written).toContain('threw');
    expect(written).toContain('at somewhere');
    expect(written).not.toContain(KEY);
  });
});
