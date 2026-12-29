// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { ComparisonCard } from './comparison-block';
import type { ComparisonSpec } from './comparison-payload';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

const SPEC: ComparisonSpec = {
  title: 'Local store for the daemon',
  options: [
    { name: 'SQLite', note: 'embedded, one file' },
    { name: 'Postgres', note: null },
  ],
  criteria: [
    {
      label: 'Setup cost',
      cells: [
        { value: 'none — a file', verdict: 'good' },
        { value: 'a server to run', verdict: 'bad' },
      ],
    },
    {
      label: 'Concurrency',
      cells: [
        { value: 'one writer', verdict: 'bad' },
        { value: 'many', verdict: 'good' },
      ],
    },
    {
      label: 'Wire format',
      cells: [
        { value: '', verdict: 'neutral' },
        { value: 'the same', verdict: 'neutral' },
      ],
    },
  ],
  recommendation: {
    option: 'SQLite',
    reason: 'the daemon is single-writer and local-first by rule',
  },
  recommendedIndex: 0,
};

const cells = (el: HTMLElement): HTMLElement[] => [
  ...el.querySelectorAll<HTMLElement>('[data-slot="comparison-cell"]'),
];

describe('ComparisonCard', () => {
  it('asks for a wider table when a column holds a longer word', () => {
    const widthAsked = (name: string): number =>
      parseFloat(
        render(
          <ComparisonCard
            comparison={{
              ...SPEC,
              options: [{ name, note: null }, SPEC.options[1]!],
              criteria: [{ ...SPEC.criteria[2]!, label: 'Cost' }],
            }}
          />,
        ).querySelector('table')!.style.minWidth,
      );

    expect(widthAsked('Internationalisation')).toBeGreaterThan(
      widthAsked('SQLite'),
    );
  });

  it('draws options as columns and criteria as rows', () => {
    const el = render(<ComparisonCard comparison={SPEC} />);
    expect(el.querySelectorAll('[data-slot="comparison-option"]')).toHaveLength(
      2,
    );
    expect(el.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(cells(el)).toHaveLength(6);
    const text = el.textContent ?? '';
    for (const shown of [
      'Local store for the daemon',
      'SQLite',
      'embedded, one file',
      'Postgres',
      'Setup cost',
      'none — a file',
      'Concurrency',
      'many',
    ]) {
      expect(text).toContain(shown);
    }
  });

  it('marks the recommended column AND states its reason', () => {
    // Only the head would leave a verdict with no argument; only the foot
    // would leave the reader matching a name back to a column.
    const el = render(<ComparisonCard comparison={SPEC} />);
    const heads = [...el.querySelectorAll('[data-slot="comparison-option"]')];
    expect(heads[0]?.getAttribute('data-recommended')).toBe('true');
    expect(heads[1]?.getAttribute('data-recommended')).toBe('false');
    expect(
      el.querySelector('[data-slot="comparison-recommendation"]')?.textContent,
    ).toBe('Why SQLite: the daemon is single-writer and local-first by rule');
  });

  it('omits the answer line entirely when there is no recommendation', () => {
    const el = render(
      <ComparisonCard
        comparison={{ ...SPEC, recommendation: null, recommendedIndex: null }}
      />,
    );
    expect(
      el.querySelector('[data-slot="comparison-recommendation"]'),
    ).toBeNull();
  });

  it('scrolls WIDE content inside its own container', () => {
    // The repo rule: a wide table must never make the page scroll sideways.
    const el = render(<ComparisonCard comparison={SPEC} />);
    expect(el.querySelector('.overflow-x-auto')).toBeTruthy();
  });
});
