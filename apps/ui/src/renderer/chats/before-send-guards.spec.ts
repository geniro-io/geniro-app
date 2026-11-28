import { describe, expect, it } from 'vitest';

import { createBeforeSendGuards } from './before-send-guards';

describe('createBeforeSendGuards', () => {
  it('runs every guard of a subject and waits for each, and none once unregistered', async () => {
    const guards = createBeforeSendGuards();
    const ran: string[] = [];
    let release: () => void = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const off = guards.register('team:dev-team', async () => {
      await slow;
      ran.push('editor');
    });
    guards.register('project:p1', async () => {
      ran.push('project');
    });

    let settled = false;
    const running = guards.run('team:dev-team').then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    release();
    await running;
    expect(ran).toEqual(['editor']);

    off();
    await guards.run('team:dev-team');
    await guards.run(null);
    expect(ran).toEqual(['editor']);
  });
});
