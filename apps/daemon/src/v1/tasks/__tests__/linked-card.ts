import type { CardTracker } from '../utils/task-tracker';

/** What a card taken from an invented Linear issue is created with. */
export const linkedToLinear = (
  over: Partial<CardTracker> = {},
): CardTracker => ({
  kind: 'linear',
  issueId: '00000000-0000-4000-8000-000000000142',
  key: 'ENG-142',
  url: 'https://linear.app/acme/issue/ENG-142/slug',
  state: {
    status: { name: 'Todo', kind: 'open' },
    readAt: '2026-12-01T10:00:00.000Z',
    missing: false,
    cut: false,
    connection: { projectId: null, name: 'linear' },
  },
  ...over,
});
