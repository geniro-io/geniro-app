import type { PullRequestReading } from '../../agents/chat.types';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const START = Date.parse('2026-12-20T10:00:00.000Z');
export const iso = (at: number): string => new Date(at).toISOString();

type Check = PullRequestReading['checks']['list'][number];

export const check = (
  name: string,
  state: Check['state'],
  id = `${name}-1`,
): Check => ({ id, name, url: null, required: true, state });

/** What Electron main reports of one pull request. */
export function reading(
  checks: Check[],
  over: Partial<Omit<PullRequestReading, 'checks'>> & {
    checks?: Partial<PullRequestReading['checks']>;
  } = {},
): PullRequestReading {
  const { checks: rest, ...top } = over;
  return {
    host: 'github',
    state: 'open',
    draft: false,
    author: 'ada',
    viewer: 'ada',
    createdAt: iso(START - HOUR),
    updatedAt: iso(START - HOUR),
    headSha: 'sha-1',
    base: 'main',
    conflict: false,
    ...top,
    checks: {
      finished: !checks.some(({ state }) => state === 'running'),
      complete: true,
      run: null,
      list: checks,
      waitsForPress: false,
      cancelled: checks.some(({ state }) => state === 'cancelled'),
      ...rest,
    },
  };
}
