// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArtifactAnswersStore } from './published-artifact';

/** The outbox as a freshly loaded page reads it: its own memory empty, the device's kept. */
async function loaded() {
  vi.resetModules();
  return import('./artifact-answers-outbox');
}

const storeSaving = (
  save: ArtifactAnswersStore['save'],
): ArtifactAnswersStore =>
  ({ runId: 'run-1', save }) as unknown as ArtifactAnswersStore;

const watcher = { saved: () => undefined, notice: () => undefined };

describe('a page’s picks across a reload', () => {
  afterEach(async () => {
    (await loaded()).forgetArtifactAnswers('run-1');
    vi.useRealTimers();
  });

  it('sends a pick the daemon had not taken when the page was reloaded', async () => {
    vi.useFakeTimers();
    const before = await loaded();
    const lost = storeSaving(() => Promise.reject(new Error('daemon gone')));
    before.keepArtifactAnswer(lost, 'plan', 'q1', {
      value: 'A',
      frame: Symbol('frame'),
      seq: 1,
    });
    await vi.advanceTimersByTimeAsync(before.ANSWERS_SAVE_DELAY_MS);

    const after = await loaded();
    const save = vi.fn(async () => ({ q1: 'A' }));
    after.watchArtifactAnswers(
      storeSaving(save),
      'plan',
      Symbol('frame'),
      watcher,
    );
    await vi.advanceTimersByTimeAsync(0);

    expect(save).toHaveBeenCalledWith('plan', { q1: 'A' }, expect.anything());
  });

  it('sends nothing for a pick the daemon took before the reload', async () => {
    vi.useFakeTimers();
    const before = await loaded();
    before.keepArtifactAnswer(
      storeSaving(async () => ({ q1: 'A' })),
      'plan',
      'q1',
      { value: 'A', frame: Symbol('frame'), seq: 1 },
    );
    await vi.advanceTimersByTimeAsync(before.ANSWERS_SAVE_DELAY_MS);

    const after = await loaded();
    const save = vi.fn(async () => ({}));
    after.watchArtifactAnswers(
      storeSaving(save),
      'plan',
      Symbol('frame'),
      watcher,
    );
    await vi.advanceTimersByTimeAsync(0);

    expect(save).not.toHaveBeenCalled();
  });
});
