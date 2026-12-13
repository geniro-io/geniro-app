import { describe, expect, it, vi } from 'vitest';

import { MeasureRecommendationsDto } from '../../agents/dto/chat.dto';
import type { TeamInstructionReviewService } from '../services/team-instruction-review.service';
import { RecommendationsTextController } from './recommendations-text.controller';

describe('RecommendationsTextController', () => {
  it('measures the ticked items of the card it is asked about', async () => {
    const answer = { textChange: null, unavailable: 'the team is gone' };
    const measureSelection = vi.fn(async () => answer);
    const controller = new RecommendationsTextController({
      measureSelection,
    } as unknown as TeamInstructionReviewService);
    const body = { cardSeq: 7, ids: ['W-1'], choices: { 'W-1': 'a' as const } };

    expect(await controller.measure('run-1', body)).toBe(answer);
    expect(measureSelection).toHaveBeenCalledWith('run-1', body);
  });

  it.each([
    ['no item', { cardSeq: 7, ids: [] }],
    [
      'an option no card has',
      { cardSeq: 7, ids: ['W-1'], choices: { 'W-1': 'z' } },
    ],
    ['no card', { ids: ['W-1'] }],
  ])('refuses a body with %s', (_what, body) => {
    expect(MeasureRecommendationsDto.schema.safeParse(body).success).toBe(
      false,
    );
  });
});
