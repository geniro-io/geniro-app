import { NotFoundException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import type { RunGroupWire } from '../chat.types';
import type { ResourceCardService } from './resource-card.service';
import type { RunGroupsService } from './run-groups.service';
import { MAX_GROUPS } from './run-groups.service';
import { SaveGroupCard } from './run-groups-card';

const GROUP: RunGroupWire = {
  id: 'g-1',
  name: 'Work',
  color: 'blue',
  position: 0,
  collapsed: false,
  autoCwd: null,
  autoTeamId: null,
};

function fakes(list: RunGroupWire[] = [GROUP]) {
  const groups = {
    get: vi.fn(async () => GROUP),
    list: vi.fn(async () => list),
    create: vi.fn(async () => ({ ...GROUP, id: 'g-2' })),
    update: vi.fn(async () => GROUP),
  };
  const resources = { register: vi.fn() };
  const card = new SaveGroupCard(
    groups as unknown as RunGroupsService,
    resources as unknown as ResourceCardService,
  );
  return { groups, card };
}

describe('SaveGroupCard', () => {
  it('refuses a new group once the sidebar holds the cap, before any card', async () => {
    const full = Array.from({ length: MAX_GROUPS }, (_, i) => ({
      ...GROUP,
      id: `g-${i}`,
    }));
    const { card } = fakes(full);
    expect(await card.prepare({ name: 'One more' })).toMatchObject({
      ok: false,
      code: 'TOO_MANY_GROUPS',
    });
  });

  it('refuses an auto-file folder that does not exist', async () => {
    const { card } = fakes();
    expect(
      await card.prepare({ name: 'Work', autoCwd: '/no/such/folder-cgvc-xyz' }),
    ).toMatchObject({ ok: false, code: 'AUTO_CWD_INVALID' });
  });

  it('refuses an unknown id before any card', async () => {
    const { groups, card } = fakes();
    groups.get.mockRejectedValueOnce(
      new NotFoundException('GROUP_NOT_FOUND', 'group g-9 not found'),
    );
    expect(await card.prepare({ id: 'g-9', name: 'Work' })).toMatchObject({
      ok: false,
      code: 'GROUP_NOT_FOUND',
    });
  });

  it('refuses a change that changes nothing', async () => {
    const { card } = fakes();
    expect(
      await card.prepare({ id: 'g-1', name: 'Work', color: 'blue' }),
    ).toMatchObject({ ok: false, code: 'NOTHING_TO_SAVE' });
  });

  it('answers not-saved when the group changed after the card was shown', async () => {
    const { groups, card } = fakes();
    const prepared = await card.prepare({ id: 'g-1', name: 'Renamed' });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    groups.get.mockResolvedValueOnce({ ...GROUP, name: 'Edited elsewhere' });
    const outcome = await card.write(prepared.card.plan, {
      runId: 'r',
      requestId: 'q',
    });
    expect(outcome).toMatchObject({ status: 'not-saved' });
    expect(groups.update).not.toHaveBeenCalled();
  });
});

describe('a new sidebar group card', () => {
  it('is answered with Apply, the button that makes the group', async () => {
    const { card } = fakes();
    expect(await card.prepare({ name: 'Work' })).toMatchObject({
      ok: true,
      card: { input: { primary: 'Apply' } },
    });
  });
});
