import { describe, expect, it } from 'vitest';

import { CHAT_APPROVAL_MODES, HOST_BOARD_TOOLS } from '../../agents/chat.types';
import { AgentKind } from '../../runs/runs.types';
import {
  BOARD_LIST_TASKS_MAX_LIMIT,
  TASK_DESCRIPTION_MAX,
  TASK_FILES_MAX,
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
    expect(create.inputSchema.required).toEqual(['project', 'title']);
    expect(JSON.stringify(create.inputSchema)).toContain('Default `backlog`');
    expect(create.description).toContain(TASK_RUN_CONFIG_FIELDS.join(', '));
    expect(JSON.stringify(tool('list_tasks').inputSchema)).toContain(
      `"maximum":${BOARD_LIST_TASKS_MAX_LIMIT}`,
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

  it('says a folder set in the same call counts from the next, and that an over-long file list refuses the whole call', () => {
    const argOf = (name: string, arg: string) =>
      (
        tool(name).inputSchema.properties as Record<
          string,
          { description: string }
        >
      )[arg]!.description;
    const sameCall =
      "the card's own folder or worktree as they were before this call (a `folder` set in the same call counts " +
      'from the next call';
    for (const name of ['create_task', 'update_task']) {
      expect(argOf(name, 'files')).toContain(sameCall);
      expect(argOf(name, 'files')).toContain(
        `a list of more than ${TASK_FILES_MAX} paths refuses the whole call and copies nothing`,
      );
    }
    expect(argOf('update_task', 'report')).toContain(sameCall);
  });
});
