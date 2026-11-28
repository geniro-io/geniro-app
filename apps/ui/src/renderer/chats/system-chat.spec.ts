import { describe, expect, it, vi } from 'vitest';

import {
  isSystemChat,
  openSystemChat,
  SYSTEM_CHAT_LABELS,
  systemChatSubjectOf,
} from './system-chat';

const PLAIN = { systemKind: null, editsTeamSlug: null, editsProjectId: null };

describe('isSystemChat', () => {
  it('tells the five system kinds from an ordinary chat', () => {
    expect(isSystemChat(PLAIN)).toBe(false);
    for (const kind of Object.keys(SYSTEM_CHAT_LABELS)) {
      expect(isSystemChat({ systemKind: kind as never })).toBe(true);
    }
  });
});

describe('systemChatSubjectOf', () => {
  it('names the page of a builder chat and of a project chat, and of nothing else', () => {
    expect(
      systemChatSubjectOf({
        ...PLAIN,
        systemKind: 'builder',
        editsTeamSlug: 'dev-team',
      }),
    ).toBe('team:dev-team');
    expect(
      systemChatSubjectOf({
        ...PLAIN,
        systemKind: 'project',
        editsProjectId: 'p1',
      }),
    ).toBe('project:p1');
    expect(
      systemChatSubjectOf({ ...PLAIN, systemKind: 'team_analysis' }),
    ).toBeNull();
    expect(systemChatSubjectOf(PLAIN)).toBeNull();
  });
});

describe('openSystemChat', () => {
  it('brings an archived chat back before opening it, and opens a live one as it is', async () => {
    const unarchiveChat = vi.fn(async () => ({}) as never);
    const opened: string[] = [];

    await openSystemChat(
      { unarchiveChat },
      { id: 'shelved', archivedAt: '2026-11-01T00:00:00.000Z' },
      (runId) => opened.push(runId),
    );
    await openSystemChat(
      { unarchiveChat },
      { id: 'live', archivedAt: null },
      (runId) => opened.push(runId),
    );

    expect(unarchiveChat).toHaveBeenCalledTimes(1);
    expect(unarchiveChat).toHaveBeenCalledWith({ runId: 'shelved' });
    expect(opened).toEqual(['shelved', 'live']);
  });
});
