// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../../__tests__/mount-into-document';
import { Chip } from './chip';
import { Select } from './select';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const chip = (el: HTMLElement): HTMLElement =>
  el.querySelector<HTMLElement>('[data-slot="chip"]')!;

const trigger = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('[data-menu-trigger]')!;

describe('Chip tone', () => {
  it('exposes the tone on the element, so a screen can be asserted on', () => {
    expect(chip(render(<Chip tone="active">opus</Chip>)).dataset.tone).toBe(
      'active',
    );
    expect(chip(render(<Chip>main</Chip>)).dataset.tone).toBe('muted');
  });
});

describe('the ghost Select trigger', () => {
  it('is always active-toned — a picker exists because the value is editable', () => {
    const el = render(
      <Select
        variant="ghost"
        value="opus"
        aria-label="Model"
        groups={[{ items: [{ value: 'opus', label: 'opus' }] }]}
        onValueChange={() => {}}
      />,
    );
    expect(trigger(el).className).toContain('text-foreground');
    expect(trigger(el).className).not.toContain('text-muted-foreground');
  });
});
