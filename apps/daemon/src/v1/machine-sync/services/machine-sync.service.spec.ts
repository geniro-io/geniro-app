import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import {
  type SyncAnswer,
  type SyncedMachine,
  SyncedPart,
} from '../../machines/adapters/synced-part';
import {
  type MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Run } from '../../runs/entity/run.entity';
import {
  type Geniro,
  geniro,
  OTHER_PROJECT,
  PROJECT,
} from '../__tests__/mac-and-server';
import { MachineSync } from './machine-sync.service';

const thereSchema = z.object({ words: z.array(z.string()) });
const givenSchema = z.object({ word: z.string() });

/** Words said here are to be known there. */
class WordsPart extends SyncedPart<
  z.infer<typeof thereSchema>,
  z.infer<typeof givenSchema>
> {
  readonly title = 'Words';
  readonly thereSchema = thereSchema;
  readonly givenSchema = givenSchema;
  words = ['one'];
  again: number | null = null;
  seen: SyncedMachine[] = [];
  tell: () => void = () => undefined;

  constructor(
    readonly id: string,
    override mustHold = false,
  ) {
    super();
  }

  read = (): never => {
    throw new Error('asked of the machine');
  };
  take = this.read;

  async answer(
    { words }: z.infer<typeof thereSchema>,
    machine: SyncedMachine,
  ): Promise<SyncAnswer<z.infer<typeof givenSchema>>> {
    this.seen.push(machine);
    return {
      gives: this.words
        .filter((word) => !words.includes(word))
        .map((word) => ({ word })),
      holds: `${this.words.length} words`,
      stayed: [],
      again: this.again,
    };
  }

  onChanged(listener: () => void): () => void {
    this.tell = listener;
    return () => undefined;
  }
}

let mac: Geniro;
let first: WordsPart;
let second: WordsPart;
let there: Map<string, string[]>;
let looks: string[];
let answer: (id: string) => Promise<void>;
let links: MachineLinks;
let sync: MachineSync;
const HOME = randomUUID();

const connect = (session: string | null = 'a-session-of-its-own') =>
  links.set({
    machines: [
      {
        id: 'dev',
        name: 'Dev server',
        geniroId: 'geniro-there',
        state: session === null ? 'no-answer' : 'ready',
        silentSince: null,
        port: session === null ? null : 48_200,
        session,
      },
    ],
  });
const states = () => sync.linesOf('dev').map(({ state }) => state);
const settled = () => vi.waitFor(() => expect(states()).toEqual(['done']));
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const syncOf = (parts: WordsPart[]): MachineSync =>
  new MachineSync(
    mac.em,
    links,
    {
      json: async (
        _link: unknown,
        {
          method,
          path,
          body,
        }: { method: string; path: string; body?: { given: { word: string } } },
      ) => {
        const id = path.replace(`/v1/machine-sync/homes/${HOME}/`, '');
        await answer(id);
        if (method === 'PUT') {
          there.get(id)!.push(body!.given.word);
          return null;
        }
        looks.push(id);
        return { words: there.get(id) };
      },
    } as unknown as MachineClient,
    { ownId: async () => HOME } as unknown as ProfileIdentityService,
    new ProjectDao(mac.em),
    parts,
  );

beforeEach(async () => {
  mac = await geniro();
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'Date',
    ],
  });
  first = new WordsPart('first');
  second = new WordsPart('second');
  there = new Map([
    ['first', []],
    ['second', []],
  ]);
  looks = [];
  answer = async () => undefined;
  links = new MachineLinks();
  sync = syncOf([first, second]);
  sync.onApplicationBootstrap();
});
afterEach(async () => {
  sync.onModuleDestroy();
  vi.useRealTimers();
  await mac.close();
});

async function chatOn(projectId: string, archived = false): Promise<void> {
  await mac.em.fork().insert(
    Run,
    Object.assign(new Run(), {
      id: randomUUID(),
      status: 'completed',
      cwd: '/shop',
      agentKind: 'claude',
      location: 'machine:dev',
      projectId,
      archivedAt: archived ? new Date() : null,
    }),
  );
}

describe('MachineSync', () => {
  it('brings a machine in step once it answers, and after a burst of changes once more', async () => {
    connect();
    await settled();
    expect([...there.values()]).toEqual([['one'], ['one']]);
    expect(sync.linesOf('dev')).toMatchObject([
      { id: 'first', title: 'Words', holds: ['1 words', '1 words'] },
    ]);

    looks = [];
    first.words.push('two');
    for (let change = 0; change < 5; change += 1) {
      first.tell();
    }
    await pass(5_000);
    await vi.waitFor(() => expect(there.get('first')).toEqual(['one', 'two']));
    expect(new Set(looks)).toEqual(new Set(['first']));
  });

  it('says that a machine is in step only once it was seen to have all', async () => {
    connect();
    await settled();
    const taken = there.get('first')!;
    there.set('first', Object.assign([...taken], { push: () => 0 }));
    first.words.push('two');
    await sync.again('dev');
    expect(states()).toEqual(['working']);
    there.set('first', taken);
    await pass(2_000);
    await settled();
    expect(taken).toEqual(['one', 'two']);
  });

  it('goes on where it stopped when the machine is back', async () => {
    connect();
    await settled();
    connect(null);
    first.words.push('said meanwhile');
    first.tell();
    await pass(5_000);
    expect(there.get('first')).toEqual(['one']);
    connect('another-session-of-its-own');
    await vi.waitFor(() => expect(there.get('first')).toHaveLength(2));
  });

  it('says of the projects of the chats that are there, and of the one about to start', async () => {
    await chatOn(PROJECT);
    await chatOn(OTHER_PROJECT, true);
    connect();
    await settled();
    expect(first.seen.at(-1)).toMatchObject({
      projects: [{ id: PROJECT }],
      chats: 1,
    });

    const { end, lacking } = await sync.inStep(links.open('dev')!, {
      projectId: OTHER_PROJECT,
      teamSlug: 'crew',
    });
    expect(lacking).toEqual([]);
    expect(first.seen.at(-1)).toMatchObject({
      projects: [{ id: PROJECT }, { id: OTHER_PROJECT }],
      teams: ['crew'],
      chats: 2,
    });
    end();
    await sync.again('dev');
    expect(first.seen.at(-1)!.projects).toHaveLength(1);
  });

  it('waits before a start for a look that began after what was just written', async () => {
    connect();
    await settled();
    const slow = Promise.withResolvers<void>();
    answer = () => slow.promise;
    void sync.again('dev');
    first.words.push('just written');
    answer = async () => undefined;
    const start = sync.inStep(links.open('dev')!, {
      projectId: null,
      teamSlug: null,
    });
    slow.resolve();
    await start;
    expect(there.get('first')).toContain('just written');
  });

  it('lets a chat start on a machine that takes too long', async () => {
    connect();
    await settled();
    answer = () => Promise.withResolvers<void>().promise;
    const start = sync.inStep(links.open('dev')!, {
      projectId: null,
      teamSlug: null,
    });
    const started = vi.fn();
    void start.then(({ lacking }) => {
      started(lacking);
    });
    await pass(19_000);
    expect(started).not.toHaveBeenCalled();
    await pass(1_000);
    expect(started).toHaveBeenCalledWith(['Words']);
  });

  describe('what the user forbade here', () => {
    const forbid = (word: string): void => {
      first.words.push(word);
      first.tell();
    };
    const hold = () => sync.hold(links.open('dev')!);

    beforeEach(() => {
      sync.onModuleDestroy();
      first = new WordsPart('first', true);
      sync = syncOf([first, second]);
      sync.onApplicationBootstrap();
    });

    it('is there before anything is begun: once told, and told anew after a change and after the line was down', async () => {
      connect();
      await hold();
      expect(there.get('first')).toEqual(['one']);
      looks = [];
      await hold();
      expect(looks).toEqual([]);

      forbid('two');
      await hold();
      expect(there.get('first')).toEqual(['one', 'two']);

      connect(null);
      forbid('three');
      connect('another-session-of-its-own');
      await hold();
      expect(there.get('first')).toContain('three');
      expect(there.get('second')).not.toContain('three');
    });

    it('is told anew for a new place, and lets no chat begin there until then', async () => {
      connect();
      await hold();
      answer = async (id) => {
        if (id === 'first') {
          throw new MachineRefusal(500, 'INTERNAL', 'Internal server error');
        }
      };
      await expect(
        sync.inStep(links.open('dev')!, { projectId: PROJECT, teamSlug: null }),
      ).rejects.toMatchObject({ errorCode: 'MACHINE_RULES_NOT_THERE' });
      answer = async () => undefined;
    });

    it('counts for a new place only a look that spoke of it, not one asked for before', async () => {
      connect();
      await hold();
      const slow = Promise.withResolvers<void>();
      let asked = 0;
      answer = async (id) => {
        asked += id === 'first' ? 1 : 0;
        if (id === 'first' && asked === 1) {
          await slow.promise;
        }
        // Two words given between two looks, then the one look that waited.
        if (id === 'first' && asked > 5) {
          throw new MachineRefusal(500, 'INTERNAL', 'Internal server error');
        }
      };
      forbid('two');
      const slowLook = sync.again('dev');
      await vi.waitFor(() => expect(asked).toBe(1));
      forbid('three');
      const waiting = hold();
      await pass(0);
      const start = sync.inStep(links.open('dev')!, {
        projectId: PROJECT,
        teamSlug: null,
      });
      await pass(0);
      slow.resolve();
      await Promise.all([slowLook, waiting, start]);
      expect(first.seen.at(-1)!.projects).toMatchObject([{ id: PROJECT }]);
      answer = async () => undefined;
    });

    it('lets nothing begin while the machine cannot be told, a new chat neither', async () => {
      connect();
      await hold();
      forbid('two');
      answer = async (id) => {
        if (id === 'first') {
          throw new MachineRefusal(500, 'INTERNAL', 'Internal server error');
        }
      };
      await expect(hold()).rejects.toMatchObject({
        errorCode: 'MACHINE_RULES_NOT_THERE',
      });
      await expect(
        sync.inStep(links.open('dev')!, { projectId: null, teamSlug: null }),
      ).rejects.toMatchObject({ errorCode: 'MACHINE_RULES_NOT_THERE' });
      answer = async () => undefined;
      await hold();
      expect(there.get('first')).toContain('two');
    });
  });

  it('never lets an older look land after a newer one', async () => {
    connect();
    await settled();
    const slow = Promise.withResolvers<void>();
    let asked = 0;
    answer = async (id) => {
      asked += id === 'first' ? 1 : 0;
      if (id === 'first' && asked === 2) {
        await slow.promise;
      }
    };
    first.words.push('older');
    const older = sync.again('dev');
    await vi.waitFor(() => expect(asked).toBe(2));
    first.mustHold = true;
    first.words.push('newer');
    first.tell();
    const held = sync.hold(links.open('dev')!);
    await pass(0);
    slow.resolve();
    await Promise.all([older, held]);
    expect(there.get('first')).toEqual(['one', 'older', 'newer']);
  });

  it('says why one part is not in step, and keeps the others so', async () => {
    answer = async (id) => {
      if (id === 'first') {
        throw new MachineRefusal(404, 'SYNC_PART_UNKNOWN', 'no part: first');
      }
    };
    connect();
    await vi.waitFor(() => expect(states()).toEqual(['failed']));
    await vi.waitFor(() => expect(there.get('second')).toEqual(['one']));
    expect(sync.linesOf('dev')).toMatchObject([
      {
        problem: 'Geniro on this server is older and does not take it yet.',
      },
    ]);
    answer = async () => undefined;
    await sync.again('dev');
    expect(states()).toEqual(['done']);
  });

  it.each([
    [
      'broke there',
      new MachineRefusal(500, 'INTERNAL', 'Internal server error'),
      'journalctl -u geniro',
    ],
    [
      'was not known there',
      new MachineRefusal(400, 'SYNC_GIVEN_UNKNOWN', 'rows.0.row.id: bad'),
      'Update both to the same version, then try again. It said: rows.0.row.id: bad',
    ],
  ])(
    'tells the user what to do about a part that %s',
    async (_how, refusal, told) => {
      answer = async (id) => {
        if (id === 'first') {
          throw refusal;
        }
      };
      connect();
      await vi.waitFor(() => expect(states()).toEqual(['failed']));
      expect(sync.linesOf('dev')[0]?.problem).toContain(told);
    },
  );

  it('looks again when a chat of its own wrote there, not when another Mac’s did', async () => {
    connect();
    await settled();
    looks = [];
    await sync.changedThere('dev', randomUUID());
    await pass(5_000);
    expect(looks).toEqual([]);
    await sync.changedThere('dev', HOME);
    await pass(5_000);
    await vi.waitFor(() => expect(looks).toEqual(['first', 'second']));
  });

  it('looks again before something it gave ends', async () => {
    second.again = Date.now() + 5 * 60_000;
    connect();
    await settled();
    looks = [];
    second.again = null;
    await pass(4 * 60_000);
    expect(looks).toEqual([]);
    await pass(62_000);
    await vi.waitFor(() => expect(looks).toEqual(['second']));
  });

  it('is silent to its listeners while nothing they see changes', async () => {
    connect();
    await settled();
    const heard = vi.fn();
    sync.onChanged(heard);
    await sync.again('dev');
    expect(heard).not.toHaveBeenCalled();
    first.words.push('two');
    await sync.again('dev');
    expect(heard).toHaveBeenCalled();
  });
});
