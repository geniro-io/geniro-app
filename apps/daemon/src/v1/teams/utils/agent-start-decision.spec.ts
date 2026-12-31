import { describe, expect, it } from 'vitest';

import { CALLS_PER_MESSAGE } from '../teams.types';
import {
  agentStartDecision,
  type AgentStartFacts,
} from './agent-start-decision';

const asked: AgentStartFacts = {
  attended: true,
  asked: true,
  declined: false,
  suggestedAlready: false,
  pauseStands: false,
  made: 0,
  adding: 2,
  otherAccount: false,
  approval: 'auto',
};
const suggests: AgentStartFacts = { ...asked, asked: false };

describe('agentStartDecision', () => {
  it.each<[string, AgentStartFacts, ReturnType<typeof agentStartDecision>]>([
    ['starts what the user asked for in Don’t ask', asked, 'start'],
    ['asks in Ask first', { ...asked, approval: 'ask' }, 'confirm'],
    ['asks in Accept edits', { ...asked, approval: 'acceptEdits' }, 'confirm'],
    [
      'asks before a chat leaves plan mode',
      { ...asked, approval: 'plan' },
      'confirm',
    ],
    [
      'asks before another account is used',
      { ...asked, otherAccount: true },
      'confirm',
    ],
    ['starts nothing the user did not ask for', suggests, 'suggest'],
    [
      'suggests nothing after Not now',
      { ...suggests, declined: true },
      'DECLINED_HERE',
    ],
    [
      'starts what the user asked for after Not now',
      { ...asked, declined: true },
      'start',
    ],
    [
      'suggests once on a message',
      { ...suggests, suggestedAlready: true },
      'SUGGESTED_ALREADY',
    ],
    [
      'does nothing where nobody answers, even when asked',
      { ...asked, attended: false },
      'NOBODY_HERE',
    ],
    [
      'puts no card over the pause card',
      { ...asked, pauseStands: true },
      'CALLS_PAUSED',
    ],
    [
      'pauses the whole group past the limit',
      { ...asked, made: CALLS_PER_MESSAGE - 1 },
      'pause',
    ],
    [
      'lets a group that just fits through',
      { ...asked, made: CALLS_PER_MESSAGE - 2 },
      'start',
    ],
  ])('%s', (_name, facts, decision) => {
    expect(agentStartDecision(facts)).toBe(decision);
  });
});
