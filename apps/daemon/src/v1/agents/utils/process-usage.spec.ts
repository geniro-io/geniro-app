import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { readProcessPlaces } from './process-places';
import {
  decodePsText,
  listProcessUsage,
  parseElapsed,
  parseProcessUsage,
  processName,
  processTreeOf,
  type ProcessUsageRow,
} from './process-usage';

const CURSOR =
  '/Users/me/Library/Application Support/Cursor/agent-cli/.local/bin/cursor-agent';

function row(
  pid: number,
  ppid: number,
  pgid: number,
  args = `proc-${pid}`,
): ProcessUsageRow {
  return {
    pid,
    ppid,
    pgid,
    args,
    comm: null,
    cpuPercent: 1,
    rssBytes: 1024,
    elapsedSeconds: 10,
  };
}

describe('parseProcessUsage', () => {
  it('reads every column, in bytes and seconds, and pairs each row with its comm', () => {
    const rows = parseProcessUsage(
      [
        `  700     1   700  12.5  20480 01:02:03 ${CURSOR} --use-system-ca acp`,
        '  701   700   700   0,4   1024    00:07 node /usr/local/bin/codegraph serve',
      ].join('\n'),
      [`  700 ${CURSOR}`, '  701 node'].join('\n'),
    );
    expect(rows).toEqual([
      {
        pid: 700,
        ppid: 1,
        pgid: 700,
        cpuPercent: 12.5,
        rssBytes: 20480 * 1024,
        elapsedSeconds: 3723,
        args: `${CURSOR} --use-system-ca acp`,
        comm: CURSOR,
      },
      {
        pid: 701,
        ppid: 700,
        pgid: 700,
        // A comma-decimal locale must not end the number early.
        cpuPercent: 0.4,
        rssBytes: 1024 * 1024,
        elapsedSeconds: 7,
        args: 'node /usr/local/bin/codegraph serve',
        comm: 'node',
      },
    ]);
  });

  it('skips a line that does not parse instead of reading it as pid 0', () => {
    expect(
      parseProcessUsage('  PID  PPID\nps: warning\n    0 0 0 0 0 00:01 x', ''),
    ).toEqual([]);
  });
});

describe('decodePsText', () => {
  it('turns `ps`’s vis escapes back into the newline and UTF-8 they stand for', () => {
    // Measured: a claude system prompt reached the panel as
    // `## How\\012\\012You … markdown M-bM^@M^T they are not`.
    expect(decodePsText('a\\012b markdown M-bM^@M^T done')).toBe(
      'a\nb markdown \u2014 done',
    );
  });

  it('leaves text alone that only LOOKS like an escape — `ps` escapes no literal', () => {
    expect(decodePsText('grep -M-b \\builtin')).toBe('grep -M-b \\builtin');
  });

  it('decodes a row as it is parsed', () => {
    const [parsed] = parseProcessUsage(
      '  700     1   700   0.0   1024 00:07 node -e \\012const x = 1',
      '',
    );
    expect(parsed?.args).toBe('node -e \nconst x = 1');
  });
});

describe('parseElapsed', () => {
  it.each([
    ['00:07', 7],
    ['12:34', 754],
    ['01:00:00', 3600],
    ['2-03:04:05', 2 * 86_400 + 3 * 3600 + 4 * 60 + 5],
  ])('%s is %d seconds', (etime, seconds) => {
    expect(parseElapsed(etime)).toBe(seconds);
  });

  it('answers null for anything else', () => {
    expect(parseElapsed('soon')).toBeNull();
  });
});

describe('processName', () => {
  const NODE = '/usr/local/bin/node';
  const on = (
    executable: string | null,
    folder: string | null = '/p/shop',
  ) => ({
    executable,
    folder,
  });

  it('names a program by the file it was started from, whatever it calls itself', () => {
    expect(
      processName({ args: 'hunter2', comm: 'hunter2' }, on('/usr/bin/tail')),
    ).toBe('tail');
    expect(
      processName(
        { args: 'postgres: checkpointer', comm: null },
        on('/opt/pg 17/bin/postgres'),
      ),
    ).toBe('postgres');
    expect(
      processName({ args: '-zsh hunter2', comm: '-zsh' }, on('/bin/zsh')),
    ).toBe('zsh');
  });

  it.each([undefined, on(null)])(
    'names nothing the system does not name: %o',
    (place) => {
      expect(
        processName({ args: 'hunter2 server.mjs', comm: 'hunter2' }, place),
      ).toBe('unnamed program');
    },
  );

  it.each([
    [
      '/opt/homebrew/bin/node /usr/local/bin/codegraph serve hunter2',
      'codegraph',
      '/usr/local/bin/codegraph',
    ],
    [
      'node dist/server.mjs --token=hunter2',
      'server.mjs',
      '/p/shop/dist/server.mjs',
    ],
  ])('names an interpreter by the script it runs: %s', (args, name, file) => {
    const comm = args.split(' ')[0]!;
    expect(processName({ args, comm }, on(NODE), (path) => path === file)).toBe(
      name,
    );
  });

  it.each([
    'node',
    'node --conditions hunter2 server.mjs',
    'node --title=hunter2 server.mjs',
    'node --env-file hunter2.js server.mjs',
    'node --enable-source-maps server.mjs',
    'node -e send hunter2 now',
    'node - hunter2',
    'hunter2 server.mjs',
    '/hunter2/server.mjs',
    '/ hunter2',
  ])(
    'names the interpreter wherever a word may be anything else: %s',
    (args) => {
      expect(
        processName({ args, comm: args.split(' ')[0]! }, on(NODE), () => true),
      ).toBe('node');
    },
  );

  it.each([
    'node hunter2 server.mjs',
    'node hunter2.js',
    'node /Users/hunter2 files/server.mjs',
    'node https://a.test/?sig=hunter2',
  ])('names no word after it that is not a file: %s', (args) => {
    expect(
      processName({ args, comm: args.split(' ')[0]! }, on(NODE), () => false),
    ).toBe('node');
  });

  it('takes no script from a title a process wrote itself, though a file is called so', () => {
    const args = 'node package.json';
    expect(processName({ args, comm: args }, on(NODE), () => true)).toBe(
      'node',
    );
    expect(processName({ args, comm: null }, on(NODE), () => true)).toBe(
      'node',
    );
  });

  it('reads a relative script in the folder the process runs in, and none without one', () => {
    const row = { args: 'node server.mjs', comm: 'node' };
    const isFile = (path: string): boolean => path === '/p/shop/server.mjs';
    expect(processName(row, on(NODE, '/p/shop'), isFile)).toBe('server.mjs');
    expect(processName(row, on(NODE, '/p/admin'), isFile)).toBe('node');
    expect(processName(row, on(NODE, null), () => true)).toBe('node');
  });

  it('names an agent app after the folder its own node stands in', () => {
    expect(
      processName(
        { args: `${CURSOR} acp`, comm: CURSOR },
        on('/Users/me/.local/share/cursor-agent/versions/2026.12.29/node'),
      ),
    ).toBe('cursor-agent');
    expect(
      processName(
        { args: 'claude -p', comm: 'claude' },
        on('/Users/me/.local/share/claude/versions/2.1.325'),
      ),
    ).toBe('claude');
  });

  it('knows a package runner by the title it gives itself, and only on an interpreter', () => {
    const row = {
      args: 'npm exec @playwright/mcp@latest',
      comm: 'npm exec @playwright/mcp@latest',
    };
    expect(processName(row, on(NODE))).toBe('npm');
    expect(processName(row, on('/usr/bin/tail'))).toBe('tail');
  });
});

describe.runIf(process.platform === 'darwin')(
  'a process that retitled itself',
  () => {
    it('is named by its executable while ps prints the title', async () => {
      const folder = realpathSync(mkdtempSync(join(tmpdir(), 'title-')));
      writeFileSync(
        join(folder, 'app.js'),
        "process.stdout.write('up'); setInterval(() => {}, 1000);",
      );
      const start = async (args: string[]): Promise<number> => {
        const child = spawn('node', args, {
          cwd: folder,
          stdio: ['ignore', 'pipe', 'inherit'],
        });
        onTestFinished(() => void child.kill());
        await once(child.stdout, 'data');
        return child.pid as number;
      };
      const titled = await start(['--title=hunter2', 'app.js']);
      const alike = await start(['--title=node app.js', 'app.js']);
      const plain = await start(['app.js']);

      const [rows, places] = await Promise.all([
        listProcessUsage(),
        readProcessPlaces([titled, alike, plain]),
      ]);
      const rowOf = (pid: number): ProcessUsageRow =>
        rows?.find((each) => each.pid === pid) as ProcessUsageRow;
      const nameOf = (pid: number): string =>
        processName(rowOf(pid), places.get(pid));

      expect(rowOf(titled)).toMatchObject({ args: 'hunter2', comm: 'hunter2' });
      expect([titled, alike, plain].map(nameOf)).toEqual([
        'node',
        'node',
        'app.js',
      ]);
    });
  },
);

describe('processTreeOf', () => {
  it('lists the CLI first, then its tree depth-first by pid', () => {
    const rows = [
      row(1, 0, 1),
      row(100, 50, 100), // the CLI, led group
      row(103, 100, 100),
      row(101, 100, 100),
      row(102, 101, 100),
      row(200, 50, 200), // another run's CLI
    ];
    expect(
      processTreeOf(rows, 100).map((p) => [p.pid, p.depth, p.link]),
    ).toEqual([
      [100, 0, 'root'],
      [101, 1, 'child'],
      [102, 2, 'child'],
      [103, 1, 'child'],
    ]);
  });

  it('keeps a command reparented to launchd, through the group the spawn created', () => {
    const rows = [
      row(100, 50, 100),
      row(150, 1, 100, 'pnpm dev'), // its shell exited
      row(151, 150, 100, 'next dev'),
      row(300, 1, 300, 'somebody else'),
    ];
    expect(
      processTreeOf(rows, 100).map((p) => [p.pid, p.depth, p.link]),
    ).toEqual([
      [100, 0, 'root'],
      [150, 1, 'group'],
      [151, 2, 'child'],
    ]);
  });

  it('claims no group the root does not lead — that group is its spawner’s', () => {
    const rows = [row(50, 1, 50), row(100, 50, 50), row(60, 50, 50)];
    expect(processTreeOf(rows, 100).map((p) => p.pid)).toEqual([100]);
  });

  it('answers nothing for a CLI that has already gone', () => {
    expect(processTreeOf([row(101, 100, 100)], 100)).toEqual([]);
  });

  it('survives a cycle in a non-atomic snapshot', () => {
    const rows = [row(100, 50, 100), row(101, 102, 100), row(102, 101, 100)];
    expect(
      processTreeOf(rows, 100)
        .map((p) => p.pid)
        .sort(),
    ).toEqual([100, 101, 102]);
  });
});
