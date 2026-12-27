import { describe, expect, it } from 'vitest';

import { CHAT_APPROVAL_MODES, HOST_BOARD_TOOLS } from '../../agents/chat.types';
import { AgentKind } from '../../runs/runs.types';
import {
  BOARD_LIST_TASKS_MAX_LIMIT,
  TASK_DESCRIPTION_MAX,
  TASK_PRIORITIES,
  TASK_RUN_CONFIG_FIELDS,
  TASK_STATUSES,
  TASK_TITLE_MAX,
} from '../tasks.types';
import { BOARD_TOOLS, boardToolArgs } from './board-tools';

const tool = (name: string) => BOARD_TOOLS.find((t) => t.name === name)!;

describe('BOARD_TOOLS — the listing is the whole manual', () => {
  it('tells an agent writing a card how a file link chooses the viewer or Finder', () => {
    const update = tool('update_task').inputSchema.properties as Record<
      string,
      { description: string }
    >;
    const create = tool('create_task').inputSchema.properties as Record<
      string,
      { description: string }
    >;
    for (const text of [
      update.report?.description,
      update.description?.description,
      create.description?.description,
    ]) {
      expect(text).toContain('[name](/full/path)');
      expect(text).toContain('`open:` or `reveal:` before the path');
    }
  });

  it('defines exactly the board tools the MCP host dispatches', () => {
    expect(BOARD_TOOLS.map((t) => t.name)).toEqual([...HOST_BOARD_TOOLS]);
  });

  it('spells every column, priority, approval mode and agent, and the bounds, in the writers’ schemas', () => {
    // An agent that never saw this repository must fill every field from it.
    for (const name of ['create_task', 'update_task']) {
      const schema = JSON.stringify(tool(name).inputSchema);
      for (const value of [
        ...TASK_STATUSES,
        ...TASK_PRIORITIES,
        ...CHAT_APPROVAL_MODES,
        ...Object.values(AgentKind),
      ]) {
        expect(schema, `${name} never names ${value}`).toContain(`"${value}"`);
      }
      expect(schema).toContain(`1–${TASK_TITLE_MAX} characters`);
      expect(schema).toContain(`${TASK_DESCRIPTION_MAX}`);
      expect(schema).toMatch(/YYYY-MM-DD/);
      // Every column says what it MEANS, not only its name.
      expect(schema).toContain('`in_review` = ');
    }
    const create = tool('create_task');
    expect(create.inputSchema.required).toEqual(['project', 'type', 'title']);
    expect(JSON.stringify(create.inputSchema)).toContain('Default `backlog`');
    expect(create.description).toContain(TASK_RUN_CONFIG_FIELDS.join(', '));
    expect(JSON.stringify(tool('list_tasks').inputSchema)).toContain(
      `"maximum":${BOARD_LIST_TASKS_MAX_LIMIT}`,
    );
  });

  it('tells the agent working a card that only an armed autopilot’s intake is closed to it', () => {
    const { description } = tool('update_task');

    expect(description).toContain(
      'may go to any column except a `backlog` or `todo` an ARMED autopilot takes work from',
    );
  });

  it('accepts exactly the arguments each schema lists', () => {
    expect(boardToolArgs('list_projects')).toEqual(['project', 'include']);
    expect(boardToolArgs('get_task')).toEqual([
      'task',
      'key',
      'task_id',
      'taskId',
      'id',
    ]);
    expect(boardToolArgs('update_task').slice(0, 4)).toEqual([
      'task',
      'key',
      'task_id',
      'taskId',
    ]);
    expect(boardToolArgs('update_task')).toEqual(
      expect.arrayContaining(['status', 'fromStatus', 'report']),
    );
    expect(boardToolArgs('create_task')).not.toContain('runId');
    expect(boardToolArgs('delete_task')).toEqual(['task']);
    expect(tool('delete_task').inputSchema.required).toEqual(['task']);
  });
});
