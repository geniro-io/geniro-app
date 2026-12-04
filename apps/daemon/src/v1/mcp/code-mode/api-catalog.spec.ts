import { describe, expect, it } from 'vitest';

import type { McpListContext, McpTool, McpToolListing } from '../mcp.types';
import {
  apiIndex,
  describeFunction,
  firstSentence,
  offeredFunctions,
} from './api-catalog';
import { SCRIPT_RESULT_FORMAT } from './script-result';

const context: McpListContext = {
  runId: 'run-1',
  memberId: 'agent',
  conversationId: null,
};

function tool(listings: McpToolListing[]): McpTool {
  return {
    names: () => listings.map((listing) => listing.name),
    handles: (name) => listings.some((listing) => listing.name === name),
    list: () => listings,
    call: () => Promise.resolve({ content: [], isError: false }),
  };
}

const listTasks: McpToolListing = {
  name: 'list_tasks',
  description: 'List the board tasks. Filters by project.\nMore lines.',
  inputSchema: {
    type: 'object',
    properties: { project_id: { type: 'string' } },
    required: [],
  },
};

describe('api catalog', () => {
  it('offers what each tool lists for this asker, never execute itself', () => {
    const functions = offeredFunctions(
      [
        tool([listTasks]),
        tool([]),
        tool([{ ...listTasks, name: 'execute', description: 'Run a script.' }]),
      ],
      context,
    );
    expect([...functions.keys()]).toEqual(['list_tasks']);
  });

  it('indexes each function by its first sentence', () => {
    const functions = offeredFunctions([tool([listTasks])], context);
    expect(apiIndex(functions)).toBe(
      'geniro.list_tasks(input) — List the board tasks.',
    );
    expect(firstSentence('x'.repeat(400))).toHaveLength(160);
  });

  it('describes a function by its input type, what it resolves with and the whole description', () => {
    const functions = offeredFunctions([tool([listTasks])], context);
    const fn = functions.get('list_tasks');
    expect(fn).toBeDefined();
    expect(describeFunction('list_tasks', fn!)).toBe(
      `geniro.list_tasks(input: {\n  project_id?: string;\n}): Promise<unknown>\n${SCRIPT_RESULT_FORMAT}\n\nList the board tasks. Filters by project.\nMore lines.`,
    );
  });
});
