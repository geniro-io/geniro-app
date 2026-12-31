import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

import { MachineSilentError } from '../machines/machine-bridge';
import { CodeDoor } from './code-door';

const RUN = '3f0f6c1e-8a0f-4c37-9a61-0d5f6c2b7a11';
let door: CodeDoor;
let folder: string;
const machine = vi.fn();

beforeEach(async () => {
  mocks.userData = mkdtempSync(join(tmpdir(), 'geniro-door-'));
  folder = mkdtempSync(join(tmpdir(), 'geniro-door-folder-'));
  door = new CodeDoor({
    token: () => 'shared-secret',
    machine: () => machine,
    mayTake: () => false,
    log: () => undefined,
  });
  await door.open();
});
afterEach(() => door.close());

const ask = (headers: Record<string, string>) =>
  fetch(`http://127.0.0.1:${door.port()}/place`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      machineId: 'box',
      runId: RUN,
      folder,
      freshCopy: false,
      projectId: null,
      again: null,
    }),
  });

it('sends nothing for one who cannot show the secret of this launch', async () => {
  for (const headers of [{}, { 'x-geniro-main': 'shared-secreT' }]) {
    expect((await ask(headers as Record<string, string>)).status).toBe(403);
  }
  expect(machine).not.toHaveBeenCalled();
});

it('tells a machine that may answer later from one that refused', async () => {
  machine.mockRejectedValueOnce(new MachineSilentError('Box: silent'));
  expect((await ask({ 'x-geniro-main': 'shared-secret' })).status).toBe(503);

  machine.mockRejectedValueOnce(new Error('Box: no room'));
  const refused = await ask({ 'x-geniro-main': 'shared-secret' });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toEqual({ message: 'Box: no room' });
});
