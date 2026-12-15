import { describe, expect, it } from 'vitest';

import { detailOfFields } from './error-detail';

describe('detailOfFields', () => {
  it('reads the detail field among the others', () => {
    expect(
      detailOfFields([
        { name: 'other', message: 'x' },
        { name: 'detail', path: 'detail', message: '~/a.yaml\nparse error' },
      ]),
    ).toBe('~/a.yaml\nparse error');
  });

  it('answers null when there is none, or the fields are not a list of fields', () => {
    expect(detailOfFields([{ name: 'other', message: 'x' }])).toBeNull();
    expect(detailOfFields([{ name: 'detail', message: 5 }])).toBeNull();
    expect(detailOfFields([null, 'detail'])).toBeNull();
    expect(detailOfFields(undefined)).toBeNull();
    expect(detailOfFields({ name: 'detail', message: 'x' })).toBeNull();
  });
});
