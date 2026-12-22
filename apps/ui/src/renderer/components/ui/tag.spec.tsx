// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { mountRoots } from '../../__tests__/mount-into-document';
import { Tag } from './tag';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

function render(node: React.ReactElement): HTMLElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(node);
  });
  return container.querySelector<HTMLElement>('[data-slot="tag"]')!;
}

describe('Tag', () => {
  it('puts a dot in the hue and fills the ground with the hue soft tone, for a type tag', () => {
    const tag = render(
      <Tag variant="type" hue="violet">
        Feedback
      </Tag>,
    );
    expect(tag.className).toContain('bg-violet-soft');
    expect(tag.className).toContain('text-foreground');
    expect(tag.querySelector('span[aria-hidden]')?.className).toContain(
      'bg-violet',
    );
  });

});
