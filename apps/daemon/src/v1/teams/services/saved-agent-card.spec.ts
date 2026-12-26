import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SavedAgent } from '../../agent-library/agent-library.types';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { LibraryPlacesService } from '../../agent-library/services/library-places.service';
import { SavedAgentsService } from '../../agent-library/services/saved-agents.service';
import type { ResourceCardService } from '../../agents/services/resource-card.service';
import { type SaveAgentArgs, SaveAgentCard } from './saved-agent-card';

const PRESS = { runId: 'r', requestId: 'q' };

const ROSA: SavedAgent = {
  name: 'Rosa',
  role: 'Finds answers',
  agent: 'claude',
  approval: 'ask',
  configDir: '/accounts/work',
};

describe('SaveAgentCard', () => {
  let dir: string;
  let store: AgentLibraryStore;
  let card: SaveAgentCard;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-agent-card-'));
    store = new AgentLibraryStore({ agentsDir: dir });
    const agents = new SavedAgentsService(
      store,
      new LibraryPlacesService(),
      { getById: () => Promise.resolve(null) } as never,
      { publish: vi.fn() } as never,
      { fork: () => ({}) } as never,
    );
    card = new SaveAgentCard(
      agents,
      { getById: () => Promise.resolve(null) } as never,
      { fork: () => ({}) } as never,
      { register: vi.fn() } as unknown as ResourceCardService,
    );
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function prepared(args: SaveAgentArgs) {
    const answer = await card.prepare(args);
    if (!answer.ok) {
      throw new Error(`refused: ${answer.code}`);
    }
    return answer.card;
  }

  const press = async (args: SaveAgentArgs) =>
    card.write((await prepared(args)).plan, PRESS);

  async function basedRosa(): Promise<string> {
    await store.create({ agent: ROSA });
    const own = await store.create({
      basedOn: 'rosa',
      name: 'Rosa web',
      projectId: 'p1',
    });
    await store.save(own.id, {
      changes: { settings: { model: 'haiku', approval: 'auto' } },
    });
    return own.id;
  }

  it('creates an agent that asks and runs on no account of its own', async () => {
    const outcome = await press({
      name: 'Scout',
      role: 'Looks things up',
      agent: 'claude',
    });

    expect(outcome).toMatchObject({ status: 'saved', id: 'scout' });
    const { agent, callable } = await store.get('scout');
    expect(agent).toMatchObject({ approval: 'ask' });
    expect(agent.configDir).toBeUndefined();
    expect(callable).toBe(false);
  });

  it('changes only what was asked, keeping the account the user picked', async () => {
    await store.create({ agent: ROSA });

    await press({ id: 'rosa', role: 'Checks facts' });

    expect((await store.get('rosa')).agent).toEqual({
      ...ROSA,
      role: 'Checks facts',
    });
  });

  it('writes nothing over an agent that changed since the card was shown', async () => {
    await store.create({ agent: ROSA });
    const shown = await prepared({ id: 'rosa', role: 'From the card' });
    await store.save('rosa', { agent: { ...ROSA, role: 'By the user' } });

    expect(await card.write(shown.plan, PRESS)).toMatchObject({
      status: 'not-saved',
    });
    expect((await store.get('rosa')).agent.role).toBe('By the user');
  });

  it('drops the model written for the old CLI from a based agent moved to another, keeping its mode', async () => {
    const id = await basedRosa();

    await press({ id, agent: 'codex' });

    const { agent } = await store.get(id);
    expect(agent).toMatchObject({ agent: 'codex', approval: 'auto' });
    expect(agent.model).toBeUndefined();
  });

  it('keeps a based agent’s model when the CLI named is the one it already runs on', async () => {
    const id = await basedRosa();

    await press({ id, agent: 'claude', role: 'Checks facts' });

    expect((await store.get(id)).agent.model).toBe('haiku');
  });

  it('lists every setting a based agent loses when its CLI moves', async () => {
    const id = await basedRosa();

    const { input } = await prepared({ id, agent: 'codex' });

    expect(input.changes).toHaveLength(2);
  });
});
