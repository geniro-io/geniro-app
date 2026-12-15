import { BadRequestException, BaseException } from '@packages/common';
import { describe, expect, it } from 'vitest';

import { detailField, detailOf } from './error-detail';

describe('detailOf', () => {
  it('reads what detailField wrote', () => {
    const error = new BaseException('TEAM_OVERLAY_UNREADABLE', 400, {
      description: 'Project “Web”: team “Dev” settings can’t be read.',
      fields: [detailField('~/overlays/dev/p1.overlay.yaml\nYAML parse error')],
    });

    expect(detailOf(error)).toBe(
      '~/overlays/dev/p1.overlay.yaml\nYAML parse error',
    );
  });

  it('answers null for an exception with no detail field, an empty one or a plain error', () => {
    expect(detailOf(new BadRequestException('NOPE', 'no'))).toBeNull();
    expect(
      detailOf(new BaseException('X', 400, { fields: [detailField('')] })),
    ).toBeNull();
    expect(detailOf(new Error('x'))).toBeNull();
    expect(detailOf('x')).toBeNull();
  });
});
