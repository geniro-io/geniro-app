import { describe, expect, it } from 'vitest';

import {
  BUILDER_CHAT_ANALYSED_RUNS,
  HOST_ANALYZED_THREAD_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_READ_TEAMS_TOOL,
  HOST_RECOMMENDATIONS_TOOL,
  HOST_TEAM_CHANGE_TOOL,
} from '../../agents/chat.types';
import { ApprovalModeSchema } from '../teams.types';
import { composeTeamChatInstructions } from './team-chat-instructions';

const LIBRARY = '/Users/x/Library/Application Support/Geniro/teams';

const BRIEF = composeTeamChatInstructions({
  path: `${LIBRARY}/dev-team.team.yaml`,
  slug: 'dev-team',
  name: 'Dev Team',
  schemaPath: `${LIBRARY}/.team.schema.json`,
  memory: true,
  inLibrary: true,
});

describe('composeTeamChatInstructions', () => {
  it('names the one file this chat edits, in full', () => {
    expect(BRIEF).toContain(`${LIBRARY}/dev-team.team.yaml`);
  });

  // The structure reference is the whole defence against a field list that
  // drifts from the validator, so the brief must actually hand it over.
  it('points at the generated schema for the structure', () => {
    expect(BRIEF).toContain(`${LIBRARY}/.team.schema.json`);
  });

  it('names the slug the team tools know it by', () => {
    expect(BRIEF).toContain('slug `dev-team`');
  });

  it('tells the agent to propose every change on a card, never write it or only describe it', () => {
    expect(BRIEF).toMatch(
      new RegExp(
        `Make every change by proposing it with ${HOST_PROPOSE_TEAM_TOOL}, never\\s+by writing the file yourself`,
      ),
    );
    expect(BRIEF).toMatch(/An edit you\s+only\s+describe\s+never\s+happens/);
  });

  it('tells the agent any team or project is within reach, whether or not the chat is bound to one', () => {
    const other = {
      projectId: 'p2',
      projectName: 'Billing',
      path: `${LIBRARY}/overlays/dev-team/p2.overlay.yaml`,
      active: true,
    };
    const shared = composeTeamChatInstructions({
      path: `${LIBRARY}/dev-team.team.yaml`,
      slug: 'dev-team',
      name: 'Dev Team',
      schemaPath: `${LIBRARY}/.team.schema.json`,
      memory: true,
      inLibrary: true,
      otherOverlays: [other],
    });

    for (const brief of [BRIEF, shared]) {
      const editing = brief.slice(0, brief.indexOf('<team-analysis>'));
      expect(editing).toContain('CHANGING ANY TEAM OR PROJECT');
      expect(editing).toContain('`replaces` (its slug)');
      expect(editing).toContain('`overlayProjectId`');
      expect(editing).toContain('`project` (its id) or `team` (its slug)');
      expect(editing).not.toContain('This chat changes only this');
      expect(editing).not.toContain('never edit them here');
    }
    expect(shared).toContain('- Billing');
  });

  it('tells the agent what goes where, and offers knowledge items only while agents may write it', () => {
    const on = composeTeamChatInstructions({
      path: `${LIBRARY}/dev-team.team.yaml`,
      slug: 'dev-team',
      name: 'Dev Team',
      schemaPath: `${LIBRARY}/.team.schema.json`,
      memory: true,
      knowledge: true,
      inLibrary: true,
    });

    expect(BRIEF).toContain('What goes where:');
    expect(on).toContain('target "knowledge"');
    expect(BRIEF).not.toContain('target "knowledge"');
  });

  it('names the memory target only while the shared memory is on', () => {
    const off = composeTeamChatInstructions({
      path: `${LIBRARY}/dev-team.team.yaml`,
      slug: 'dev-team',
      name: 'Dev Team',
      schemaPath: `${LIBRARY}/.team.schema.json`,
      memory: false,
      inLibrary: true,
    });
    expect(BRIEF).toContain('target "memory"');
    expect(off).not.toContain('target "memory"');
  });
});
