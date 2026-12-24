import {
  ProtocolError,
  ProtocolErrorCode,
  type Tool,
} from '@modelcontextprotocol/client';
import { describe, expect, it } from 'vitest';

import {
  argumentsRefused,
  unknownToolText,
  withSignature,
} from './tool-refusal';

function tool(name: string, description = ''): Tool {
  return { name, description, inputSchema: { type: 'object' } };
}

const LINEAR = [
  tool('CreateIssue', 'Create a new issue.'),
  tool('ListIssues', 'List issues.\nPaginated.'),
  tool('ListTeams', 'List teams.'),
  tool('RetrieveEntities', 'Retrieve entities by ID, such as an issue.'),
  tool('UpdateIssue', 'Update an issue.'),
];

describe('unknownToolText', () => {
  it('names the tools whose name or description shares the asked words, best first, with their first lines', () => {
    expect(unknownToolText('linear', 'get_issue', LINEAR)).toBe(
      [
        'linear has no tool get_issue. Closest:',
        '- CreateIssue — Create a new issue.',
        '- ListIssues — List issues.',
        '- UpdateIssue — Update an issue.',
        '- RetrieveEntities — Retrieve entities by ID, such as an issue.',
      ].join('\n'),
    );
  });

  it('lists every name when nothing is close', () => {
    expect(unknownToolText('linear', 'send_email', LINEAR)).toBe(
      'linear has no tool send_email. Its tools: CreateIssue, ListIssues, ListTeams, RetrieveEntities, UpdateIssue',
    );
  });

  it('does not call a tool close for sharing only a verb', () => {
    expect(unknownToolText('linear', 'list_comments', LINEAR)).toContain(
      'Its tools:',
    );
  });

  it('names at most five tools and cuts a long name list short', () => {
    const many = Array.from({ length: 400 }, (_, index) =>
      tool(`issue_tool_number_${index}`),
    );

    expect(unknownToolText('big', 'issue', many).split('\n- ')).toHaveLength(6);
    expect(unknownToolText('big', 'nothing_here', many)).toMatch(
      / and \d+ more$/,
    );
  });
});

describe('withSignature', () => {
  it('cuts the signature it appends at 2000 characters', () => {
    const wide: Tool = {
      name: 'wide',
      inputSchema: {
        type: 'object',
        properties: Object.fromEntries(
          Array.from({ length: 200 }, (_, index) => [
            `field_${index}`,
            { type: 'string' },
          ]),
        ),
      },
    };

    const [, signature] = withSignature('refused', 'linear', wide).split(
      'Its signature:\n',
    );
    expect(signature).toHaveLength(2000);
    expect(signature).toMatch(/…$/);
  });
});

describe('argumentsRefused', () => {
  it('reads the wordings MCP servers refuse arguments with', () => {
    for (const said of [
      'MCP error -32602: Input validation error: Invalid arguments for tool SearchEntities',
      "Input validation error: 'queries' is a required property",
      '1 validation error for call\nqueries\n  Missing required argument',
      'body failed validation: body.title should be defined',
      'invalid params: unexpected additional properties',
    ]) {
      expect(argumentsRefused(said, undefined)).toBe(true);
    }
  });

  it('reads the invalid-params code a server threw', () => {
    expect(
      argumentsRefused(
        'linear: nope',
        new ProtocolError(ProtocolErrorCode.InvalidParams, 'nope'),
      ),
    ).toBe(true);
  });

  it('leaves a failure that is not about the arguments alone', () => {
    for (const said of [
      'Issue ABC-1 was not found',
      'You do not have permission to read this project',
      "Structured content does not match the tool's output schema: invalid type",
    ]) {
      expect(argumentsRefused(said, undefined)).toBe(false);
    }
  });
});
