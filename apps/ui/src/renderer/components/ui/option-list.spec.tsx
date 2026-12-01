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
  it('draws a SQUARE box for many and a ROUND one for one', () => {
    // The whole point of the control: the shape is what tells a reader, before
    // they click, whether a second pick adds to the first or replaces it. If
    // the two arities ever render the same indicator the user is back to
    // reading the hint sentence, which is the defect this replaced.
    const many = indicatorOf(optionsOf(list('many'))[0]!)!;
    const one = indicatorOf(optionsOf(list('one'))[0]!)!;

    expect(many.className).toContain('rounded-sm');
    expect(one.className).toContain('rounded-full');
    expect(many.className).not.toBe(one.className);
  });

  it('gives `none` no indicator and no pressed state at all', () => {
    // `none` is the answer-on-click card: the press IS the submission, so
    // nothing is ever left sitting in a box. An empty checkbox there would
    // promise a staging step that does not exist, and the user would go looking
    // for the button that confirms it.
    const button = optionsOf(list('none', ['Red']))[0]!;

    expect(indicatorOf(button)).toBeNull();
    expect(button.hasAttribute('aria-pressed')).toBe(false);
  });

  it('stacks the unframed arities one per line and lets `none` flow', () => {
    // Options with a dot or a box carry no frame, and unframed options side by
    // side run into one ragged line of text — reported after a row was tried
    // ("давай это делать… одну на строку"). So `one` and `many` are a column,
    // with or without explanations under the labels. `none` keeps its outline,
    // and framed buttons can share a line.
    const groupOf = (arity: OptionArity, details?: string[]): string =>
      render(
        <OptionList
          options={['Nothing', 'Have notes']}
          details={details}
          selected={[]}
          arity={arity}
          onPick={() => {}}
        />,
      ).querySelector('[role="group"]')!.className;
    const explained = ['Only the choice above.', 'Type them into Other.'];

    for (const arity of ['one', 'many'] as const) {
      expect(groupOf(arity)).toContain('flex-col');
      expect(groupOf(arity, explained)).toContain('flex-col');
      expect(groupOf(arity, explained)).not.toContain('flex-wrap');
    }
    expect(groupOf('none')).toContain('flex-wrap');
    expect(groupOf('none')).not.toContain('flex-col');
  });

  it('frames an option only where no indicator marks it as pickable', () => {
    // Reported: a border around every option boxed the list into cards. Where
    // a dot or box is drawn it already says "pickable" and "picked", so no
    // frame. `none` draws no indicator, and without its frame
    // an option would read as plain text rather than as a button.
    const hasBorder = (button: HTMLButtonElement): boolean =>
      button.className.split(/\s+/).includes('border');

    expect(optionsOf(list('one', ['Red'])).some(hasBorder)).toBe(false);
    expect(optionsOf(list('many', ['Red'])).some(hasBorder)).toBe(false);
    expect(optionsOf(list('none')).every(hasBorder)).toBe(true);
  });

  it('marks the pick with the indicator alone, not a highlighted block', () => {
    // Reported: "давай без выделения полностью блока… оставим только точку".
    // A picked option draws exactly like an unpicked one apart from its
    // indicator, which is filled: the box with the primary ink, the dot's
    // ring closed to a 4.5px primary one.
    const picked = {
      many: 'bg-primary',
      one: 'inset_0_0_0_4.5px_var(--primary)',
    };
    for (const arity of ['one', 'many'] as const) {
      const [red, blue] = optionsOf(list(arity, ['Red']));
      expect(red!.className).toBe(blue!.className);
      expect(red!.className).not.toContain('bg-primary');
      expect(indicatorOf(red!)!.className).toContain(picked[arity]);
      expect(indicatorOf(blue!)!.className).not.toContain(picked[arity]);
    }
  });

  it('tints only the picked option when asked to', () => {
    const [red, blue] = optionsOf(
      render(
        <OptionList
          options={['Red', 'Blue']}
          selected={['Red']}
          arity="one"
          tintChosen
          onPick={vi.fn()}
        />,
      ),
    );
    expect(red!.className.split(/\s+/)).toContain('bg-card');
    expect(blue!.className.split(/\s+/)).not.toContain('bg-card');
  });

  it('stretches every option to the list’s width when it tints the pick', () => {
    const group = (tintChosen: boolean): string[] =>
      optionsOf(
        render(
          <OptionList
            options={['Red', 'Blue']}
            selected={['Red']}
            arity="one"
            tintChosen={tintChosen}
            onPick={vi.fn()}
          />,
        ),
      )[0]!.parentElement!.className.split(/\s+/);
    expect(group(true)).toContain('items-stretch');
    expect(group(true)).not.toContain('items-start');
    expect(group(false)).toContain('items-start');
  });

  it('reports the arity in the group name, not only in the drawing', () => {
    // A screen reader gets no shape. Without this the two arities are
    // indistinguishable to it — which is the same failure, one sense over.
    const name = (arity: OptionArity): string =>
      list(arity).querySelector('[role="group"]')!.getAttribute('aria-label')!;

    expect(name('many')).toContain('pick as many as apply');
    expect(name('one')).toContain('pick one');
    expect(name('none')).toContain('answers straight away');
  });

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

  it('keeps a long label readable instead of forcing it onto one line', () => {
    // Options arrive as anything from three words to a full sentence. A row of
    // `whitespace-nowrap` pills — the composer-chip look this deliberately does
    // NOT reuse — turns the long ones into a horizontally ragged brick wall.
    const button = optionsOf(list('one'))[0]!;

    expect(button.className).toContain('max-w-full');
    expect(button.className).not.toContain('whitespace-nowrap');
    expect(button.querySelector('span:last-child')!.className).toContain(
      'break-words',
    );
  });
});
