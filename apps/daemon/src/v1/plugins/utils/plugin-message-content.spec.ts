import { describe, expect, it } from 'vitest';

import type { PluginMessageFile } from '../plugins.types';
import { readMessageItems } from './plugin-message-content';

const MESSAGE: PluginMessageFile = {
  from: 'check',
  title: 'Day summary',
  intro: '/intro',
  items: '/items',
  buttons: [],
};

describe('readMessageItems', () => {
  it('keeps plain text, https links and known projects alone', () => {
    const read = readMessageItems(
      MESSAGE,
      {
        intro: 'Two things\nwait.',
        items: [
          {
            id: 7,
            mark: 'v1',
            title: 'Pay\u202e the bill',
            project: 'Atlas',
            link: 'https://mail.example.com/7',
            at: '2027-01-04T08:00:00Z',
            task: 'Find the bill.\nPay it.',
          },
          {
            id: 'b',
            title: 'Look',
            project: 'Unknown',
            link: 'javascript:alert(1)',
          },
          { id: 'b', title: 'Twice' },
          { title: 'No id' },
        ],
      },
      (name) => (name === 'Atlas' ? 'p-atlas' : null),
    );

    expect(read).toMatchObject({
      ok: true,
      intro: 'Two things wait.',
      items: [
        {
          row: 0,
          id: '7',
          mark: 'v1',
          title: 'Pay the bill',
          projectId: 'p-atlas',
          link: 'https://mail.example.com/7',
          task: 'Find the bill.\nPay it.',
        },
        { row: 1, id: 'b', title: 'Look', projectId: null, link: null },
      ],
    });
  });

  it('says why nothing reads instead of taking it for an empty answer', () => {
    expect(readMessageItems(MESSAGE, { items: 'none' }, () => null).ok).toBe(
      false,
    );
    expect(
      readMessageItems(MESSAGE, { items: [{ name: 'x' }] }, () => null).ok,
    ).toBe(false);
    expect(readMessageItems(MESSAGE, { items: [] }, () => null)).toMatchObject({
      ok: true,
      items: [],
    });
  });
});
