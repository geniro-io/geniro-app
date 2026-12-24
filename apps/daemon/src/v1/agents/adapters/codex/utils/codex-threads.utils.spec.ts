import { describe, expect, it } from 'vitest';

import {
  codexThreadHistory,
  codexThreadMessageIds,
  codexThreadUserTexts,
  readCodexThreads,
} from './codex-threads.utils';

describe('readCodexThreads', () => {
  it('titles a thread by its name, else its opening line, and stamps in ms', () => {
    expect(
      readCodexThreads({
        data: [
          {
            id: '01a0900a-5350-7b52-9c5e-7edf51a32916',
            name: 'Find the best base spots',
            preview: 'Tell me the best places…',
            cwd: '/Users/x/game',
            createdAt: 1789122990,
            updatedAt: 1789129340,
          },
          {
            id: '01a08b53-31c7-7ba2-a6af-9235c634224c',
            name: null,
            preview: '\nHow do I leave this Slack channel?\nmore',
            cwd: '/Users/x',
            createdAt: 1789043880,
            updatedAt: null,
          },
          { name: 'no id' },
        ],
        nextCursor: null,
      }),
    ).toEqual([
      {
        id: '01a0900a-5350-7b52-9c5e-7edf51a32916',
        cwd: '/Users/x/game',
        title: 'Find the best base spots',
        updatedAt: 1789129340_000,
        snippet: null,
      },
      {
        id: '01a08b53-31c7-7ba2-a6af-9235c634224c',
        cwd: '/Users/x',
        title: 'How do I leave this Slack channel?',
        updatedAt: 1789043880_000,
        snippet: null,
      },
    ]);
  });
});

describe('codexThreadHistory', () => {
  /** A `thread/read` shape as read live: a user message, a search, a reply. */
  const RESULT = {
    thread: {
      id: 't',
      turns: [
        {
          id: 'u1',
          items: [
            {
              type: 'userMessage',
              id: 'um',
              content: [
                {
                  type: 'text',
                  text: 'Where should I build?',
                  text_elements: [],
                },
                { type: 'localImage', path: '/tmp/map.png' },
              ],
            },
            {
              type: 'webSearch',
              id: 'ws',
              query: 'satisfactory resource map',
            },
            {
              type: 'agentMessage',
              id: 'am',
              text: 'Near the northern forest.',
              phase: 'final_answer',
            },
          ],
        },
      ],
    },
  };

  it('replays the user’s words, the tool calls and the answers in order', () => {
    expect(codexThreadHistory(RESULT, 100)).toEqual({
      events: [
        { type: 'user_message', text: 'Where should I build?' },
        {
          type: 'tool_call',
          id: 'ws',
          name: 'web_search',
          input: { query: 'satisfactory resource map' },
          kind: 'fetch',
        },
        {
          type: 'tool_result',
          id: 'ws',
          name: 'web_search',
          result: null,
          isError: false,
        },
        { type: 'text', text: 'Near the northern forest.' },
      ],
      droppedBefore: 0,
    });
  });

  it('keeps the newest rows under the limit and counts what it left out', () => {
    const history = codexThreadHistory(RESULT, 1);
    expect(history?.events).toEqual([
      { type: 'text', text: 'Near the northern forest.' },
    ]);
    expect(history?.droppedBefore).toBe(3);
  });

  it('answers null for a reply carrying no thread', () => {
    expect(codexThreadHistory({}, 10)).toBeNull();
  });

  it('shows only the words of a message that invoked a skill, never the skill item', () => {
    const history = codexThreadHistory(
      {
        thread: {
          turns: [
            {
              items: [
                {
                  type: 'userMessage',
                  id: 'um',
                  content: [
                    {
                      type: 'skill',
                      name: 'proj-probe',
                      path: '/repo/.codex/skills/proj-probe/SKILL.md',
                    },
                    { type: 'text', text: '/proj-probe', text_elements: [] },
                  ],
                },
              ],
            },
          ],
        },
      },
      10,
    );
    expect(history?.events).toEqual([
      { type: 'user_message', text: '/proj-probe' },
    ]);
  });
});

describe('codexThreadUserTexts', () => {
  const userMessage = (text: string) => ({
    type: 'userMessage',
    id: 'um',
    content: [{ type: 'text', text, text_elements: [] }],
  });

  it('reads the user’s words of every turn, oldest first', () => {
    expect(
      codexThreadUserTexts({
        thread: {
          id: 't',
          turns: [
            { id: 'u1', items: [userMessage('go')] },
            {
              id: 'u2',
              items: [
                { type: 'agentMessage', id: 'am', text: 'hi' },
                userMessage('again'),
              ],
            },
          ],
        },
      }),
    ).toEqual(['go', 'again']);
  });

  it.each([
    { name: 'no turns', turns: [] },
    { name: 'a turn with no items', turns: [{ id: 'u1', items: [] }] },
    {
      name: 'a turn with only the agent’s words',
      turns: [
        { id: 'u1', items: [{ type: 'agentMessage', id: 'am', text: 'hi' }] },
      ],
    },
    {
      name: 'a user message with no text',
      turns: [{ id: 'u1', items: [userMessage('')] }],
    },
  ])('holds none with $name', ({ turns }) => {
    expect(codexThreadUserTexts({ thread: { id: 't', turns } })).toEqual([]);
  });

  it('answers null for a reply carrying no thread', () => {
    expect(codexThreadUserTexts({})).toBeNull();
  });
});

it('names a message of pictures alone by the id its turn was started with (recorded 0.177.4)', () => {
  const result = {
    thread: {
      id: 't',
      turns: [
        {
          items: [
            {
              type: 'userMessage',
              id: 'um',
              clientId: 'row-1',
              content: [
                { type: 'localImage', detail: null, path: '/att/pic.png' },
                { type: 'text', text: '', text_elements: [] },
              ],
            },
            { type: 'agentMessage', id: 'am', text: 'done' },
          ],
        },
      ],
    },
  };
  expect(codexThreadMessageIds(result)).toEqual(['row-1']);
  expect(codexThreadUserTexts(result)).toEqual(['']);
  expect(codexThreadMessageIds({})).toEqual([]);
});
