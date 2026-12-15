import { describe, expect, it } from 'vitest';

import { clipCardText } from './resource-card-values';

describe('clipCardText', () => {
  it('keeps a text that fits and cuts a longer one with an ellipsis', () => {
    expect(clipCardText('short', 12)).toBe('short');
    expect(clipCardText('Payments platform', 12)).toBe('Payments pl…');
  });

  it('never splits an emoji at the cut', () => {
    const clipped = clipCardText('Мои задачи🚀 запуск', 12);

    expect(clipped).toBe('Мои задачи🚀…');
    expect(clipped).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });

  it('counts an emoji as one character when deciding whether the text fits', () => {
    expect(clipCardText('🚀🚀🚀🚀', 4)).toBe('🚀🚀🚀🚀');
  });
});
