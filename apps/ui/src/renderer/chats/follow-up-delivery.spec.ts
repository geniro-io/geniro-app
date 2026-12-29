import { describe, expect, it } from 'vitest';

import {
  followUpButton,
  followUpDelivery,
  type FollowUpFacts,
  PARKED_SEND_TITLE,
  parkedReason,
  queueAfterCard,
  settleReleasesQueue,
  steerReadiness,
} from './follow-up-delivery';

const IDLE: FollowUpFacts = {
  streaming: false,
  queued: false,
  held: false,
  awaitingCalls: false,
  rootsIdle: false,
  subagentsOut: false,
  shellsOut: false,
  cardWaits: false,
};

/** A turn in flight with nothing parked — the agent producing its answer. */
const WORKING: FollowUpFacts = { ...IDLE, streaming: true };

describe('followUpDelivery', () => {
  it('sends to an idle thread, which starts a turn', () => {
    expect(followUpDelivery(IDLE)).toEqual({ action: 'send' });
  });

  it('sends a message the daemon already holds straight in, whatever the agent is doing or waiting behind', () => {
    expect(followUpDelivery({ ...WORKING, takenByDaemon: true })).toEqual({
      action: 'send',
    });
    expect(
      followUpDelivery({ ...WORKING, queued: true, takenByDaemon: true }),
    ).toEqual({ action: 'send' });
    expect(followUpDelivery({ ...WORKING, takenByDaemon: false }).action).toBe(
      'queue',
    );
  });

  it('queues while the agent is producing its answer — a SYNC sub-agent included', () => {
    // A sync sub-agent is the agent's own tool call: the daemon no longer
    // announces it as background work, so nothing below is set and this is
    // the row it lands in. That is the reported case.
    expect(followUpDelivery(WORKING)).toEqual({
      action: 'queue',
      rule: 'agent-working',
      kickDrain: false,
    });
  });

  it.each([
    ['held', { held: true }],
    ['awaiting-calls', { awaitingCalls: true }],
    ['roots-idle', { rootsIdle: true }],
  ] as const)(
    'sends into a running thread whose agent is parked: %s',
    (_, parked) => {
      expect(followUpDelivery({ ...WORKING, ...parked })).toEqual({
        action: 'send',
      });
    },
  );

  it.each([
    ['background sub-agents', { subagentsOut: true }],
    ['a background command', { shellsOut: true }],
    ['both', { subagentsOut: true, shellsOut: true }],
  ] as const)(
    'queues while the agent is still producing its reply, with %s out',
    (_, out) => {
      // Background work never decides a send mid-reply.
      expect(followUpDelivery({ ...WORKING, ...out })).toEqual({
        action: 'queue',
        rule: 'agent-working',
        kickDrain: false,
      });
    },
  );

  it.each([
    ['background sub-agents', { subagentsOut: true }],
    ['a background command', { shellsOut: true }],
  ] as const)('sends once the reply is over, with only %s out', (_, out) => {
    expect(followUpDelivery({ ...IDLE, ...out })).toEqual({
      action: 'send',
    });
  });

  it('queues behind an earlier message, whatever the agent is doing, and drives the drain', () => {
    expect(followUpDelivery({ ...IDLE, queued: true })).toEqual({
      action: 'queue',
      rule: 'behind-queue',
      kickDrain: true,
    });
    expect(followUpDelivery({ ...WORKING, held: true, queued: true })).toEqual({
      action: 'queue',
      rule: 'behind-queue',
      kickDrain: true,
    });
  });

  it.each([
    ['the turn over', {}],
    ['a turn running', { streaming: true }],
    ['the turn held', { streaming: true, held: true }],
    ['an older message queued', { queued: true }],
  ])(
    'queues behind a card that waits, and kicks no drain, with %s',
    (_, facts) => {
      expect(followUpDelivery({ ...IDLE, ...facts, cardWaits: true })).toEqual({
        action: 'queue',
        rule: 'behind-card',
        kickDrain: false,
      });
    },
  );

  it('sends a message the daemon already holds past a card that waits', () => {
    expect(
      followUpDelivery({ ...IDLE, cardWaits: true, takenByDaemon: true }),
    ).toEqual({ action: 'send' });
  });

  it('never kicks the drain behind a WORKING agent — its turn ending does', () => {
    expect(followUpDelivery({ ...WORKING, queued: true })).toEqual({
      action: 'queue',
      rule: 'agent-working',
      kickDrain: false,
    });
  });
});

describe('queueAfterCard — what lets the queue out once no card holds it', () => {
  const ANSWERED = { answered: true, parked: false, leadAnswered: false };

  it('leaves it to the end of the turn the answer goes to', () => {
    expect(queueAfterCard(ANSWERED)).toBe('wait');
  });

  it('lets it out at once where the agent is only waiting', () => {
    expect(queueAfterCard({ ...ANSWERED, parked: true })).toBe('drain');
  });

  it('never overtakes an answer on its way to a team’s idle lead', () => {
    expect(
      queueAfterCard({ ...ANSWERED, parked: true, leadAnswered: true }),
    ).toBe('wait');
  });

  it.each([true, false])(
    'asks the daemon after a card closed unanswered, a turn parked: %s',
    (parked) => {
      expect(queueAfterCard({ ...ANSWERED, answered: false, parked })).toBe(
        'ask-daemon',
      );
    },
  );
});

describe('settleReleasesQueue — which endings let the queue out', () => {
  it('lets the next message out on every ending but a Stop', () => {
    expect(settleReleasesQueue('completed')).toBe(true);
    expect(settleReleasesQueue('failed')).toBe(true);
    expect(settleReleasesQueue(null)).toBe(true);
    expect(settleReleasesQueue('cancelled')).toBe(false);
  });
});

describe('followUpButton — what the button says about the press', () => {
  const button = (facts: FollowUpFacts, paused = false) =>
    followUpButton(followUpDelivery(facts), parkedReason(facts), paused);

  it('says Queue while the agent works, and Send — with the reason — while it is parked', () => {
    expect(button(WORKING).label).toBe('Queue');
    expect(button({ ...WORKING, held: true })).toEqual({
      label: 'Send',
      title: PARKED_SEND_TITLE.held,
    });
    // A parked agent still queues behind earlier messages, and the label
    // follows the queue rather than the parking.
    expect(button({ ...WORKING, held: true, queued: true }).label).toBe(
      'Queue',
    );
  });

  it('says Queue under a card that waits, and that the answer lets it out', () => {
    expect(button({ ...IDLE, cardWaits: true })).toEqual({
      label: 'Queue',
      title:
        'Queue — goes out after you answer the card above, or send it now from the queue',
    });
  });

  it('promises no sending over a paused queue, the agent working or not', () => {
    const held =
      'Queue — the queue is paused, so this waits behind the messages held there';
    expect(button({ ...WORKING, queued: true }, true).title).toBe(held);
    expect(button({ ...IDLE, queued: true }, true).title).toBe(held);
  });

  it('says Queue mid-reply with a background command out, and Send — with the reason — once the reply is over', () => {
    expect(button({ ...WORKING, shellsOut: true })).toEqual({
      label: 'Queue',
      title:
        'Queue — goes out when the turn ends, or send it now from the queue above',
    });
    expect(button({ ...IDLE, shellsOut: true })).toEqual({
      label: 'Send',
      title: PARKED_SEND_TITLE['background-shells'],
    });
  });
});

describe('parkedReason', () => {
  it('names the first matching state, in order', () => {
    expect(parkedReason({ ...IDLE, held: true, shellsOut: true })).toBe('held');
    expect(parkedReason({ ...IDLE, subagentsOut: true, shellsOut: true })).toBe(
      'background-subagents',
    );
  });

  it('parks nothing on background work while the reply is in progress', () => {
    expect(
      parkedReason({ ...WORKING, subagentsOut: true, shellsOut: true }),
    ).toBeNull();
    // A hold still parks a streaming run: the reply is over, the turn is kept
    // open for the sub-agents.
    expect(parkedReason({ ...WORKING, held: true, shellsOut: true })).toBe(
      'held',
    );
  });
});

describe('steerReadiness', () => {
  const claude = {
    agent: 'claude',
    unavailableReason: null,
    interrupts: false,
  };
  const cursor = {
    agent: 'cursor-agent',
    unavailableReason: null,
    interrupts: true,
  };

  it('allows Send-now when every agent has the channel, and says whether it interrupts', () => {
    expect(steerReadiness([claude], ['claude'], (agent) => agent)).toEqual({
      reason: null,
      interrupts: false,
    });
    expect(
      steerReadiness(
        [claude, cursor],
        ['claude', 'cursor-agent'],
        (agent) => agent,
      ),
    ).toEqual({ reason: null, interrupts: true });
  });

  it('names the first agent that cannot take a message mid-turn', () => {
    const codex = {
      agent: 'codex',
      unavailableReason: 'codex takes no message mid-turn',
      interrupts: false,
    };
    expect(
      steerReadiness([claude, codex], ['claude', 'codex'], (agent) => agent)
        .reason,
    ).toBe('codex takes no message mid-turn');
  });

  it('refuses a run with no agent to take it', () => {
    expect(steerReadiness([claude], [], (agent) => agent).reason).toBe(
      'This run has no agent that could take a message mid-turn',
    );
  });
});
