// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  contrast,
  fillOver,
  rgbOf,
  THEMES,
  washed,
} from '../__tests__/theme-contrast';
import { NewMessagesDivider } from './new-messages-divider';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => root.unmount());
  }
  document.body.replaceChildren();
});

async function drawn(at?: string): Promise<HTMLElement> {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => {
    root.render(<NewMessagesDivider from={1} at={at} />);
  });
  return host.querySelector<HTMLElement>('[data-slot="new-messages-divider"]')!;
}

function lastOf(
  classes: string,
  prefix: 'bg' | 'text',
): { token: string; share: number | null } {
  const match = classes
    .split(' ')
    .filter((name) => new RegExp(`^${prefix}-[a-z-]+(/\\d+)?$`).test(name))
    .at(-1);
  if (match === undefined) {
    throw new Error(`the label draws no ${prefix} colour: ${classes}`);
  }
  const [name, share] = match.slice(prefix.length + 1).split('/');
  return {
    token: `--${name!}`,
    share: share === undefined ? null : Number(share) / 100,
  };
}

describe('NewMessagesDivider', () => {
  const grounds = ['--background', '--card'] as const;
  const cases = THEMES.flatMap((theme) =>
    grounds.map((ground) => [theme, ground] as const),
  );

  it.each(cases)(
    '%s: its words read at 4.5:1 or more on their label over %s',
    async (theme, ground) => {
      const label = (await drawn()).querySelector<HTMLElement>(
        '[data-slot="tag"]',
      )!;
      const classes = label.getAttribute('class') ?? '';
      const under = rgbOf(theme, ground);
      const bg = lastOf(classes, 'bg');
      const fill =
        bg.share === null
          ? fillOver(theme, bg.token, under)
          : washed(rgbOf(theme, bg.token), under, bg.share);
      const text = lastOf(classes, 'text');
      const ink =
        text.share === null
          ? rgbOf(theme, text.token)
          : washed(rgbOf(theme, text.token), fill, text.share);

      expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe('NewMessagesDivider, the time it says', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['today', new Date(2026, 11, 28, 14, 32), 'New messages · after 14:32'],
    [
      'on another day',
      new Date(2026, 11, 24, 9, 5),
      'New messages · after Dec 24, 09:05',
    ],
    [
      'in another year',
      new Date(2025, 11, 24, 9, 5),
      'New messages · after Dec 24, 2025, 09:05',
    ],
  ])(
    'says when the first unread row came: %s, on screen and to a screen reader',
    async (_when, at, words) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 28, 18, 0));
      const line = await drawn(at.toISOString());
      expect(line.textContent).toBe(words);
      expect(line.getAttribute('aria-label')).toBe(words);
    },
  );

  it.each([[''], [undefined]])(
    'says only "New messages" where the row has no time (%j)',
    async (at) => {
      const line = await drawn(at);
      expect(line.textContent).toBe('New messages');
      expect(line.getAttribute('aria-label')).toBe('New messages');
    },
  );
});
