import { describe, expect, it } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { agentShortName } from '../agent-identity';
import {
  followUpButton,
  followUpDelivery,
  type FollowUpFacts,
  PARKED_SEND_TITLE,
  parkedReason,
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

  it('never kicks the drain behind a WORKING agent — its turn ending does', () => {
    expect(followUpDelivery({ ...WORKING, queued: true })).toEqual({
      action: 'queue',
      rule: 'agent-working',
      kickDrain: false,
    });
  });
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

  it('says Send over an idle thread with nothing waiting', () => {
    expect(button(IDLE)).toEqual({ label: 'Send', title: 'Send' });
  });

  it('says QUEUE over an idle thread whose earlier messages still wait', () => {
    // The defect: the label asked only whether a turn was streaming, so after
    // a Stop — which leaves the queue standing — it said Send over a press
    // that went to the back of the queue.
    const { label, title } = button({ ...IDLE, queued: true });
    expect(label).toBe('Queue');
    expect(title).toContain('earlier messages are waiting');
    // …and says the release is held too, when the queue is paused — the kick
    // a press gives drains nothing then.
    expect(button({ ...IDLE, queued: true }, true).title).toContain(
      'queue is paused',
    );
  });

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
  it('is null when nothing is parked', () => {
    expect(parkedReason(IDLE)).toBeNull();
  });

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

  it('has a Send title for every state, each saying why it sends', () => {
    for (const title of Object.values(PARKED_SEND_TITLE)) {
      expect(title.startsWith('Send — ')).toBe(true);
    }
    expect(new Set(Object.values(PARKED_SEND_TITLE)).size).toBe(5);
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

  it('says it is still checking before the capability report arrives', () => {
    expect(
      steerReadiness([], ['claude'], (agent) =>
        agentShortName(PUBLISHED_IDENTITIES, agent),
      ).reason,
    ).toBe('Checking whether Claude can take a message mid-turn…');
  });

  it('refuses a run with no agent to take it', () => {
    expect(steerReadiness([claude], [], (agent) => agent).reason).toBe(
      'This run has no agent that could take a message mid-turn',
    );
  });
});
