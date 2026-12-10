import { describe, expect, it } from 'vitest';

import { withSynonymProperties } from '../../../utils/tool-arg-synonyms';
import type { McpListContext, McpTool, McpToolListing } from '../mcp.types';
import { apiIndex, describeFunction, offeredFunctions } from './api-catalog';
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

  it('indexes each function by its name alone, leaving its description to describe', () => {
    const functions = offeredFunctions([tool([listTasks])], context);
    expect(apiIndex(functions)).toBe('geniro.list_tasks(input)');
  });

  it('names the keys a function cannot do without, a key a synonym may stand in for included', () => {
    const callAgent: McpToolListing = {
      name: 'call_agent',
      description: 'Invoke another member.',
      inputSchema: withSynonymProperties(
        {
          type: 'object',
          properties: {
            agent: { type: 'string', description: 'The callee.' },
            message: { type: 'string', description: 'The task.' },
            title: { type: 'string', description: 'Why.' },
          },
          required: ['agent', 'message'],
        },
        { agent_id: 'agent' },
      ),
    };
    const functions = offeredFunctions([tool([callAgent, listTasks])], context);
    expect(apiIndex(functions).split('\n')).toEqual([
      'geniro.call_agent({agent, message})',
      'geniro.list_tasks(input)',
    ]);
  });

  it('names the entry keys of a list of objects a function takes, required or not', () => {
    const goals: McpToolListing = {
      name: 'goals',
      description: 'Record the goals.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string' },
          goals: {
            type: 'array',
            items: withSynonymProperties(
              {
                type: 'object',
                properties: {
                  text: { type: 'string', description: 'The goal.' },
                  source: { type: 'string' },
                },
                required: ['text', 'source'],
              },
              { title: 'text' },
            ),
          },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['action'],
      },
    };
    const functions = offeredFunctions([tool([goals])], context);
    expect(apiIndex(functions)).toBe(
      'geniro.goals({action, goals?: [{text, source}]})',
    );
  });

  it('names at most four entry keys of a list of objects, then an ellipsis', () => {
    const report: McpToolListing = {
      name: 'report',
      description: 'File a report.',
      inputSchema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: Object.fromEntries(
                ['id', 'title', 'change', 'evidence', 'risk'].map((key) => [
                  key,
                  { type: 'string' },
                ]),
              ),
              required: ['id', 'title', 'change', 'evidence', 'risk'],
            },
          },
        },
        required: ['items'],
      },
    };
    const functions = offeredFunctions([tool([report])], context);
    expect(apiIndex(functions)).toBe(
      'geniro.report({items: [{id, title, change, evidence, …}]})',
    );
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
