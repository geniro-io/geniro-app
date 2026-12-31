import { describe, expect, it, vi } from 'vitest';

import { SavedAgentRunsController } from './saved-agent-runs.controller';

describe('POST /v1/agent-library/:id/runs', () => {
  it('marks the first message as typed by a person', async () => {
    const executor = { startAgentRun: vi.fn() };
    const controller = new SavedAgentRunsController(
      executor as never,
      {} as never,
    );
    const before = Date.now();

    await controller.start('grace', { cwd: '/repo', prompt: 'go' });

    const [id, start] = executor.startAgentRun.mock.calls[0] as [
      string,
      { prompt: string; typedAt: string },
    ];
    expect(id).toBe('grace');
    expect(start.prompt).toBe('go');
    expect(Date.parse(start.typedAt)).toBeGreaterThanOrEqual(before);
  });
});
