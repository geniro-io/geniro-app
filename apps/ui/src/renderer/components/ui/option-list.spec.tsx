// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type OptionArity, OptionList } from './option-list';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { root: Root; host: HTMLDivElement }[] = [];

function render(node: React.ReactElement): HTMLElement {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(node);
  });
  mounted.push({ root, host });
  return host;
}

afterEach(() => {
  act(() => {
    for (const { root } of mounted) {
      root.unmount();
    }
  });
  for (const { host } of mounted) {
    host.remove();
  }
  mounted.length = 0;
});

function optionsOf(el: HTMLElement): HTMLButtonElement[] {
  return [...el.querySelectorAll('button')];
}

function indicatorOf(button: HTMLButtonElement): HTMLElement | null {
  return button.querySelector('[data-slot="option-indicator"]');
}

function list(arity: OptionArity, selected: string[] = []): HTMLElement {
  return render(
    <OptionList
      options={['Red', 'Blue']}
      selected={selected}
      arity={arity}
      onPick={vi.fn()}
    />,
  );
}

describe('OptionList', () => {
  it('marks exactly the picked options as pressed', () => {
    const [red, blue] = optionsOf(list('many', ['Blue']));

    expect(red!.getAttribute('aria-pressed')).toBe('false');
    expect(blue!.getAttribute('aria-pressed')).toBe('true');
    // …and the tick is drawn on the pressed one only.
    expect(indicatorOf(red!)!.querySelector('svg')).toBeNull();
    expect(indicatorOf(blue!)!.querySelector('svg')).not.toBeNull();
  });

  it('reports the label that was clicked', () => {
    const onPick = vi.fn();
    const el = render(
      <OptionList
        options={['Red', 'Blue']}
        selected={[]}
        arity="one"
        onPick={onPick}
      />,
    );
    act(() => {
      optionsOf(el)[1]!.click();
    });
    expect(onPick).toHaveBeenCalledWith('Blue');
  });
});
