// @vitest-environment jsdom
import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { ThreadFindBar } from './thread-find-bar';

const openRoot = mountRoots();

const HITS = [1, 2].map((seq) => ({
  seq,
  kind: 'message' as const,
  role: 'assistant',
  snippet: `bloom ${seq}`,
  createdAt: '2026-09-05T10:00:00.000Z',
}));

function Harness({
  onJump,
  initial = 'bloom',
  hits = HITS,
}: {
  onJump: (seq: number) => void;
  initial?: string;
  hits?: typeof HITS;
}) {
  const [query, setQuery] = useState(initial);
  return (
    <ThreadFindBar
      search={{
        query,
        setQuery,
        hits,
        partialReason: null,
        loading: false,
        error: null,
        tooShort: false,
        retry: () => undefined,
        reset: () => undefined,
      }}
      onClose={() => undefined}
      onJump={onJump}
    />
  );
}

const typeInto = (field: HTMLInputElement, text: string): void => {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};

function mount(phone: boolean): HTMLElement {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => ({
      matches: phone,
      media,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
  const { root, container } = openRoot();
  act(() => root.render(<Harness onJump={() => undefined} />));
  return container;
}

const field = (container: HTMLElement): HTMLInputElement =>
  container.querySelector('input')!;
const rows = (container: HTMLElement): HTMLButtonElement[] => [
  ...container.querySelectorAll<HTMLButtonElement>('li > button'),
];
const press = (element: Element, key: string): void => {
  act(() => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
};

afterEach(() => vi.unstubAllGlobals());

describe('ThreadFindBar result marks', () => {
  it('marks every word of the query, not only the whole phrase', () => {
    const { root, container } = openRoot();
    vi.stubGlobal(
      'matchMedia',
      vi.fn((media: string) => ({
        matches: false,
        media,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );
    act(() =>
      root.render(
        <Harness
          onJump={() => undefined}
          initial="bloom Gateway"
          hits={[{ ...HITS[0]!, snippet: 'the gateway keeps a bloom filter' }]}
        />,
      ),
    );

    expect(
      [...container.querySelectorAll('mark')].map((mark) => mark.textContent),
    ).toEqual(['gateway', 'bloom']);
  });
});

describe('ThreadFindBar on a phone', () => {
  it('keeps the field at the size iOS does not zoom into', () => {
    const container = mount(true);

    expect(field(container).className).toContain('max-sm:text-[16px]');
  });

  it('folds the results and lets the keyboard go once one is picked', () => {
    const container = mount(true);

    press(field(container), 'Enter');

    expect(rows(container)).toHaveLength(0);
    expect(container.textContent).toContain('2 of 2');
    expect(document.activeElement).not.toBe(field(container));
  });

  it('folds on a tapped result and on the arrows', () => {
    const container = mount(true);

    act(() => rows(container)[1]!.click());
    expect(rows(container)).toHaveLength(0);

    act(() => field(container).click());
    expect(rows(container)).toHaveLength(2);
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Next match"]')!
        .click();
    });
    expect(rows(container)).toHaveLength(0);
  });

  it('shows the results again when the field is taken up or typed in', () => {
    const container = mount(true);
    press(field(container), 'Enter');

    act(() => field(container).focus());
    expect(rows(container)).toHaveLength(2);

    press(field(container), 'Enter');
    act(() => typeInto(field(container), 'bloom filter'));
    expect(rows(container)).toHaveLength(2);
  });
});

describe('ThreadFindBar field when the match counter takes room', () => {
  const typedUpTo = (caret: number): HTMLInputElement => {
    const { root, container } = openRoot();
    vi.stubGlobal(
      'matchMedia',
      vi.fn((media: string) => ({
        matches: true,
        media,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );
    const draw = (hits: typeof HITS): void =>
      act(() => root.render(<Harness onJump={() => undefined} hits={hits} />));
    draw([]);
    const input = field(container);
    input.setSelectionRange(caret, caret);
    Object.defineProperty(input, 'scrollWidth', { value: 300 });
    Object.defineProperty(input, 'scrollLeft', { value: 0, writable: true });
    draw(HITS);
    return input;
  };

  it('keeps the end of the query and its caret in view', () => {
    expect(typedUpTo('bloom'.length).scrollLeft).toBe(300);
  });

  it('does not pull the text away from a caret set in the middle', () => {
    expect(typedUpTo(2).scrollLeft).toBe(0);
  });
});

describe('ThreadFindBar on a wide window', () => {
  it('keeps the results and the field focused after a pick', () => {
    const container = mount(false);

    press(field(container), 'Enter');

    expect(rows(container)).toHaveLength(2);
    expect(document.activeElement).toBe(field(container));
  });
});
