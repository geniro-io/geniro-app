import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { BadRequestException } from '@packages/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { ResourceCardService } from '../../agents/services/resource-card.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { TeamChatService } from './team-chat.service';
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

function store(overrides: Record<string, unknown> = {}): TeamStoreService {
  return {
    get: vi.fn(async () => ({
      slug: 'crew',
      team: { name: 'Crew' },
      hash: 'h1',
    })),
    has: vi.fn(async () => true),
    previewImport: vi.fn(async () => ({
      team: { name: 'Crew', members: [] },
      hash: 'h1',
    })),
    importFrom: vi.fn(async () => ({ slug: 'crew', team: {}, hash: 'h1' })),
    exportTo: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as TeamStoreService;
}

describe('ImportTeamCard', () => {
  it('refuses a relative path without reading it', async () => {
    const s = store();
    const card = new ImportTeamCard(s, resources());
    expect(await card.prepare({ path: 'crew.yaml' })).toMatchObject({
      ok: false,
      code: 'INVALID_PATH',
    });
    expect(s.previewImport).not.toHaveBeenCalled();
  });

  it('refuses an invalid file without echoing what the parser quoted', async () => {
    const secret = 'sk-live-SECRET-VALUE-42';
    const s = store({
      previewImport: vi.fn(async () => {
        throw new BadRequestException(
          'TEAM_YAML_INVALID',
          `members.0.model quotes ${secret}`,
        );
      }),
    });
    const card = new ImportTeamCard(s, resources());
    const result = await card.prepare({ path: '/Users/me/crew.yaml' });
    expect(result).toEqual({
      ok: false,
      code: 'TEAM_YAML_INVALID',
      message:
        'that file is not a readable team: nothing was read into the card',
    });
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it('answers not-saved when the file changed since the card was shown', async () => {
    const s = store();
    const card = new ImportTeamCard(s, resources());
    const prepared = await card.prepare({ path: '/Users/me/crew.yaml' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    (s.previewImport as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      team: { name: 'Crew', members: [] },
      hash: 'h2',
    });
    const outcome = await card.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(s.importFrom).not.toHaveBeenCalled();
  });
});

describe('ExportTeamCard', () => {
  it('refuses a relative path before any card', async () => {
    const s = store();
    const card = new ExportTeamCard(s, resources());
    expect(
      await card.prepare({ slug: 'crew', path: 'out/crew.yaml' }),
    ).toMatchObject({ ok: false, code: 'INVALID_PATH' });
    expect(s.get).not.toHaveBeenCalled();
  });

  it('refuses a path that is already a symbolic link', async () => {
    const target = join(dir, 'real.yaml');
    writeFileSync(target, 'name: x\n');
    const link = join(dir, 'linked.yaml');
    symlinkSync(target, link);
    const card = new ExportTeamCard(store(), resources());
    expect(await card.prepare({ slug: 'crew', path: link })).toMatchObject({
      ok: false,
      code: 'TEAM_EXPORT_LINK',
    });
  });

  it('answers not-saved when a file appeared at the path after the card', async () => {
    const path = join(dir, 'appears.yaml');
    const s = store();
    const card = new ExportTeamCard(s, resources());
    const prepared = await card.prepare({ slug: 'crew', path });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    writeFileSync(path, 'someone else\n');
    const outcome = await card.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(s.exportTo).not.toHaveBeenCalled();
  });
});

describe('DeleteTeamCard', () => {
  it('answers not-saved, and deletes nothing, when the team changed', async () => {
    const s = store();
    const chats = { deleteTeam: vi.fn(async () => []) };
    const projects = { listAll: vi.fn(async () => []) };
    const card = new DeleteTeamCard(
      { fork: () => ({}) } as unknown as EntityManager,
      s,
      chats as unknown as TeamChatService,
      projects as unknown as ProjectDao,
      resources(),
    );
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
    const outcome = await card.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(chats.deleteTeam).not.toHaveBeenCalled();
  });
});

describe('ImportTeamCard members', () => {
  it('shows each pool member by name, its profile name and its MCP line, and notices the unasked ones', async () => {
    const team = {
      name: 'Crew',
      members: [
        {
          name: 'Ada',
          agent: 'claude',
          model: 'sonnet',
          approval: 'ask',
          configDir: '/Users/me/.claude-work',
          mcpDisabled: ['github'],
          pool: [
            {
              agent: 'codex',
              model: 'gpt-5',
              approval: 'auto',
              configDir: '/Users/me/.codex-two',
              mcpAllowed: ['linear'],
            },
          ],
        },
      ],
    };
    const s = store({
      previewImport: vi.fn(async () => ({ team, hash: 'h1' })),
    });
    const profiles = {
      register: vi.fn(),
      profileName: vi.fn((dir: string) =>
        dir.endsWith('.claude-work') ? 'Work' : 'codex-two',
      ),
    } as unknown as ResourceCardService;
    const card = new ImportTeamCard(s, profiles);
    const prepared = await card.prepare({ path: '/Users/me/crew.yaml' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    expect(prepared.card.input.members).toEqual([
      {
        name: 'Ada',
        agent: 'claude',
        model: 'sonnet',
        approval: 'ask',
        runsUnasked: false,
        profile: 'Work',
        mcpServers: ['all except: github'],
      },
      {
        name: 'Ada, pool member 2',
        agent: 'codex',
        model: 'gpt-5',
        approval: 'auto',
        runsUnasked: true,
        profile: 'codex-two',
        mcpServers: ['only: linear'],
      },
    ]);
    expect(prepared.card.input.notices).toEqual([
      'Ada, pool member 2 runs without asking: its CLI acts without an approval step',
    ]);
  });
});

describe('ImportTeamCard autoReview', () => {
  it('does not mark an autoReview member as running without asking', async () => {
    const team = {
      name: 'Crew',
      members: [{ name: 'Ada', agent: 'grok', approval: 'autoReview' }],
    };
    const card = new ImportTeamCard(
      store({ previewImport: vi.fn(async () => ({ team, hash: 'h1' })) }),
      {
        register: vi.fn(),
        profileName: vi.fn(),
      } as unknown as ResourceCardService,
    );
    const prepared = await card.prepare({ path: '/Users/me/crew.yaml' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    expect(prepared.card.input.members).toMatchObject([
      { approval: 'autoReview', runsUnasked: false },
    ]);
    expect(prepared.card.input.notices ?? []).toEqual([]);
  });
});

describe('DeleteTeamCard consequences', () => {
  it('names the team file it deletes and the copy it keeps', async () => {
    const card = new DeleteTeamCard(
      { fork: () => ({}) } as unknown as EntityManager,
      store(),
      { deleteTeam: vi.fn() } as unknown as TeamChatService,
      { listAll: vi.fn(async () => []) } as unknown as ProjectDao,
      resources(),
    );
    const prepared = await card.prepare({ slug: 'crew' });
    expect(prepared).toMatchObject({
      ok: true,
      card: {
        input: {
          consequences: expect.arrayContaining([
            {
              kind: 'deleted',
              label: 'Team file',
              detail: 'crew.team.yaml',
              path: true,
            },
            {
              kind: 'kept',
              label: 'A copy of its file',
              detail: 'in the library’s .backups folder',
            },
          ]),
        },
      },
    });
  });
});
