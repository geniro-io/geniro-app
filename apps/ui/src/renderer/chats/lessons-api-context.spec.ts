import { describe, expect, it } from 'vitest';

import { NearDuplicateError } from '../components/use-memory-editor';
import type { DaemonApis } from '../daemon-api';
import { described, documentsReaderOf } from './lessons-api-context';

describe('documentsReaderOf', () => {
  it('offers the documents past the daemon’s first page too', async () => {
    const api = {
      listKnowledge: ({ cursor }: { cursor?: string }) =>
        Promise.resolve(
          cursor === undefined
            ? { documents: [{ handle: 'a', title: 'A' }], next: 'more' }
            : { documents: [{ handle: 'b', title: 'B' }], next: null },
        ),
    } as unknown as DaemonApis['knowledge'];

    expect(await documentsReaderOf(api)!('proj-1')).toEqual([
      { handle: 'a', title: 'A' },
      { handle: 'b', title: 'B' },
    ]);
  });
});

describe('described', () => {
  it('keeps the handles a near-duplicate refusal names', async () => {
    const refused = described(
      Promise.reject(
        new Error(
          'daemon POST /v1/lessons/lp-1/update-rule failed (409): {"code":"MEMORY_NEAR_DUPLICATE","message":"similar entries exist: m1106, m7"}',
        ),
      ),
    );

    await expect(refused).rejects.toBeInstanceOf(NearDuplicateError);
    await expect(refused).rejects.toMatchObject({ handles: ['m1106', 'm7'] });
  });

  it("passes any other refusal on as the daemon's sentence", async () => {
    const refused = described(
      Promise.reject(
        new Error(
          'daemon POST /v1/lessons/lp-1/save failed (409): {"code":"LESSON_DECIDED","message":"this lesson is decided already"}',
        ),
      ),
    );

    await expect(refused).rejects.not.toBeInstanceOf(NearDuplicateError);
    await expect(refused).rejects.toThrow('this lesson is decided already');
  });
});
