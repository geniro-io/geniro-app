import { describe, expect, it } from 'vitest';

import type { PullRequestReading } from '../../agents/chat.types';
import {
  check,
  HOUR,
  iso,
  MINUTE,
  reading,
  START,
} from '../__tests__/readings';
import { type FollowState, followStep, type StepFacts } from './follow-step';
import {
  type ReadingTrack,
  type ReadingVerdict,
  readingVerdict,
} from './reading-verdict';

const DAY = 24 * HOUR;

const NEW_TRACK: ReadingTrack = {
  headSha: null,
  headSeenAt: null,
  settledKey: null,
  settledAt: null,
  checksKey: null,
  checksAt: null,
};

/** The verdict of a state the host keeps answering for `forMs`. */
function settled(
  answer: PullRequestReading,
  forMs = MINUTE,
  at = START,
): ReadingVerdict {
  const first = readingVerdict(NEW_TRACK, answer, at);
  return first.kind === 'ended'
    ? first
    : readingVerdict(first.track, answer, at + forMs);
}

describe('readingVerdict', () => {
  it('waits for every check, though one already failed', () => {
    expect(
      settled(reading([check('unit', 'failed'), check('e2e', 'running')])).kind,
    ).toBe('wait');
  });

  it('waits while the host says a run is not over, whatever the listed checks say', () => {
    expect(
      settled(
        reading([check('unit', 'failed')], { checks: { finished: false } }),
      ).kind,
    ).toBe('wait');
  });

  it('believes a finished commit only once it was read the same twice, a minute apart', () => {
    const failed = reading([check('unit', 'failed')]);
    expect(settled(failed, MINUTE - 1).kind).toBe('wait');
    expect(settled(failed, MINUTE)).toMatchObject({
      kind: 'news',
      trouble: { failed: [{ name: 'unit' }], conflict: false, stuck: [] },
    });
  });

  it('gives one key to the same trouble however often it is read, and another to a check run again', () => {
    const keyOf = (id: string): string => {
      const verdict = settled(reading([check('unit', 'failed', id)]));
      return verdict.kind === 'news' ? verdict.key : '';
    };
    expect(keyOf('run-1')).toBe(keyOf('run-1'));
    expect(keyOf('run-1')).not.toBe(keyOf('run-2'));
  });

  it('stops waiting for a check that has not moved for an hour, only when something else already failed', () => {
    const hung = check('e2e', 'running');
    expect(
      settled(reading([check('unit', 'failed'), hung]), HOUR),
    ).toMatchObject({ kind: 'news', trouble: { stuck: ['e2e'] } });
    expect(settled(reading([hung], { conflict: true }), HOUR)).toMatchObject({
      kind: 'news',
      trouble: { failed: [], conflict: true },
    });
    expect(settled(reading([check('unit', 'passed'), hung]), HOUR).kind).toBe(
      'wait',
    );
  });

  it('reads a commit with no checks as running until its pull request has been still for five minutes', () => {
    const fresh = reading([], { updatedAt: iso(START) });
    expect(settled(fresh, 4 * MINUTE).kind).toBe('wait');
    expect(settled(fresh, 5 * MINUTE).kind).toBe('healthy');
  });

  it('waits ten minutes for a conflict the host does not know, then says nothing of it', () => {
    const failed = reading([check('unit', 'failed')], { conflict: null });
    expect(settled(failed, 9 * MINUTE).kind).toBe('wait');
    expect(settled(failed, 10 * MINUTE)).toMatchObject({
      kind: 'news',
      trouble: { conflict: false },
    });
    expect(
      settled(reading([check('unit', 'passed')], { conflict: null }), HOUR)
        .kind,
    ).toBe('neutral');
  });

  it('sends an optional failure on GitHub and keeps an allowed one on GitLab to itself', () => {
    const optional = [check('flaky', 'optional-failed')];
    expect(settled(reading(optional)).kind).toBe('news');
    expect(settled(reading(optional, { host: 'gitlab' })).kind).toBe('healthy');
  });

  it('sends a job that failed behind one waiting for a press, and calls the wait alone healthy', () => {
    const manual = check('deploy', 'waits');
    const waits = { host: 'gitlab' as const, checks: { waitsForPress: true } };
    expect(
      settled(reading([check('unit', 'failed'), manual], waits)).kind,
    ).toBe('news');
    expect(
      settled(reading([check('unit', 'passed'), manual], waits)).kind,
    ).toBe('healthy');
  });

  it('calls a commit healthy only when its whole list was read and nothing was cancelled', () => {
    const passed = [check('unit', 'passed')];
    expect(settled(reading(passed, { checks: { complete: false } })).kind).toBe(
      'neutral',
    );
    expect(settled(reading([...passed, check('e2e', 'cancelled')])).kind).toBe(
      'neutral',
    );
    expect(
      settled(
        reading([check('unit', 'failed')], { checks: { complete: false } }),
      ).kind,
    ).toBe('news');
  });

  it('has passed checks to tell of only where one did pass and none waits for a person', () => {
    const counted = (answer: PullRequestReading) => {
      const verdict = settled(answer, HOUR);
      return verdict.kind === 'healthy' ? verdict.green?.green : verdict.kind;
    };
    const passed = check('unit', 'passed');
    expect(
      counted(
        reading(
          [
            passed,
            check('docs', 'skipped'),
            check('flaky', 'optional-failed'),
            check('deploy', 'waits'),
          ],
          { host: 'gitlab' },
        ),
      ),
    ).toEqual({
      passed: ['unit'],
      skipped: ['docs'],
      allowedToFail: 1,
      notStarted: 1,
    });
    expect(counted(reading([]))).toBeUndefined();
    expect(
      counted(
        reading([check('unit', 'skipped'), check('flaky', 'optional-failed')], {
          host: 'gitlab',
        }),
      ),
    ).toBeUndefined();
    expect(
      counted(reading([passed], { checks: { waitsForPress: true } })),
    ).toBeUndefined();
  });

  it.each([
    ['merged', { state: 'merged' as const }],
    ['closed', { state: 'closed' as const }],
    ["another account's", { author: 'grace' }],
  ])('drops a pull request that is %s', (_why, over) => {
    expect(settled(reading([check('unit', 'failed')], over)).kind).toBe(
      'ended',
    );
  });
});

/** One pull request over time, with the thread as the test says. */
class Followed {
  now = START;
  state: FollowState = {
    ...NEW_TRACK,
    phase: 'watching',
    waitsFor: null,
    needsUser: null,
    problem: null,
    tries: 0,
    toldKey: null,
    toldNames: [],
    toldSha: null,
    greenSha: null,
    greenSkipped: [],
    sendNow: false,
    startFailures: 0,
    openedAt: iso(START - HOUR),
    personAt: null,
  };
  facts: StepFacts = {
    gate: { open: true },
    fixOn: true,
    waking: false,
    freeSince: START,
    updatedAt: iso(START - HOUR),
  };
  /** What geniro did, in order: `send`, `green` or `call:<why>`. */
  readonly did: string[] = [];

  read(answer: PullRequestReading): this {
    const verdict = readingVerdict(this.state, answer, this.now);
    const { patch, action } = followStep(
      this.state,
      verdict,
      this.facts,
      this.now,
    );
    this.state = { ...this.state, ...patch };
    if (action === 'send' && verdict.kind === 'healthy') {
      this.did.push('green');
      this.state = {
        ...this.state,
        phase: 'watching',
        greenSha: answer.headSha,
        sendNow: false,
        startFailures: 0,
      };
    } else if (action === 'send') {
      this.did.push('send');
      if (verdict.kind === 'news') {
        this.state = {
          ...this.state,
          phase: 'told',
          tries: this.state.tries + 1,
          toldKey: verdict.key,
          toldSha: answer.headSha,
          toldNames: verdict.trouble.failed.map(({ name }) => name),
          sendNow: false,
          startFailures: 0,
        };
      }
    } else if (action === 'call') {
      this.did.push(`call:${this.state.needsUser}`);
    }
    return this;
  }

  /** Read until the host's answer has stood for a while with the thread free. */
  settle(answer: PullRequestReading): this {
    this.read(answer);
    this.later(MINUTE).read(answer);
    return this;
  }

  later(ms: number): this {
    this.now += ms;
    return this;
  }

  working(): this {
    this.facts = {
      ...this.facts,
      gate: { open: false, waitsFor: 'running_turn', until: null },
      freeSince: null,
    };
    return this;
  }

  free(): this {
    this.facts = { ...this.facts, gate: { open: true }, freeSince: this.now };
    return this;
  }

  person(): this {
    this.state = {
      ...this.state,
      tries: 0,
      toldNames: [],
      personAt: iso(this.now),
    };
    return this;
  }
}

const red = (sha: string, name = 'unit', id = `${name}-${sha}`) =>
  reading([check(name, 'failed', id)], { headSha: sha });
const green = (sha: string, name = 'unit') =>
  reading([check(name, 'passed')], { headSha: sha });

describe('followStep', () => {
  it('sends one piece of news once, however often it is read again', () => {
    const pr = new Followed().settle(red('a'));
    pr.working();
    for (let i = 0; i < 10; i += 1) {
      pr.later(MINUTE).read(red('a'));
    }
    expect(pr.did).toEqual(['send']);
  });

  it('calls the user after the third try and sends no fourth', () => {
    const pr = new Followed();
    for (const sha of ['a', 'b', 'c', 'd', 'e']) {
      pr.settle(red(sha));
    }
    expect(pr.did.filter((did) => did === 'send')).toHaveLength(3);
    expect(pr.state.needsUser).toBe('tries');
  });

  it('counts every message, so checks with new names on one commit do not go on for ever', () => {
    const pr = new Followed();
    for (const name of ['a', 'b', 'c', 'd']) {
      pr.settle(red('sha', name));
    }
    expect(pr.did.filter((did) => did === 'send')).toHaveLength(3);
  });

  it('keeps sending while each trouble was fixed: there is no cap on messages', () => {
    const pr = new Followed();
    for (let i = 0; i < 20; i += 1) {
      pr.settle(red(`red-${i}`)).settle(green(`green-${i}`));
    }
    expect(pr.did.filter((did) => did === 'send')).toHaveLength(20);
    expect(pr.did.some((did) => did.startsWith('call'))).toBe(false);
  });

  it.each<[string, (pr: Followed) => void, number]>([
    ['a new commit where it passed', (pr) => pr.settle(green('b')), 0],
    [
      'the same commit turning green by itself',
      (pr) => pr.settle(green('a')),
      1,
    ],
    [
      'a new green commit while the agent still works',
      (pr) => pr.working().settle(green('b')),
      1,
    ],
    [
      'a new commit where only another check has reported',
      (pr) => pr.settle(green('b', 'lint')),
      1,
    ],
    [
      'a new commit with no checks at all',
      (pr) => pr.settle(reading([], { headSha: 'b' })),
      1,
    ],
    [
      'a new commit that skipped it',
      (pr) => pr.settle(reading([check('unit', 'skipped')], { headSha: 'b' })),
      1,
    ],
    [
      'a green commit whose pipeline waits for a manual job',
      (pr) =>
        pr.settle(
          reading([check('unit', 'passed'), check('deploy', 'waits')], {
            headSha: 'b',
            host: 'gitlab',
            checks: { waitsForPress: true },
          }),
        ),
      0,
    ],
  ])('after one try, %s leaves the count right', (_name, next, tries) => {
    const pr = new Followed().settle(red('a'));
    next(pr);
    expect(pr.state.tries).toBe(tries);
  });

  it('calls the user when the agent is done for five minutes and the same trouble stands', () => {
    const pr = new Followed().settle(red('a'));
    pr.working()
      .later(10 * MINUTE)
      .read(red('a'));
    pr.free().read(red('a'));
    expect(pr.did).toEqual(['send']);
    pr.later(5 * MINUTE).read(red('a'));
    expect(pr.did).toEqual(['send', 'call:no_push']);
  });

  it('calls nobody when the conflict went away by itself and the branch is only behind', () => {
    const conflict = reading([check('unit', 'passed')], { conflict: true });
    const pr = new Followed().settle(conflict);
    pr.free()
      .later(5 * MINUTE)
      .settle(green('sha-1'));
    pr.later(HOUR).read(green('sha-1'));
    expect(pr.did).toEqual(['send', 'green']);
    expect(pr.state).toMatchObject({ phase: 'watching', needsUser: null });
  });

  it('sends a conflict that came back on the same commit as the next try', () => {
    const conflict = reading([check('unit', 'passed')], { conflict: true });
    const pr = new Followed().settle(conflict).settle(green('sha-1'));
    pr.settle(conflict);
    expect(pr.did).toEqual(['send', 'green', 'send']);
    expect(pr.state.tries).toBe(2);
  });

  it('fixes a returning conflict for seven days without the user, then calls once for each new trouble and sends nothing', () => {
    const conflict = (sha: string) =>
      reading([check('unit', 'passed')], { conflict: true, headSha: sha });
    const pr = new Followed();
    for (let day = 0; day < 6; day += 1) {
      pr.settle(conflict(`c${day}`)).settle(green(`g${day}`));
      pr.later(DAY);
    }
    expect(pr.did).toEqual(Array(6).fill(['send', 'green']).flat());
    pr.later(DAY).settle(green('g9'));
    expect(pr.did).toHaveLength(12);
    pr.settle(conflict('late'));
    expect(pr.did.slice(12)).toEqual(['call:unattended']);
    pr.person().settle(conflict('back'));
    expect(pr.did.at(-1)).toBe('send');
  });

  it('takes back news of an older commit without counting it, and tells the new one', () => {
    const pr = new Followed();
    pr.working().settle(red('a'));
    expect(pr.state).toMatchObject({ phase: 'waiting', tries: 0 });
    pr.read(reading([check('unit', 'running')], { headSha: 'b' }));
    expect(pr.state).toMatchObject({ phase: 'watching', problem: null });
    pr.free().settle(red('b'));
    expect(pr.did).toEqual(['send']);
    expect(pr.state.toldSha).toBe('b');
  });

  it("keeps the user's press across somebody else's commit and drops it when there is nothing to send", () => {
    const pr = new Followed();
    pr.state = { ...pr.state, sendNow: true };
    pr.facts = { ...pr.facts, fixOn: false };
    pr.read(red('a')).read(red('b'));
    expect(pr.state.sendNow).toBe(true);
    pr.later(MINUTE).read(red('b'));
    expect(pr.did).toEqual(['send']);
    const healthy = new Followed();
    healthy.state = { ...healthy.state, sendNow: true };
    healthy.facts = { ...healthy.facts, fixOn: false };
    healthy.settle(green('a'));
    expect(healthy.did).toEqual([]);
    expect(healthy.state.sendNow).toBe(false);
  });

  it("does not call the agent's work over while its own push is being checked", () => {
    const pr = new Followed().settle(red('a')).working();
    pr.read(reading([check('unit', 'running')], { headSha: 'b' }));
    expect(pr.state.phase).toBe('watching');
  });

  it('sends nothing while fixing is off, and once for a press', () => {
    const pr = new Followed();
    pr.facts = { ...pr.facts, fixOn: false };
    pr.settle(red('a'));
    expect(pr.did).toEqual([]);
    expect(pr.state.waitsFor).toBe('off');
    pr.state = { ...pr.state, sendNow: true };
    pr.read(red('a'));
    pr.free().later(HOUR).read(red('a'));
    expect(pr.did).toEqual(['send']);
  });

  it('sends the same news again after the limit that cut its turn off, as the next try', () => {
    const pr = new Followed().settle(red('a'));
    pr.facts = {
      ...pr.facts,
      gate: { open: false, waitsFor: 'usage_limit', until: START + HOUR },
    };
    pr.later(MINUTE).read(red('a'));
    pr.free().later(HOUR).read(red('a'));
    expect(pr.did).toEqual(['send', 'send']);
    expect(pr.state.tries).toBe(2);
  });

  it('calls the user instead of a thread whose folder is gone or whose turn failed to start three times', () => {
    const gone = new Followed();
    gone.facts = { ...gone.facts, gate: { open: false, waitsFor: null } };
    expect(gone.settle(red('a')).did).toEqual(['call:folder']);
    const dead = new Followed();
    dead.state = { ...dead.state, startFailures: 3 };
    expect(dead.settle(red('a')).did).toEqual(['call:start_failed']);
  });

  it('tells of passed checks once for a commit, whatever they do after, and again for the next one', () => {
    const pr = new Followed().settle(green('a'));
    pr.working().later(MINUTE).read(green('a'));
    pr.free().later(HOUR).settle(green('a'));
    expect(pr.did).toEqual(['green']);
    pr.settle(red('a')).settle(green('a'));
    expect(pr.did).toEqual(['green', 'send']);
    pr.settle(green('b'));
    expect(pr.did).toEqual(['green', 'send', 'green']);
  });

  it('says nothing of a draft whose checks were all skipped, and tells once they pass on the same commit', () => {
    const skipped = reading([check('unit', 'skipped')], {
      headSha: 'a',
      draft: true,
    });
    const pr = new Followed().settle(skipped);
    pr.later(HOUR).read(skipped);
    expect(pr.did).toEqual([]);
    pr.settle(green('a')).later(HOUR).read(green('a'));
    expect(pr.did).toEqual(['green']);
  });

  it('tells of passed checks where the failure told before was only run again', () => {
    const pr = new Followed().settle(red('a')).settle(green('a'));
    expect(pr.did).toEqual(['send', 'green']);
  });

  it('holds passed checks back until the turn at work is over', () => {
    const pr = new Followed().working().settle(green('a'));
    expect(pr.did).toEqual([]);
    expect(pr.state).toMatchObject({ phase: 'watching', waitsFor: null });
    pr.free().read(green('a'));
    expect(pr.did).toEqual(['green']);
  });

  it.each<[string, (pr: Followed) => void]>([
    [
      'while fixing is off',
      (pr) => {
        pr.facts = { ...pr.facts, fixOn: false };
      },
    ],
    [
      'to a thread the user stopped',
      (pr) => {
        pr.facts = {
          ...pr.facts,
          gate: { open: false, waitsFor: 'stopped', until: null },
        };
      },
    ],
    [
      'to a thread whose folder is gone',
      (pr) => {
        pr.facts = { ...pr.facts, gate: { open: false, waitsFor: null } };
      },
    ],
    ['after a week without the user', (pr) => pr.later(8 * DAY)],
    [
      'once its turn failed to start three times',
      (pr) => {
        pr.state = { ...pr.state, startFailures: 3 };
      },
    ],
  ])('sends no passed checks %s, and calls nobody', (_why, hold) => {
    const pr = new Followed();
    hold(pr);
    pr.settle(green('a'));
    expect(pr.did).toEqual([]);
  });

  it('leaves a stopped thread alone even after a week', () => {
    const pr = new Followed();
    pr.facts = {
      ...pr.facts,
      gate: { open: false, waitsFor: 'stopped', until: null },
    };
    pr.later(8 * DAY).settle(red('a'));
    expect(pr.did).toEqual([]);
    expect(pr.state).toMatchObject({ phase: 'waiting', waitsFor: 'stopped' });
  });
});
