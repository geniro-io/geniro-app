import { describe, expect, it, vi } from 'vitest';

import type { ResourceCardService } from '../../agents/services/resource-card.service';
import { DeletePluginCard } from './plugin-resource-cards';
import type { PluginStoreService } from './plugin-store.service';
import type { PluginsService } from './plugins.service';

function fakes(
  stored: Record<string, unknown> | null = {
    slug: 'deploys',
    hash: 'h1',
    plugin: { name: 'Deploys' },
  },
) {
  const store = { get: vi.fn(async () => stored) };
  const plugins = { delete: vi.fn(async () => true) };
  const resources = { register: vi.fn() };
  const card = new DeletePluginCard(
    store as unknown as PluginStoreService,
    plugins as unknown as PluginsService,
    resources as unknown as ResourceCardService,
  );
  return { store, plugins, card };
}

describe('DeletePluginCard', () => {
  it('refuses an unknown slug before any card', async () => {
    const { card } = fakes(null);
    expect(await card.prepare({ slug: 'nope' })).toEqual({
      ok: false,
      code: 'PLUGIN_NOT_FOUND',
      message: 'no plugin named nope',
    });
  });

  it('answers not-saved, and deletes nothing, when the file changed after the card', async () => {
    const f = fakes();
    const prepared = await f.card.prepare({ slug: 'deploys' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    f.store.get.mockResolvedValueOnce({
      slug: 'deploys',
      hash: 'h2',
      plugin: null,
    });
    const outcome = await f.card.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(f.plugins.delete).not.toHaveBeenCalled();
  });

  it('deletes the plugin the card showed', async () => {
    const f = fakes();
    const prepared = await f.card.prepare({ slug: 'deploys' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    const outcome = await f.card.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(f.plugins.delete).toHaveBeenCalledWith('deploys');
    expect(outcome).toEqual({ status: 'saved', id: 'deploys' });
  });
});
