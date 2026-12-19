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
    expect(apiIndex(functions)).toBe('list_tasks(input)');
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
      'call_agent({agent, message})',
      'list_tasks(input)',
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
      'goals({action, goals?: [{text, source}]})',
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
      'report({items: [{id, title, change, evidence, …}]})',
    );
  });

  it('lists a function with the shape and the note its own tool words, never touching a sibling function of the entry', () => {
    const memorySave: McpToolListing = {
      name: 'memory_save',
      description: 'Save one fact.',
      inputSchema: {
        type: 'object',
        properties: { title: { type: 'string' }, body: { type: 'string' } },
        required: ['title', 'body'],
      },
    };
    const entry: McpTool = {
      ...tool([memorySave, listTasks]),
      indexHint: (name) =>
        name === 'memory_save'
          ? {
              input: '{title: string /* one line */, body: string}',
              note: 'details go in body',
            }
          : null,
    };
    const functions = offeredFunctions([entry], context);
    expect(apiIndex(functions).split('\n')).toEqual([
      'memory_save({title: string /* one line */, body: string}) — details go in body',
      'list_tasks(input)',
    ]);
  });

  it('adds a note beside the keys the schema needs when the hint words no shape of its own', () => {
    const entry: McpTool = {
      ...tool([listTasks]),
      indexHint: () => ({ note: 'filter by project_id' }),
    };
    expect(apiIndex(offeredFunctions([entry], context))).toBe(
      'list_tasks(input) — filter by project_id',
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
