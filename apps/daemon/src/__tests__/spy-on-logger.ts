import { Logger } from '@nestjs/common';
import { type Mock, onTestFinished, vi } from 'vitest';

type LogLevel = 'log' | 'warn' | 'error' | 'debug' | 'verbose';

/**
 * The lines one logger context writes. Spec files share a worker, so a spy on the
 * shared prototype also hears other files' late work; a late line from another
 * instance of the same class is still counted.
 */
export function spyOnLogger(
  context: string,
  level: LogLevel = 'warn',
): Mock<(message: unknown, ...rest: unknown[]) => void> {
  const lines = vi.fn<(message: unknown, ...rest: unknown[]) => void>();
  const spy = vi.spyOn(Logger.prototype, level);
  const earlier = spy.getMockImplementation();
  spy.mockImplementation(function (
    this: Logger,
    message: unknown,
    ...rest: unknown[]
  ) {
    earlier?.call(this, message, ...rest);
    if (Reflect.get(this, 'context') === context) {
      lines(message, ...rest);
    }
  });
  onTestFinished(() => {
    spy.mockRestore();
  });
  return lines;
}
