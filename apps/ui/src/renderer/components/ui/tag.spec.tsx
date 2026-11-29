// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { Tag } from './tag';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

function render(node: React.ReactElement): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container.querySelector<HTMLElement>('[data-slot="tag"]')!;
}

describe('Tag', () => {
  it('draws the neutral tag on the accent ground in muted text, with no dot', () => {
    const tag = render(<Tag>Merged</Tag>);
    expect(tag.className).toContain('bg-accent');
    expect(tag.className).toContain('text-muted-foreground');
    expect(tag.className).toContain('h-[18px]');
    expect(tag.querySelector('span[aria-hidden]')).toBeNull();
  });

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

  it('names the hue on the dot and ground of each colour', () => {
    const pairs = [
      ['sky', 'bg-info', 'bg-info-soft'],
      ['green', 'bg-success', 'bg-success-soft'],
      ['caramel', 'bg-attention', 'bg-attention-soft'],
      ['crimson', 'bg-destructive', 'bg-destructive-soft'],
    ] as const;
    for (const [hue, dot, ground] of pairs) {
      const tag = render(
        <Tag variant="type" hue={hue}>
          x
        </Tag>,
      );
      expect(tag.className).toContain(ground);
      expect(tag.querySelector('span[aria-hidden]')?.className).toContain(dot);
      act(() => root?.unmount());
      container?.remove();
    }
  });

  it('draws a neutral type tag with its dot in hint and its words muted', () => {
    const tag = render(
      <Tag variant="type" hue="neutral">
        About you
      </Tag>,
    );
    expect(tag.className).toContain('bg-accent');
    expect(tag.className).toContain('text-muted-foreground');
    expect(tag.querySelector('span[aria-hidden]')?.className).toContain(
      'bg-hint',
    );
  });

  it('draws a kind tag with its icon in the hue colour and its own height', () => {
    const tag = render(
      <Tag variant="kind" hue="green" icon={<svg data-testid="icon" />}>
        Improved
      </Tag>,
    );
    expect(tag.className).toContain('h-[22px]');
    expect(tag.className).toContain('bg-success-soft');
    const icon = tag.querySelector('span[aria-hidden]');
    expect(icon?.className).toContain('text-success');
    expect(icon?.querySelector('[data-testid="icon"]')).not.toBeNull();
  });

  it('draws no ring or border of its own', () => {
    const tag = render(
      <Tag variant="kind" hue="sky">
        New
      </Tag>,
    );
    expect(tag.className).not.toMatch(/\bring|\bborder/);
  });
});
