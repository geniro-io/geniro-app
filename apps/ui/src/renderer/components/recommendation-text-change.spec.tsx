// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CONTRADICTION_ITEM } from '../__fixtures__/recommendations';
import {
  CombinedTextChange,
  ContradictionOptions,
  type MeasureTextChange,
  placeLabel,
  SizeCaption,
  TextEdits,
} from './recommendation-text-change';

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
  vi.useRealTimers();
});

function render(node: React.ReactNode): HTMLElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container;
}

describe('placeLabel', () => {
  it.each([
    ['members/reviewer/instructions', 'reviewer · instructions'],
    ['members/reviewer/role', 'reviewer · role'],
    ['members/reviewer/character', 'reviewer · character'],
    ['instructionBlocks/settings/text', 'Shared block «settings»'],
    [
      'instructionBlocks/settings/audience',
      'Shared block «settings» · who reads it',
    ],
    ['stages/review/howToWork', 'Stage review · how to work'],
    ['stages/review/goal', 'Stage review · goal'],
    ['members/reviewer/model', 'members/reviewer/model'],
    ['instructionBlocks/-', 'instructionBlocks/-'],
    ['description', 'description'],
  ])('reads %s as %s', (path, label) => {
    expect(placeLabel(path)).toBe(label);
  });
});

describe('SizeCaption', () => {
  const size = (chars: number) => ({ chars, approxTokens: chars / 4 });

  it('counts what the roles read when only the audience of a text changed', () => {
    const el = render(
      <SizeCaption
        textChange={{
          team: { before: size(800), after: size(800) },
          members: [
            { memberId: 'writer', before: size(400), after: size(300) },
            { memberId: 'lead', before: size(400), after: size(300) },
          ],
        }}
      />,
    );

    expect(el.textContent).toContain(
      '−200 characters for 2 roles · about −50 tokens',
    );
  });
});

describe('TextEdits', () => {
  it('draws added text as additions only and removed text as removals only', () => {
    const el = render(
      <TextEdits
        changes={[
          { path: 'members/a/role', before: null, after: 'new line' },
          { path: 'members/b/role', before: 'gone line\n', after: null },
        ]}
        textChange={undefined}
      />,
    );
    const rows = [
      ...el.querySelectorAll('[data-slot="recommendation-text-edit"]'),
    ].map((edit) => ({
      place: edit.firstElementChild?.textContent,
      diff: edit.querySelector('[data-slot="diff"]')?.textContent,
    }));

    expect(rows).toEqual([
      { place: 'a · role · added', diff: '+new line' },
      { place: 'b · role · removed', diff: '-gone line' },
    ]);
    expect(
      el.querySelector('[data-slot="recommendation-role-sizes"]'),
    ).toBeNull();
  });
});

describe('ContradictionOptions', () => {
  it('is one radio group, naming each option and its consequence', () => {
    const onPick = vi.fn();
    const el = render(
      <ContradictionOptions
        itemId="W-11"
        options={CONTRADICTION_ITEM.options!}
        chosen="a"
        locked={false}
        folds={{ isOpen: () => false, toggle: () => undefined }}
        onPick={onPick}
      />,
    );
    const radios = [...el.querySelectorAll<HTMLInputElement>('input')];

    expect(radios.map((input) => input.type)).toEqual(['radio', 'radio']);
    expect(new Set(radios.map((input) => input.name)).size).toBe(1);
    expect(radios.map((input) => input.getAttribute('aria-label'))).toEqual([
      'Only the user merges',
      'The reviewer merges what passes',
    ]);
    expect(
      document.getElementById(radios[0]!.getAttribute('aria-describedby')!)
        ?.textContent,
    ).toContain('pull requests wait for you');
    for (const radio of radios) {
      expect(radio.className).not.toContain('sr-only');
      expect(radio.parentElement!.className).toContain('relative');
    }
    act(() => radios[1]!.click());
    expect(onPick).toHaveBeenCalledWith('b');
  });
});

describe('CombinedTextChange', () => {
  const wait = async (): Promise<void> => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
  };

  it('says the text stays as it is when the ticked items change no size', async () => {
    vi.useFakeTimers();
    const team = { chars: 800, approxTokens: 200 };
    const measure = vi.fn<MeasureTextChange>().mockResolvedValue({
      textChange: { team: { before: team, after: team }, members: [] },
      unavailable: null,
    });
    const el = render(
      <CombinedTextChange ids={['W-2']} choices={{}} measure={measure} />,
    );
    await wait();

    expect(el.textContent).toContain(
      'The ticked items leave the team’s text as it is.',
    );
  });

  it('asks once for a burst of ticks, with the ids in one order', async () => {
    vi.useFakeTimers();
    const measure = vi
      .fn<MeasureTextChange>()
      .mockResolvedValue({ textChange: null, unavailable: null });
    const el = render(
      <CombinedTextChange ids={['W-2']} choices={{}} measure={measure} />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    act(() => {
      root!.render(
        <CombinedTextChange
          ids={['W-2', 'W-1']}
          choices={{ 'W-1': 'a', 'W-9': 'b' }}
          measure={measure}
        />,
      );
    });
    await wait();

    expect(measure).toHaveBeenCalledOnce();
    expect(measure).toHaveBeenCalledWith(['W-1', 'W-2'], { 'W-1': 'a' });
    expect(el.textContent).toContain(
      'The ticked items leave the team’s text as it is.',
    );
  });
});
