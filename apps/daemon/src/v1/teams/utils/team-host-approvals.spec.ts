import { describe, expect, it } from 'vitest';

import { teamApprovesHostTool } from './team-host-approvals';

const SERVER = 'geniro-ab12cd34';
const named = (tool: string): string => `mcp__${SERVER}__${tool}`;

describe('teamApprovesHostTool', () => {
  it('approves the tools a team member calls at every level, execute included', () => {
    for (const tool of [
      'memory_search',
      'knowledge_read',
      'flag_issue',
      'ask_user_question',
      'milestone',
      'notify_user',
      'browser_open',
      'propose_team',
      'save_project_instructions',
      'execute',
    ]) {
      expect(teamApprovesHostTool(SERVER, named(tool))).toBe(true);
    }
  });

  it("leaves every other tool, and another server's, to the member's approval mode", () => {
    expect(teamApprovesHostTool(SERVER, named('delete_task'))).toBe(false);
    expect(teamApprovesHostTool(SERVER, named('call_agent'))).toBe(false);
    expect(teamApprovesHostTool(SERVER, 'mcp__other__execute')).toBe(false);
  });
});
