import { createContext } from 'react';

import type { CliKind } from '../../shared/contracts';

/** A member's CLI settings, as the run's team copy holds them. */
export interface MemberCliSettings {
  agent: CliKind;
  model: string | null;
  effort: string | null;
  configDir: string | null;
}

/**
 * How the member's conversation goes on under new settings. TWIN of the
 * daemon's `sessionMoveOf` (`teams/utils/run-member-settings.ts`): a session
 * lives in the CLI that wrote it and under its profile, so another profile of
 * the same CLI carries it over, and another CLI starts a new session.
 */
export type SessionMove = 'same' | 'carry' | 'fresh';

export function sessionMoveOf(
  before: MemberCliSettings,
  after: MemberCliSettings,
): SessionMove {
  if (before.agent !== after.agent) {
    return 'fresh';
  }
  return before.configDir === after.configDir ? 'same' : 'carry';
}

export function settingsChanged(
  before: MemberCliSettings,
  after: MemberCliSettings,
): boolean {
  return (
    before.agent !== after.agent ||
    before.model !== after.model ||
    before.effort !== after.effort ||
    before.configDir !== after.configDir
  );
}

/** What the change does to the conversation, said before it is applied. */
export function sessionMoveNote(move: SessionMove): string {
  switch (move) {
    case 'same':
      return 'Applies from its next turn, in the same conversation.';
    case 'carry':
      return 'Applies from its next turn. Its conversation moves to the new profile; if the CLI cannot move it, a new session starts with the conversation so far.';
    case 'fresh':
      return 'Applies from its next turn. Another CLI cannot open this conversation, so a new session starts with the conversation so far.';
  }
}

/** Opens the change of one member's CLI settings, in a team run. Null elsewhere. */
export const MemberSettingsContext = createContext<
  ((memberId: string) => void) | null
>(null);
