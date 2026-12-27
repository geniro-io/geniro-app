import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BadRequestException, ConflictException } from '@packages/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { ResourceCardService } from '../../agents/services/resource-card.service';
import type { LibraryExchangeService } from './library-exchange.service';
import type { TeamChatService } from './team-chat.service';
import type { TeamLibraryService } from './team-library.service';
import {
  DeleteTeamCard,
  ExportTeamCard,
  ImportTeamCard,
} from './team-resource-cards';
import type { TeamStoreService } from './team-store.service';

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cgvc-team-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function resources(): ResourceCardService {
  return { register: vi.fn() } as unknown as ResourceCardService;
}

function store(): TeamStoreService {
  return {
    get: vi.fn(async () => ({
      slug: 'crew',
      team: { name: 'Crew' },
      hash: 'h1',
    })),
  } as unknown as TeamStoreService;
}

const added = {
  key: 'team',
  kind: 'team' as const,
  main: true,
  name: 'Crew',
  as: 'Crew',
  state: 'new' as const,
  mine: null,
  text: '',
};

function exchange(
  overrides: Record<string, unknown> = {},
): LibraryExchangeService {
  return {
    preview: vi.fn(async () => ({
      kind: 'team',
      name: 'Crew',
      hash: 'h1',
      items: [added],
      documents: [],
      documentsPlace: null,
      notApplied: [],
    })),
    importFrom: vi.fn(async () => ({ id: 'crew' })),
    options: vi.fn(async () => ({
      name: 'Crew',
      agents: [{ id: 'ada', name: 'Ada', base: false }],
      baseTeam: null,
      documents: [
        { id: 'd1', title: 'Style', ticked: true },
        { id: 'd2', title: 'Private', ticked: false },
      ],
    })),
    exportTo: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as LibraryExchangeService;
}

const PRESS = { runId: 'r', requestId: 'q' };

describe('ImportTeamCard', () => {
  it('refuses a relative path without reading it', async () => {
    const x = exchange();
    const card = new ImportTeamCard(x, resources());

    expect(await card.prepare({ path: 'crew.yaml' })).toMatchObject({
      ok: false,
      code: 'INVALID_PATH',
    });
    expect(x.preview).not.toHaveBeenCalled();
  });

  it('refuses an invalid file without echoing what the parser quoted', async () => {
    const secret = 'sk-live-SECRET-VALUE-42';
    const card = new ImportTeamCard(
      exchange({
        preview: vi.fn(async () => {
          throw new BadRequestException(
            'TEAM_YAML_INVALID',
            `members.0.model quotes ${secret}`,
          );
        }),
      }),
      resources(),
    );

    const result = await card.prepare({ path: '/Users/me/crew.yaml' });

    expect(result).toMatchObject({ ok: false, code: 'TEAM_YAML_INVALID' });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('raises no card for a file that adds nothing to the library', async () => {
    const card = new ImportTeamCard(
      exchange({
        preview: vi.fn(async () => ({
          kind: 'team',
          name: 'Crew',
          hash: 'h1',
          items: [{ ...added, state: 'same' }],
          documents: [],
          documentsPlace: null,
          notApplied: [],
        })),
      }),
      resources(),
    );

    expect(await card.prepare({ path: '/Users/me/crew.yaml' })).toMatchObject({
      ok: false,
      code: 'NOTHING_TO_IMPORT',
    });
  });

  it('names the handle a document gets instead of its own, before Approve', async () => {
    const card = new ImportTeamCard(
      exchange({
        preview: vi.fn(async () => ({
          kind: 'team',
          name: 'Crew',
          hash: 'h1',
          items: [added],
          documents: [
            {
              title: 'Deploy steps',
              whenToRead: '',
              handle: 'release-runbook',
              as: 'release-runbook-2',
            },
          ],
          documentsPlace: 'Crew',
          notApplied: [],
        })),
      }),
      resources(),
    );

    expect(
      JSON.stringify(await card.prepare({ path: '/Users/me/crew.yaml' })),
    ).toContain('release-runbook-2');
  });

  it('imports only the file as the card showed it, and answers not-saved when it changed since', async () => {
    const x = exchange({
      importFrom: vi.fn(async () => {
        throw new ConflictException('LIBRARY_FILE_CHANGED', 'changed');
      }),
    });
    const card = new ImportTeamCard(x, resources());
    const prepared = await card.prepare({ path: '/Users/me/crew.yaml' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }

    const outcome = await card.write(prepared.card.plan, PRESS);

    expect(x.importFrom).toHaveBeenCalledWith({
      path: '/Users/me/crew.yaml',
      hash: 'h1',
      use: [],
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
  });
});

describe('ExportTeamCard', () => {
  it('refuses a relative path before any card', async () => {
    const x = exchange();
    const card = new ExportTeamCard(x, resources());

    expect(
      await card.prepare({ slug: 'crew', path: 'out/crew.yaml' }),
    ).toMatchObject({ ok: false, code: 'INVALID_PATH' });
    expect(x.options).not.toHaveBeenCalled();
  });

  it.each([
    ['neither a team nor an agent', {}],
    ['both a team and an agent', { slug: 'crew', agent: 'ada' }],
  ])('refuses %s', async (_label, named) => {
    const x = exchange();
    const card = new ExportTeamCard(x, resources());

    expect(
      await card.prepare({ ...named, path: '/Users/me/crew.yaml' }),
    ).toMatchObject({ ok: false, code: 'INVALID_ARGUMENTS' });
    expect(x.options).not.toHaveBeenCalled();
  });

  it('refuses a path that is already a symbolic link', async () => {
    const target = join(dir, 'real.yaml');
    writeFileSync(target, 'name: x\n');
    const link = join(dir, 'linked.yaml');
    symlinkSync(target, link);
    const card = new ExportTeamCard(exchange(), resources());

    expect(await card.prepare({ slug: 'crew', path: link })).toMatchObject({
      ok: false,
      code: 'TEAM_EXPORT_LINK',
    });
  });

  it('writes the documents the card listed and no others', async () => {
    const x = exchange();
    const card = new ExportTeamCard(x, resources());
    const path = join(dir, 'listed.yaml');
    const prepared = await card.prepare({ slug: 'crew', path });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }

    await card.write(prepared.card.plan, PRESS);

    expect(x.exportTo).toHaveBeenCalledWith({
      kind: 'team',
      id: 'crew',
      path,
      documentIds: ['d1'],
    });
  });

  it('answers not-saved when a file appeared at the path after the card', async () => {
    const path = join(dir, 'appears.yaml');
    const x = exchange();
    const card = new ExportTeamCard(x, resources());
    const prepared = await card.prepare({ slug: 'crew', path });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    writeFileSync(path, 'someone else\n');

    const outcome = await card.write(prepared.card.plan, PRESS);

    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(x.exportTo).not.toHaveBeenCalled();
  });
});

function deleteCard(
  s: TeamStoreService,
  chats: unknown,
  refuseDeleteInUse = vi.fn(async () => undefined),
): DeleteTeamCard {
  return new DeleteTeamCard(
    s,
    chats as TeamChatService,
    { refuseDeleteInUse } as unknown as TeamLibraryService,
    resources(),
  );
}

describe('DeleteTeamCard', () => {
  it('raises no card for a team something still names', async () => {
    const card = deleteCard(
      store(),
      { deleteTeam: vi.fn() },
      vi.fn(async () => {
        throw new ConflictException('LIBRARY_IN_USE', 'used by a card');
      }),
    );

    expect(await card.prepare({ slug: 'crew' })).toMatchObject({
      ok: false,
      code: 'LIBRARY_IN_USE',
    });
  });

  it('answers not-saved, and deletes nothing, when the team changed', async () => {
    const s = store();
    const chats = { deleteTeam: vi.fn(async () => []) };
    const card = deleteCard(s, chats);
    const prepared = await card.prepare({ slug: 'crew' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    (s.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      slug: 'crew',
      team: { name: 'Crew' },
      hash: 'h2',
    });

    const outcome = await card.write(prepared.card.plan, PRESS);

    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(chats.deleteTeam).not.toHaveBeenCalled();
  });

  it('names the team file it deletes and the copy it keeps', async () => {
    const card = deleteCard(store(), { deleteTeam: vi.fn() });

    expect(await card.prepare({ slug: 'crew' })).toMatchObject({
      ok: true,
      card: {
        input: {
          consequences: expect.arrayContaining([
            expect.objectContaining({
              kind: 'deleted',
              detail: 'crew.team.yaml',
            }),
            expect.objectContaining({ kind: 'kept' }),
          ]),
        },
      },
    });
  });
});
