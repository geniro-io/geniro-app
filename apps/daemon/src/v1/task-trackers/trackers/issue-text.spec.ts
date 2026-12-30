import { describe, expect, it } from 'vitest';

import { TASK_DESCRIPTION_MAX, TASK_TITLE_MAX } from '../../tasks/tasks.types';
import { descriptionOf, issueLink, titleOf } from './issue-text';

describe('what a card takes of an issue', () => {
  it('holds nothing hidden, since the card opens an agent’s conversation', () => {
    expect(titleOf(' Keep\u202E the\n cart\u200B ')).toBe('Keep the cart');
    expect(descriptionOf('a\u{E0041}b\nc', 'Linear', null)).toEqual({
      description: 'ab\nc',
      cut: false,
    });
  });

  it('fits a card’s limits and says where the rest is', () => {
    expect(titleOf('x'.repeat(500))).toHaveLength(TASK_TITLE_MAX);
    const url = 'https://linear.app/acme/issue/ENG-1/slug';
    const { description, cut } = descriptionOf(
      'y'.repeat(30_000),
      'Linear',
      url,
    );
    expect(description).toHaveLength(TASK_DESCRIPTION_MAX);
    expect(description?.endsWith(url)).toBe(true);
    expect(cut).toBe(true);
  });

  it('links only to the tracker itself', () => {
    const own = 'https://linear.app/acme/issue/ENG-1/slug';
    expect(issueLink(own, 'linear.app', 'ENG-1')).toBe(own);
    for (const url of [
      'http://linear.app/acme/issue/ENG-1',
      'https://linear.app.evil.example/acme/issue/ENG-1',
      'https://user:pass@linear.app/acme/issue/ENG-1',
      'https://linear.app/acme/issue/ENG-2',
      'https://linear.app/logout',
      `${own}?${'x'.repeat(600)}`,
      'javascript:alert(1)',
      null,
    ]) {
      expect(issueLink(url, 'linear.app', 'ENG-1')).toBeNull();
    }
  });
});
