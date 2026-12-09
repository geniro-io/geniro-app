import { describe, expect, it, vi } from 'vitest';

import type { ActionCommandService } from './action-command.service';
import {
  type ActionPublishContext,
  ActionPublishService,
} from './action-publish.service';
import type { ActionStopService } from './action-stop.service';
import type { ChatActionsService } from './chat-actions.service';

function harness() {
  const appendAction = vi.fn(async (..._args: unknown[]) => ({ seq: 1 }));
  const actions = {
    serialize: <T>(_runId: string, work: () => Promise<T>) => work(),
    fold: async () => ({ live: [] }),
    appendAction,
  } as unknown as ChatActionsService;
  const service = new ActionPublishService(
    actions,
    {} as ActionStopService,
    {} as ActionCommandService,
  );
  return { service, appendAction };
}

const CTX = {
  runId: 'run-1',
  rowNodeId: 'senior',
  publisher: { nodeId: 'senior', conversationId: null },
} as unknown as ActionPublishContext;

const SHIP = { label: 'Ship', message: 'ship it' };

describe('ActionPublishService stamps the action row a script call writes', () => {
  it('writes the origin it is given on the saved action row as its scriptCallId', async () => {
    const { service, appendAction } = harness();

    await service.publish(CTX, SHIP, { scriptCallId: 'x1#3' });

    expect(appendAction.mock.calls[0]?.[2]).toMatchObject({
      label: 'Ship',
      scriptCallId: 'x1#3',
    });
  });

  it('writes no scriptCallId on an action published outside any script', async () => {
    const { service, appendAction } = harness();

    await service.publish(CTX, SHIP);

    expect(appendAction.mock.calls[0]?.[2]).toMatchObject({ label: 'Ship' });
    expect(appendAction.mock.calls[0]?.[2]).not.toHaveProperty('scriptCallId');
  });
});
