import { describe, expect, it, vi } from 'vitest';

import { notifierOf, NotifyBroker } from './notify.broker';

describe('NotifyBroker', () => {
  it('offers a sink only in the conversations its predicate names', () => {
    const notices = new NotifyBroker();
    notices.register('run-1', 'lead', async () => ({ status: 'sent' }), {
      offeredTo: (conversationId) => conversationId === null,
    });

    expect(notices.canNotify('run-1', 'lead', null)).toBe(true);
    expect(notices.canNotify('run-1', 'lead', 'call-1')).toBe(false);
    expect(notices.canNotify('run-1', 'other', null)).toBe(false);
  });

  it('offers a sink registered without a predicate in every conversation', () => {
    const notices = new NotifyBroker();
    notices.register('run-1', 'agent', async () => ({ status: 'sent' }));

    expect(notices.canNotify('run-1', 'agent', null)).toBe(true);
    expect(notices.canNotify('run-1', 'agent', 'call-1')).toBe(true);
  });
});

describe('notifierOf', () => {
  it('publishes the message on the run status broadcast and answers sent', async () => {
    const publishRunStatus = vi.fn();
    const notify = notifierOf({ publishRunStatus }, 'run-1');

    await expect(notify('The dev server is ready.')).resolves.toEqual({
      status: 'sent',
    });
    expect(publishRunStatus).toHaveBeenCalledTimes(1);
    expect(publishRunStatus).toHaveBeenCalledWith({
      runId: 'run-1',
      status: null,
      notify: 'The dev server is ready.',
    });
  });
});
