import { expect, it, vi } from 'vitest';

import { rememberAttached, uploadAttached } from './attached-files';

const there = (file: File): Promise<string> =>
  Promise.resolve(`/srv/uploads/${file.name}`);

it('sends along what was attached and leaves a typed path as typed', async () => {
  rememberAttached('/Users/me/plan', new File(['a'], 'plan'));
  rememberAttached('/Users/me/plan.pdf', new File(['b'], 'plan.pdf'));

  expect(
    await uploadAttached(
      'Read /Users/me/plan.pdf, /Users/me/plan and /Users/me/typed.txt',
      there,
    ),
  ).toBe(
    'Read /srv/uploads/plan.pdf, /srv/uploads/plan and /Users/me/typed.txt',
  );
});

it('uploads nothing the text names no more, and says which file failed', async () => {
  rememberAttached('/Users/me/gone.txt', new File(['a'], 'gone.txt'));
  const upload = vi.fn(() => Promise.reject(new Error('too large')));

  expect(await uploadAttached('Never mind', upload)).toBe('Never mind');
  expect(upload).not.toHaveBeenCalled();
  await expect(
    uploadAttached('See /Users/me/gone.txt', upload),
  ).rejects.toThrow('gone.txt could not be sent along: too large');
});
