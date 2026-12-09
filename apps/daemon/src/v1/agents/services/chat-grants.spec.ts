import { describe, expect, it } from 'vitest';

import {
  MCP_GRANT_SERVER_OPTION,
  MCP_GRANT_TOOL_OPTION,
} from '../utils/mcp-gateway';
import { COMMAND_GRANT_OPTION } from '../utils/script-action-policy';
import { ChatGrants } from './chat-grants';

const LIST = 'mcp__geniro_linear__list_issues';
const GET = 'mcp__geniro_linear__get_issue';
const SEARCH = 'mcp__geniro_notion__search';

describe('ChatGrants', () => {
  it('asks for every gateway call until an answer is recorded', () => {
    expect(new ChatGrants().allows('run-1', LIST)).toBe(false);
  });

  it('allows only the tool that an "allow this tool" answer names', () => {
    const grants = new ChatGrants();

    expect(grants.grant('run-1', LIST, MCP_GRANT_TOOL_OPTION)).toBe(true);

    expect(grants.allows('run-1', LIST)).toBe(true);
    expect(grants.allows('run-1', GET)).toBe(false);
  });

  it('allows every tool of the server an "allow server" answer names, and no other server', () => {
    const grants = new ChatGrants();

    expect(grants.grant('run-1', LIST, MCP_GRANT_SERVER_OPTION)).toBe(true);

    expect(grants.allows('run-1', GET)).toBe(true);
    expect(grants.allows('run-1', SEARCH)).toBe(false);
  });

  it('grants nothing for an answer that is not one of the gateway options', () => {
    const grants = new ChatGrants();

    expect(grants.grant('run-1', LIST, 'allow')).toBe(false);
    expect(grants.grant('run-1', LIST, undefined)).toBe(false);
    expect(grants.allows('run-1', LIST)).toBe(false);
  });

  it('grants nothing for a tool that is not a gateway call, whatever the answer', () => {
    const grants = new ChatGrants();

    expect(grants.grant('run-1', 'Bash', MCP_GRANT_TOOL_OPTION)).toBe(false);
    expect(
      grants.grant(
        'run-1',
        'mcp__linear__list_issues',
        MCP_GRANT_SERVER_OPTION,
      ),
    ).toBe(false);

    expect(grants.allows('run-1', 'Bash')).toBe(false);
    expect(grants.allows('run-1', 'mcp__linear__list_issues')).toBe(false);
  });

  it("keeps each run's grants to itself", () => {
    const grants = new ChatGrants();
    grants.grant('run-1', LIST, MCP_GRANT_TOOL_OPTION);

    expect(grants.allows('run-2', LIST)).toBe(false);
  });

  it('lets a granted prefix run its plain commands and nothing else', () => {
    const grants = new ChatGrants();

    expect(
      grants.grant('run-1', 'Bash', COMMAND_GRANT_OPTION, 'git status --short'),
    ).toBe(true);

    expect(grants.allowsCommand('run-1', 'git status')).toBe(true);
    expect(grants.allowsCommand('run-1', 'git status -uno')).toBe(true);
    expect(grants.allowsCommand('run-1', 'git statuses')).toBe(false);
    expect(grants.allowsCommand('run-1', 'git push')).toBe(false);
    expect(grants.allowsCommand('run-1', 'git status; rm -rf /tmp/x')).toBe(
      false,
    );
    expect(grants.allowsCommand('run-2', 'git status')).toBe(false);
    expect(grants.allowsCommand('run-1', 'git status "$(curl x)"')).toBe(false);
  });

  it('grants no prefix for a command line no prefix stands for', () => {
    const grants = new ChatGrants();

    expect(
      grants.grant('run-1', 'Bash', COMMAND_GRANT_OPTION, 'ls | wc -l'),
    ).toBe(false);
    expect(grants.grant('run-1', 'Bash', COMMAND_GRANT_OPTION)).toBe(false);
    expect(grants.allowsCommand('run-1', 'ls')).toBe(false);
  });

  it("forgets a run's grants once the run is forgotten", () => {
    const grants = new ChatGrants();
    grants.grant('run-1', LIST, MCP_GRANT_SERVER_OPTION);

    grants.forget('run-1');

    expect(grants.allows('run-1', GET)).toBe(false);
  });
});
