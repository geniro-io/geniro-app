import { vi } from 'vitest';

import { type GoalsActions } from '../chats/goals-list';

export function goalsActions(): GoalsActions &
  Record<keyof GoalsActions, ReturnType<typeof vi.fn>> {
  return {
    add: vi.fn(async () => ({})),
    edit: vi.fn(async () => ({})),
    close: vi.fn(async () => ({})),
    reopen: vi.fn(async () => ({})),
    runCheck: vi.fn(async () => ({})),
    stopCheck: vi.fn(async () => ({})),
  };
}
