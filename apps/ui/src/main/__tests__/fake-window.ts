import { type PresentedWindow } from '../headless';

export function fakeWindow(
  overrides: Partial<PresentedWindow> = {},
): PresentedWindow & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isDestroyed: () => false,
    isMinimized: () => false,
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
    ...overrides,
  };
}
