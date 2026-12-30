import { expect, it, vi } from 'vitest';

import { carryAttached } from './attached-files';

const there = (path: string): Promise<string> =>
  Promise.resolve(`/srv/uploads/${path.split('/').at(-1)}`);

it('sends along what was attached and leaves a typed path as typed', async () => {
  expect(
    await carryAttached(
      'Read /Users/me/plan.pdf, /Users/me/plan and /Users/me/typed.txt',
      ['/Users/me/plan', '/Users/me/plan.pdf'],
      there,
    ),
  ).toBe(
    'Read /srv/uploads/plan.pdf, /srv/uploads/plan and /Users/me/typed.txt',
  );
});

it('says which file failed', async () => {
  const carry = vi.fn(() => Promise.reject(new Error('too large')));

  await expect(
    carryAttached('See /Users/me/gone.txt', ['/Users/me/gone.txt'], carry),
  ).rejects.toThrow('gone.txt could not be sent along: too large');
});
