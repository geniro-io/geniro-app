import { onTestFinished } from 'vitest';

/** Has the running test see itself on another system, and puts the real one back when it ends. */
export function onPlatform(value: NodeJS.Platform): void {
  const own = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...own, value });
  onTestFinished(() => {
    Object.defineProperty(process, 'platform', own);
  });
}
