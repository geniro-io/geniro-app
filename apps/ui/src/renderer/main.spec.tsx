// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

import './main';

const started = vi.hoisted(() => ({ count: 0 }));

vi.mock('./styles/global.css', () => ({}));
vi.mock('./start-renderer', () => ({
  startRenderer: () => {
    started.count += 1;
  },
}));

it('starts the renderer once, the moment the entry module is evaluated', () => {
  expect(started.count).toBe(1);
});
