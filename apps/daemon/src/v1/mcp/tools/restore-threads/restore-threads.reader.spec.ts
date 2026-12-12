import { describe, expect, it, vi } from 'vitest';

import {
  type CommandCenterOps,
  HOST_RESTORE_THREADS_TOOL,
  type RestoreThreadsAnswer,
  TELL_THREADS_MAX_TARGETS,
} from '../../../agents/chat.types';
import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type { McpCallContext, McpListContext } from '../../mcp.types';
import {
  readRestoreThreadsArgs,
  restoreThreadsResultText,
} from './restore-threads.reader';
import { RestoreThreadsTool } from './restore-threads.tool';

const LISTING: McpListContext = {
  runId: 'manager-1',
  memberId: 'agent',
  conversationId: null,
};

const CONTEXT = {
  ...LISTING,
  caller: 'agent',
  requestId: 1,
} as McpCallContext;

const RESTORED: RestoreThreadsAnswer = {
  restored: [
    {
      to: 'Unsorted docs',
      handle: 't4',
      runId: 'thread-4',
      title: 'Unsorted docs',
      outcome: 'restored',
      code: null,
    },
  ],
  unresolved: [],
};

function ops(
  overrides: Partial<CommandCenterOps> = {},
): CommandCenterOpsBroker {
  const broker = new CommandCenterOpsBroker();
  broker.install({
    tell: () => Promise.reject(new Error('unused')),
    note: () => Promise.reject(new Error('unused')),
    start: () => Promise.reject(new Error('unused')),
    archive: () => Promise.reject(new Error('unused')),
    restore: () => Promise.resolve(RESTORED),
    read: () => Promise.reject(new Error('unused')),
    resolveThread: () => Promise.reject(new Error('unused')),
    ...overrides,
  });
  return broker;
}

function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]!.text;
}

function managed(): CommandCenterBroker {
  const managers = new CommandCenterBroker();
  managers.register('manager-1', 'agent', { managerRunId: 'manager-1' });
  return managers;
}

describe('readRestoreThreadsArgs', () => {
  it('reads the named threads', () => {
    expect(readRestoreThreadsArgs({ threads: ['t4', 'thread-9'] })).toEqual({
      ok: true,
      query: { threads: ['t4', 'thread-9'] },
    });
  });

  it('refuses no thread, too many threads and an unknown key', () => {
    expect(readRestoreThreadsArgs({ threads: [] }).ok).toBe(false);
    expect(
      readRestoreThreadsArgs({
        threads: Array.from(
          { length: TELL_THREADS_MAX_TARGETS + 1 },
          (_, index) => `t${index + 1}`,
        ),
      }).ok,
    ).toBe(false);
    expect(readRestoreThreadsArgs({ threads: ['t4'], start: true }).ok).toBe(
      false,
    );
  });
});

describe('restoreThreadsResultText', () => {
  it('names the restored threads and what archiving ended that restoring does not bring back', () => {
    const text = restoreThreadsResultText(RESTORED);

    expect(text.startsWith(`${JSON.stringify(RESTORED)}\n`)).toBe(true);
    expect(text).toContain(
      'Restored and back on your roster with their history, project, pull request and board card: t4 (Unsorted docs). Nothing was started or sent in them.',
    );
    expect(text).toContain('a turn it was running stays stopped');
    expect(text).toContain('are not restarted');
    expect(text).toContain('it comes back unpinned');
    expect(text).toContain(
      'Tell the user which threads came back and what did not.',
    );
  });

  it('says nothing was restored when a name is unresolved, pointing at the listed ids', () => {
    const unresolved: RestoreThreadsAnswer = {
      restored: [],
      unresolved: [
        {
          to: 'docs',
          code: 'AMBIGUOUS_TARGET',
          candidates: [
            { handle: 't4', runId: 'thread-4', title: 'Unsorted docs' },
            { handle: null, runId: 'thread-7', title: 'Docs cleanup' },
          ],
        },
      ],
    };

    expect(restoreThreadsResultText(unresolved)).toContain(
      'Nothing was restored. Ask the user which threads they meant — the candidates are listed with their ids',
    );
  });

  it('separates a thread that was not archived and a refused one from the restored ones', () => {
    const mixed: RestoreThreadsAnswer = {
      restored: [
        ...RESTORED.restored,
        {
          to: 't2',
          handle: 't2',
          runId: 'thread-2',
          title: 'Docs',
          outcome: 'not_archived',
          code: null,
        },
        {
          to: 'thread-8',
          handle: null,
          runId: 'thread-8',
          title: 'Release',
          outcome: 'refused',
          code: 'RUN_NOT_FOUND',
        },
      ],
      unresolved: [],
    };

    const text = restoreThreadsResultText(mixed);

    expect(text).toContain('Not archived, so left as they were: t2 (Docs).');
    expect(text).toContain('Not restored: Release (RUN_NOT_FOUND).');
  });

  it('claims nothing was brought back when no thread was restored', () => {
    const none: RestoreThreadsAnswer = {
      restored: [
        {
          to: 't2',
          handle: 't2',
          runId: 'thread-2',
          title: 'Docs',
          outcome: 'not_archived',
          code: null,
        },
      ],
      unresolved: [],
    };

    const text = restoreThreadsResultText(none);

    expect(text).toContain('Nothing was restored.');
    expect(text).not.toContain('Archiving ended');
  });
});

describe('RestoreThreadsTool', () => {
  it('is listed only to a turn the command center has a sink for', () => {
    expect(
      new RestoreThreadsTool(new CommandCenterBroker(), ops()).list(LISTING),
    ).toEqual([]);

    expect(
      new RestoreThreadsTool(managed(), ops())
        .list(LISTING)
        .map((listed) => listed.name),
    ).toEqual([HOST_RESTORE_THREADS_TOOL]);
  });

  it('tells the manager to restore only on the user ask, that nothing starts, and names archive_threads', () => {
    const [listed] = new RestoreThreadsTool(managed(), ops()).list(LISTING);

    expect(listed!.description).toContain(
      'ONLY when the user asked, in their own words',
    );
    expect(listed!.description).toContain(
      'Restoring starts no work in a thread and sends it nothing.',
    );
    expect(listed!.description).toContain('archive_threads');
    expect(listed!.description).toContain('search_chats');
  });

  it('hands the manager run and the arguments to the operations, and answers what they restored', async () => {
    const restore = vi.fn(() => Promise.resolve(RESTORED));

    const result = await new RestoreThreadsTool(
      managed(),
      ops({ restore }),
    ).call(HOST_RESTORE_THREADS_TOOL, { threads: ['Unsorted docs'] }, CONTEXT);

    expect(restore).toHaveBeenCalledWith('manager-1', {
      threads: ['Unsorted docs'],
    });
    expect(result.isError).toBe(false);
    expect(textOf(result)).toBe(restoreThreadsResultText(RESTORED));
  });

  it('answers a refusal of the operations as an error, with the reason', async () => {
    const result = await new RestoreThreadsTool(
      new CommandCenterBroker(),
      ops({
        restore: () =>
          Promise.reject(
            new Error('only the command center manager may call this tool'),
          ),
      }),
    ).call(
      HOST_RESTORE_THREADS_TOOL,
      { threads: ['t4'] },
      { ...CONTEXT, runId: 'run-2' },
    );

    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe(
      'The command center could not answer: only the command center manager may call this tool',
    );
  });

  it('refuses malformed arguments in-protocol, without reaching the operations', async () => {
    const restore = vi.fn(() => Promise.resolve(RESTORED));

    const result = await new RestoreThreadsTool(
      new CommandCenterBroker(),
      ops({ restore }),
    ).call(HOST_RESTORE_THREADS_TOOL, { threads: [] }, CONTEXT);

    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^INVALID_ARGS: /);
    expect(restore).not.toHaveBeenCalled();
  });
});
