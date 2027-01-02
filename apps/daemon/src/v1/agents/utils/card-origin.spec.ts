import { describe, expect, it } from 'vitest';

import type { AgentEvent } from '../adapters/adapter.types';
import { CLAUDE_QUESTION_TOOL_NAME } from '../adapters/claude/claude.const';
import { mapClaudeMessage } from '../adapters/claude/utils/claude-message.utils';
import { ClaudeSessionCostLedger } from '../adapters/claude/utils/claude-usage.utils';
import { codexApprovalCard } from '../adapters/codex/utils/codex-approval.utils';
import { cliCardOrigin, readCardOrigin } from './card-origin';

/** Which cards an access key may answer, read from what each CLI really sends. */

function claudeOrigin(toolName: string, input: object): string {
  const [request] = mapClaudeMessage(
    {
      type: 'control_request',
      request_id: 'r',
      request: { subtype: 'can_use_tool', tool_name: toolName, input },
    },
    new ClaudeSessionCostLedger(),
  );
  return cliCardOrigin(
    request as Extract<AgentEvent, { type: 'approval_request' }>,
    toolName === CLAUDE_QUESTION_TOOL_NAME,
  );
}

function codexOrigin(method: string, params: object): string {
  const card = codexApprovalCard(method, params, new Map());
  return cliCardOrigin(card!, card!.question);
}

describe('whose card it is', () => {
  it("opens claude's own command to an access key", () => {
    expect(claudeOrigin('Bash', { command: 'ls' })).toBe('cli_command');
  });

  it.each([
    'Read',
    'Write',
    'Edit',
    'NotebookEdit',
    'Grep',
    'ExitPlanMode',
    'WebFetch',
    'mcp__geniro__delete_task',
    'mcp__geniro__execute',
    'mcp__github__merge_pull_request',
    'ToolThatDoesNotExistYet',
  ])("keeps claude's %s for a person in Geniro", (tool) => {
    expect(claudeOrigin(tool, {})).toBe('geniro');
  });

  it('takes a question for one, but never a question for a secret', () => {
    expect(
      claudeOrigin(CLAUDE_QUESTION_TOOL_NAME, {
        questions: [{ question: 'Which?', options: [{ label: 'A' }] }],
      }),
    ).toBe('question');
    const asked = { header: null, options: [], multiSelect: false };
    expect(
      cliCardOrigin(
        {
          questions: [
            { ...asked, question: 'Which?' },
            { ...asked, question: 'Your token?', secret: true },
          ],
        },
        true,
      ),
    ).toBe('geniro');
  });

  it.each([
    [
      'a command',
      'item/commandExecution/requestApproval',
      { itemId: 'c', command: 'npm test', cwd: '/repo' },
      'cli_command',
    ],
    [
      'a file change',
      'item/fileChange/requestApproval',
      { itemId: 'c' },
      'geniro',
    ],
    [
      'a command that would widen the sandbox',
      'item/commandExecution/requestApproval',
      {
        itemId: 'c',
        command: 'ls',
        additionalPermissions: { network: { enabled: true } },
      },
      'geniro',
    ],
    [
      'typing into a running command',
      'item/commandExecution/requestApproval',
      { itemId: 'c', kind: 'writeStdin', command: 'y' },
      'geniro',
    ],
    [
      'a folder of its own to write in',
      'item/fileChange/requestApproval',
      { itemId: 'c', grantRoot: '/' },
      'geniro',
    ],
    [
      'more rights for the session',
      'item/permissions/requestApproval',
      { permissions: { network: { enabled: true } } },
      'geniro',
    ],
  ])('reads codex asking for %s', (_what, method, params, origin) => {
    expect(codexOrigin(method, params)).toBe(origin);
  });

  it('keeps a card that does not say where it came from for a person', () => {
    expect([undefined, 'plan', 'geniro'].map(readCardOrigin)).toEqual([
      'geniro',
      'geniro',
      'geniro',
    ]);
  });
});
