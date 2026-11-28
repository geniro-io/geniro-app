import { describe, expect, it } from 'vitest';

import { systemChatKindOf } from './system-chat-kind';

const PLAIN = {
  teamId: null,
  analysisPurpose: null,
  analysisSourceRunId: null,
  analysisTeamSlug: null,
  editsTeamSlug: null,
  editsProjectId: null,
  commandCenter: null,
} as const;

describe('systemChatKindOf', () => {
  it.each([
    [{ analysisSourceRunId: 'src' }, 'thread_analysis'],
    [
      { analysisSourceRunId: 'src', analysisPurpose: 'review' },
      'thread_analysis',
    ],
    [{ analysisTeamSlug: 'dev-team' }, 'team_analysis'],
    [{ analysisPurpose: 'system' }, 'system_analysis'],
    [{ editsTeamSlug: 'dev-team' }, 'builder'],
    [{ editsTeamSlug: 'dev-team', editsProjectId: 'p1' }, 'builder'],
    [{ editsProjectId: 'p1' }, 'project'],
  ] as const)('names %o a %s', (fields, kind) => {
    expect(systemChatKindOf({ ...PLAIN, ...fields })).toBe(kind);
  });

  it.each([
    [{}],
    [{ teamId: 'team-1' }],
    [{ commandCenter: true }],
    [{ analysisSourceRunId: 'src', analysisPurpose: 'lessons' }],
    [{ analysisSourceRunId: 'src', analysisPurpose: 'lessons_check' }],
  ] as const)('leaves %o out of the System section', (fields) => {
    expect(systemChatKindOf({ ...PLAIN, ...fields })).toBeNull();
  });
});
