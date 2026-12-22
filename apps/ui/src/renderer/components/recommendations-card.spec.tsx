// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CONTRADICTION_ITEM,
  DUPLICATE_ITEM,
  EXTERNAL_ITEM,
  HOTSPOTS,
  INSTRUCTION_ITEMS,
  INSTRUCTION_REVIEW,
  ITEMS,
  LOOK,
  MEMBERS,
  recommendation,
  SAMPLED_TEAM_STATS,
  SYSTEM_ITEMS,
  SYSTEM_TOOL_ITEM,
  TEAM_POPULATION,
  TEAM_STATS,
  TIMING,
} from '../__fixtures__/recommendations';
import { isBusyButton } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import type { ProjectRef } from '../projects/use-projects';
import type { MeasureTextChange } from './recommendation-text-change';
import { RecommendationsCard, systemOutcomeOf } from './recommendations-card';
import { CardLayoutProvider } from './transcript-card';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;

const openRoot = mountRoots();

function render(node: React.ReactNode): HTMLElement {
  root = openRoot().root;
  act(() => {
    root!.render(node);
  });
  return document.body;
}

const APPLY = /^Apply( \d+)? selected$/;

function button(el: HTMLElement, name: string | RegExp): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((b) =>
    name instanceof RegExp
      ? name.test(b.textContent ?? '')
      : b.textContent?.includes(name) ||
        b.getAttribute('aria-label')?.startsWith(name),
  );
  if (!found) {
    throw new Error(`no button "${name}"`);
  }
  return found;
}

function click(el: HTMLElement): void {
  act(() => {
    el.click();
  });
}

function footer(el: HTMLElement): string {
  return (
    el.querySelector('[data-slot="recommendations-footer"]')?.textContent ?? ''
  );
}

function projection(el: HTMLElement): string {
  return (
    el.querySelector('[data-slot="analysis-projection"]')?.textContent ?? ''
  );
}

function populationLine(el: HTMLElement): string {
  return (
    el.querySelector('[data-slot="analysis-population"]')?.textContent ?? ''
  );
}

function projectionRows(el: HTMLElement): string[] {
  return [...el.querySelectorAll('[data-slot="analysis-projection-row"]')].map(
    (row) => row.textContent ?? '',
  );
}

describe('RecommendationsCard', () => {
  describe('a move', () => {
    const MOVE = [
      { ...ITEMS[0]!, id: 'P-1', target: 'project' as const },
      {
        ...ITEMS[0]!,
        id: 'K-1',
        target: 'knowledge' as const,
        document: {
          place: 'project:p1',
          handle: null,
          title: 'Release checklist',
        },
        movesWith: 'P-1',
      },
      { ...ITEMS[0]!, id: 'R-9', target: 'repo' as const },
    ];
    const tick = (el: HTMLElement, id: string): HTMLButtonElement =>
      el.querySelector<HTMLButtonElement>(
        `[data-slot="recommendation-row"][data-id="${id}"] button[aria-pressed]`,
      )!;

    it.each([
      ['the document', 'K-1'],
      ['its source', 'P-1'],
    ])('ticks and unticks both sides from %s, and no other item', (_, id) => {
      const el = render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          team={false}
          items={MOVE}
          applied={null}
          outcomes={{}}
          onApply={() => undefined}
        />,
      );
      const pressed = (name: string) =>
        tick(el, name).getAttribute('aria-pressed');

      act(() => tick(el, id).click());
      expect([pressed('K-1'), pressed('P-1'), pressed('R-9')]).toEqual([
        'true',
        'true',
        'false',
      ]);

      act(() => tick(el, id).click());
      expect([pressed('K-1'), pressed('P-1')]).toEqual(['false', 'false']);
    });

  });

  it('locks the checkboxes once an Apply is sent, and queues what has no outcome yet', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team
        items={ITEMS}
        applied={['W-1', 'R-1']}
        outcomes={{
          'W-1': { status: 'applied', note: null, backup: '.backups/x.yaml' },
        }}
        onApply={vi.fn()}
      />,
    );
    const card = el.querySelector('[data-slot="recommendations-card"]')!;
    expect(card.getAttribute('data-state')).toBe('applying');
    expect(button(el, 'W-2').disabled).toBe(true);
    expect(el.querySelector('[data-slot="recommendations-footer"]')).toBeNull();
    const outcome = (id: string): string =>
      el.querySelector(`[data-id="${id}"] [data-slot="recommendation-outcome"]`)
        ?.textContent ?? '';
    expect(outcome('W-1')).toBe('Applied');
    expect(outcome('R-1')).toBe('Queued');
    expect(el.textContent).toContain('backup: .backups/x.yaml');
  });

  it('shows each outcome and its reason once every selected item has one', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team
        items={ITEMS}
        applied={['W-1', 'R-1']}
        outcomes={{
          'W-1': { status: 'skipped', note: 'already parallel', backup: null },
          'R-1': { status: 'failed', note: 'file moved', backup: null },
        }}
      />,
    );
    expect(
      el
        .querySelector('[data-slot="recommendations-card"]')!
        .getAttribute('data-state'),
    ).toBe('applied');
    const outcome = (id: string): string =>
      el.querySelector(`[data-id="${id}"] [data-slot="recommendation-outcome"]`)
        ?.textContent ?? '';
    expect(outcome('W-1')).toBe('Skipped');
    expect(outcome('R-1')).toBe('Failed');
    expect(el.textContent).toContain('already parallel');
    expect(el.textContent).toContain('file moved');
  });

  it('leaves a skipped item unticked once settled, after Keep as report and after an Apply that took only some', () => {
    const ticked = (el: HTMLElement): string[] =>
      [...el.querySelectorAll<HTMLElement>('[data-slot="recommendation-row"]')]
        .filter(
          (row) =>
            row.querySelector('button')?.getAttribute('aria-pressed') ===
            'true',
        )
        .map((row) => row.dataset.id ?? '');
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team
        items={ITEMS}
        applied={ITEMS.map((item) => item.id)}
        outcomes={Object.fromEntries(
          ITEMS.map((item) => [
            item.id,
            {
              status: 'skipped' as const,
              note: 'Kept as report',
              backup: null,
            },
          ]),
        )}
        keptAsReport
      />,
    );
    expect(ticked(el)).toEqual([]);
    act(() => {
      root!.render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          team
          items={ITEMS}
          applied={['W-1', 'R-1']}
          outcomes={{
            'W-1': { status: 'applied', note: null, backup: null },
            'R-1': { status: 'skipped', note: 'already there', backup: null },
          }}
        />,
      );
    });
    expect(ticked(el)).toEqual(['W-1']);
  });

  it("draws each member's marks and verdict beside its measured figures, ticks the items that carry a verdict out, and names who went unassessed", () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        hotspots={HOTSPOTS}
        members={MEMBERS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );
    const rows = [
      ...el.querySelectorAll<HTMLElement>('[data-slot="analysis-member"]'),
    ];
    const reviewer = rows[0]!;
    const fix = reviewer.querySelector<HTMLButtonElement>(
      '[data-slot="analysis-member-fix"]',
    )!;

    expect(rows.map((row) => row.getAttribute('data-member'))).toEqual([
      'reviewer',
      'qa',
      'builder',
    ]);
    expect(
      [...reviewer.querySelectorAll('[data-slot="mark-meter"]')].map((meter) =>
        meter.getAttribute('aria-label'),
      ),
    ).toEqual(['Usefulness 4 of 5', 'Quality 3 of 5']);
    expect(
      reviewer
        .querySelector('[data-slot="member-verdict"]')
        ?.getAttribute('data-verdict'),
    ).toBe('tune');
    expect(
      reviewer.querySelector('[data-slot="analysis-hotspot-figures"]')
        ?.textContent,
    ).toBe('34m/run53% of the agents’ time$1.80/run3 failed turns');
    expect(
      rows[2]!.querySelector('[data-slot="analysis-member-fix"]'),
    ).toBeNull();
    expect(
      el.querySelector('[data-slot="analysis-members-unassessed"]')
        ?.textContent,
    ).toBe('Not assessed: lead');
    expect(reviewer.textContent).not.toContain('Reading the full diff again');

    click(fix);
    click(button(reviewer, 'Evidence'));

    expect(
      el
        .querySelector('[data-id="W-1"] button[aria-pressed]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(footer(el)).toContain('Apply 1 selected');
    expect(reviewer.textContent).toContain('Reading the full diff again');
  });

  it.each([
    [8, 'Read all 8 runs'],
    [1, 'Read the only run'],
  ])(
    'reads a population the runs read already cover as those runs, with no averages (%i run)',
    (runs, line) => {
      const el = render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          teamStats={{
            ...SAMPLED_TEAM_STATS,
            runs,
            population: { ...TEAM_POPULATION, runs },
          }}
          team
          items={ITEMS}
          applied={null}
          outcomes={{}}
        />,
      );

      expect(populationLine(el)).toBe(line);
    },
  );

  it.each([
    [
      'no run priced',
      { costUsd: null, pricedRuns: 216 },
      'Read 8 of 216 runs. Over all 216: 58m worked · 27 turns',
    ],
    [
      'some runs unpriced',
      { costUsd: 4.6, pricedRuns: 200 },
      'Read 8 of 216 runs. Over all 216: $4.60 per run (200 priced) · 58m worked · 27 turns',
    ],
    [
      'no worked time measured',
      { workedMs: null },
      'Read 8 of 216 runs. Over all 216: $4.60 per run · 27 turns',
    ],
  ])(
    'drops a figure nothing measured, and names the priced runs when some were not (%s)',
    (_, perRun, line) => {
      const el = render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          teamStats={{
            ...SAMPLED_TEAM_STATS,
            population: {
              ...TEAM_POPULATION,
              perRun: { ...TEAM_POPULATION.perRun, ...perRun },
            },
          }}
          team
          items={ITEMS}
          applied={null}
          outcomes={{}}
        />,
      );

      expect(populationLine(el)).toBe(line);
    },
  );

  it.each([
    [
      'many runs left',
      TEAM_STATS,
      32,
      'Based on 8 of 40 runs: the other 32 were not read in time.',
    ],
    [
      'one run left',
      TEAM_STATS,
      1,
      'Based on 8 of 9 runs: the other run was not read in time.',
    ],
    [
      'none read, so no figures at all',
      null,
      140,
      'Based on 0 of 140 runs: none were read in time, so the card has no figures.',
    ],
  ])(
    'says in words how many of the analysed runs its figures are over when the daemon ran out of time (%s)',
    (_, teamStats, notFolded, sentence) => {
      const el = render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          teamStats={teamStats}
          notFolded={notFolded}
          team
          items={ITEMS}
          applied={null}
          outcomes={{}}
        />,
      );

      expect(
        el.querySelector('[data-slot="analysis-not-folded"]')?.textContent,
      ).toBe(sentence);
      expect(
        el.querySelectorAll('[data-slot="analysis-scorecard"]'),
      ).toHaveLength(teamStats === null ? 0 : 1);
    },
  );

  it.each([
    [
      'with a cost',
      TEAM_POPULATION,
      'Measured over the 8 runs read; over all 216 a run costs $4.60.',
    ],
    [
      'without one',
      {
        ...TEAM_POPULATION,
        perRun: { ...TEAM_POPULATION.perRun, costUsd: null },
      },
      'Measured over the 8 runs read of 216.',
    ],
  ])(
    'names the runs its projection measured against the population when it is larger (%s)',
    (_, population, sentence) => {
      const el = render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          teamStats={{ ...TEAM_STATS, population }}
          team
          items={ITEMS}
          applied={null}
          outcomes={{}}
        />,
      );

      expect(projection(el)).toContain(sentence);
      expect(projection(el)).toContain('items can overlap');
    },
  );

});

const PROJECTS: ProjectRef[] = [
  { id: 'p1', name: 'Billing', folder: '/work/billing' },
  { id: 'p2', name: 'Storefront', folder: '/work/storefront' },
];

type OnAction = NonNullable<
  React.ComponentProps<typeof RecommendationsCard>['actions']
>['onAction'];

function systemCard(
  onAction: OnAction,
  extra: Partial<React.ComponentProps<typeof RecommendationsCard>> = {},
): HTMLElement {
  return render(
    <RecommendationsCard
      look={LOOK}
      summary={null}
      timing={null}
      team={false}
      items={SYSTEM_ITEMS}
      applied={null}
      outcomes={{}}
      actions={{ projects: PROJECTS, onAction }}
      {...extra}
    />,
  );
}

function splitMain(el: HTMLElement): HTMLButtonElement {
  return el.querySelector<HTMLButtonElement>(
    '[data-slot="split-button"] button',
  )!;
}

function splitMenu(el: HTMLElement): HTMLElement {
  return el.querySelector<HTMLElement>(
    '[data-slot="split-button"] [data-menu-trigger]',
  )!;
}

function menuOption(label: string): HTMLElement {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((option) => option.textContent?.includes(label));
  if (!found) {
    throw new Error(`no option "${label}"`);
  }
  return found;
}

function dialogOf(el: HTMLElement): HTMLElement | null {
  return el.querySelector<HTMLElement>('[role="dialog"]');
}

function systemRow(el: HTMLElement, id: string): HTMLElement {
  return el.querySelector<HTMLElement>(
    `[data-slot="recommendation-row"][data-id="${id}"]`,
  )!;
}

describe('RecommendationsCard with system actions', () => {
  it('hands the picked items and the chosen project to onAction on confirm', () => {
    const onAction = vi.fn<OnAction>();
    const el = systemCard(onAction);

    click(button(el, 'G-1'));
    click(splitMain(el));
    click(dialogOf(el)!.querySelector<HTMLElement>('[data-menu-trigger]')!);
    click(menuOption('Storefront'));
    click(button(dialogOf(el)!, 'Create cards'));

    expect(onAction).toHaveBeenCalledWith('cards', ['G-1'], 'p2');
    expect(dialogOf(el)).toBeNull();
  });

  it('shows the ticket a filed item became, and whether its start was requested or made', () => {
    const el = systemCard(vi.fn<OnAction>(), {
      outcomes: {
        'G-1': { status: 'applied', note: 'started BIL-43', backup: null },
        'G-2': {
          status: 'applied',
          note: 'filed to start BIL-42',
          backup: null,
        },
      },
    });

    expect(
      systemRow(el, 'G-1').querySelector('[data-slot="recommendation-filed"]')
        ?.textContent,
    ).toBe('BIL-43');
    expect(
      systemRow(el, 'G-1').querySelector('[data-slot="recommendation-outcome"]')
        ?.textContent,
    ).toBe('Started');
    expect(
      systemRow(el, 'G-2').querySelector('[data-slot="recommendation-filed"]')
        ?.textContent,
    ).toBe('BIL-42');
    expect(
      systemRow(el, 'G-2').querySelector('[data-slot="recommendation-outcome"]')
        ?.textContent,
    ).toBe('Start requested');
  });

  it('shows a plain filing as its key alone, and a failed item as Failed with its note', () => {
    const el = systemCard(vi.fn<OnAction>(), {
      outcomes: {
        'G-1': { status: 'applied', note: 'filed BIL-41', backup: null },
        'G-2': {
          status: 'failed',
          note: 'the project folder is gone',
          backup: null,
        },
      },
    });

    expect(
      systemRow(el, 'G-1').querySelector('[data-slot="recommendation-filed"]')
        ?.textContent,
    ).toBe('BIL-41');
    expect(
      systemRow(el, 'G-1').querySelector(
        '[data-slot="recommendation-outcome"]',
      ),
    ).toBeNull();
    expect(systemRow(el, 'G-2').textContent).toContain('Failed');
    expect(systemRow(el, 'G-2').textContent).toContain(
      'the project folder is gone',
    );
    expect(
      systemRow(el, 'G-2').querySelector('[data-slot="recommendation-filed"]'),
    ).toBeNull();
  });

});

describe('systemOutcomeOf', () => {
  it.each([
    ['filed BIL-41', { key: 'BIL-41', state: 'filed', reason: null }],
    [
      'filed to start BIL-42',
      { key: 'BIL-42', state: 'start requested', reason: null },
    ],
    ['started BIL-43', { key: 'BIL-43', state: 'started', reason: null }],
    [
      'filed 3f6b1c2e-9d4a-4b7e-8f1a-2c5d6e7f8a9b',
      {
        key: '3f6b1c2e-9d4a-4b7e-8f1a-2c5d6e7f8a9b',
        state: 'filed',
        reason: null,
      },
    ],
  ])('reads applied %s as its filing', (note, expected) => {
    expect(systemOutcomeOf({ status: 'applied', note })).toEqual(expected);
  });

  it('reads a failed start as the card it filed, with the reason', () => {
    expect(
      systemOutcomeOf({
        status: 'failed',
        note: 'could not start QB-3: the project folder is gone',
      }),
    ).toEqual({
      key: 'QB-3',
      state: 'start failed',
      reason: 'the project folder is gone',
    });
  });

  it.each([
    ['applied', 'filed'],
    ['applied', 'filed bil-41'],
    ['applied', 'failed: no folder'],
    ['applied', 'started '],
    ['applied', null],
    ['applied', 'could not start QB-3: gone'],
    ['failed', 'the project folder is gone'],
    ['failed', 'filed QB-3'],
    ['failed', 'could not start qb-3: gone'],
    ['skipped', 'filed QB-3'],
  ] as const)('reads %s %s as no filing', (status, note) => {
    expect(systemOutcomeOf({ status, note })).toBeNull();
  });
});

describe('RecommendationsCard — a tool item', () => {
  const card = (items: typeof SYSTEM_ITEMS) =>
    render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={items}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );

  it('shows the verdict, and the frozen figures with their date under Data, leaving out what was not measured', () => {
    const el = card([SYSTEM_TOOL_ITEM]);

    expect(
      el.querySelector('[data-slot="recommendation-verdict"]')?.textContent,
    ).toBe('Improve');
    expect(
      el.querySelector('[data-slot="recommendation-tool-data"]'),
    ).toBeNull();

    click(button(el, 'Data'));

    const data =
      el.querySelector('[data-slot="recommendation-tool-data"]')?.textContent ??
      '';
    expect(data).toContain('memory_read · Geniro tool');
    expect(data).toContain('412 (38 by sub-agents)');
    expect(data).toContain('Refused47');
    expect(data).toContain('Offered in sessions1,290');
    expect(data).toContain('From the counters as of');
    expect(data).not.toContain('Avg result size');
  });
});

describe('RecommendationsCard: instruction findings', () => {
  const row = (el: HTMLElement, id: string): HTMLElement =>
    el.querySelector<HTMLElement>(
      `[data-slot="recommendation-row"][data-id="${id}"]`,
    )!;
  const tick = (el: HTMLElement, id: string): HTMLButtonElement =>
    row(el, id).querySelector<HTMLButtonElement>('button[aria-pressed]')!;
  const sizeOfRow = (el: HTMLElement, id: string): string[] =>
    [
      ...row(el, id).querySelectorAll(
        ':scope > div > [data-slot="recommendation-size"]',
      ),
    ].map((line) => line.textContent ?? '');
  const radio = (el: HTMLElement, option: string): HTMLInputElement =>
    el.querySelector<HTMLInputElement>(
      `[data-slot="recommendation-option"][data-option="${option}"] input`,
    )!;
  const openAll = { isOpen: () => true, toggle: () => undefined };
  const card = (
    over: Partial<React.ComponentProps<typeof RecommendationsCard>> = {},
  ): React.JSX.Element => (
    <RecommendationsCard
      look={LOOK}
      summary={null}
      timing={null}
      team
      items={INSTRUCTION_ITEMS}
      applied={null}
      outcomes={{}}
      onApply={vi.fn()}
      {...over}
    />
  );

  it.each([
    ['duplicate', 'Duplicate'],
    ['verbose', 'Wordy'],
    ['stale', 'Outdated'],
    ['contradiction', 'Contradiction'],
    ['audience', 'Wrong audience'],
    ['language', 'Not in English'],
  ] as const)('tags a %s finding "%s"', (finding, label) => {
    const el = render(card({ items: [{ ...DUPLICATE_ITEM, finding }] }));

    expect(
      row(el, 'W-10').querySelector('[data-slot="recommendation-finding"]')
        ?.textContent,
    ).toBe(label);
  });

  it('shows what an item does to the team text, with a plus sign when it grows', () => {
    const el = render(
      card({
        items: [
          DUPLICATE_ITEM,
          {
            ...DUPLICATE_ITEM,
            id: 'W-20',
            textChange: {
              team: {
                before: { chars: 100, approxTokens: 25 },
                after: { chars: 101, approxTokens: 25 },
              },
              members: [],
            },
          },
        ],
      }),
    );

    expect(sizeOfRow(el, 'W-10')).toEqual([
      '−1,240 characters · about −310 tokens',
    ]);
    expect(sizeOfRow(el, 'W-20')).toEqual(['+1 character · about ±0 tokens']);
  });

  it('shows a contradiction with both wordings and its options in the open, and no tick before a pick', () => {
    const el = render(card());
    const item = row(el, 'W-11');

    expect(item.textContent).toContain('The user merges every pull request.');
    expect(item.textContent).toContain(
      'Merge the pull request once it passes.',
    );
    expect(item.textContent).toContain('Only the user merges');
    expect(item.textContent).toContain(
      'Passing pull requests land without you.',
    );
    expect(sizeOfRow(el, 'W-11')).toEqual([]);
    expect(tick(el, 'W-11').disabled).toBe(true);
    expect(tick(el, 'W-11').title).toBe('Pick an option first');
    expect(tick(el, 'W-11').getAttribute('aria-label')).toContain(
      'pick an option first',
    );
    expect(button(el, APPLY).disabled).toBe(true);
  });

  it('ticks a contradiction on a pick, keeps the pick when unticked, and applies exactly the picked option', () => {
    const onApply = vi.fn();
    const el = render(card({ onApply }));

    act(() => radio(el, 'b').click());

    expect(tick(el, 'W-11').getAttribute('aria-pressed')).toBe('true');
    expect(sizeOfRow(el, 'W-11')).toEqual(['−35 characters · about −9 tokens']);

    act(() => tick(el, 'W-11').click());
    expect(tick(el, 'W-11').getAttribute('aria-pressed')).toBe('false');
    expect(radio(el, 'b').checked).toBe(true);
    expect(tick(el, 'W-11').disabled).toBe(false);

    act(() => tick(el, 'W-11').click());
    act(() => tick(el, 'W-10').click());
    click(button(el, APPLY));

    expect(onApply).toHaveBeenCalledWith(['W-11', 'W-10'], { 'W-11': 'b' });
  });

  it('sends no choice for a contradiction that was picked and then unticked', () => {
    const onApply = vi.fn();
    const el = render(card({ onApply }));

    act(() => radio(el, 'a').click());
    act(() => tick(el, 'W-11').click());
    act(() => tick(el, 'W-10').click());
    click(button(el, APPLY));

    expect(onApply).toHaveBeenCalledWith(['W-10'], {});
  });

  describe('the combined figure', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const figure = (chars: number): Awaited<ReturnType<MeasureTextChange>> => ({
      textChange: {
        team: {
          before: { chars: 12_300, approxTokens: 3075 },
          after: { chars, approxTokens: Math.round(chars / 4) },
        },
        members: [],
      },
      unavailable: null,
    });
    const section = (el: HTMLElement): HTMLElement | null =>
      el.querySelector('[data-slot="recommendations-text-change"]');
    const wait = async (ms = 200): Promise<void> => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };

    it('measures the ticked items and their picks together, only while something ticked changes text', async () => {
      vi.useFakeTimers();
      const measure = vi
        .fn<MeasureTextChange>()
        .mockResolvedValue(figure(11_000));
      const el = render(
        card({ measure, items: [...INSTRUCTION_ITEMS, ...ITEMS] }),
      );

      act(() => tick(el, 'W-1').click());
      await wait();
      expect(section(el)).toBeNull();
      expect(measure).not.toHaveBeenCalled();

      act(() => radio(el, 'a').click());
      await wait();

      expect(measure).toHaveBeenLastCalledWith(['W-1', 'W-11'], {
        'W-11': 'a',
      });
      expect(section(el)!.textContent).toContain('with the 2 selected');
      expect(section(el)!.textContent).toContain('12,300 → 11,000 characters');
    });

    it('shows the figure of the newest ticks when an older answer lands after the newer', async () => {
      vi.useFakeTimers();
      const answers: ((value: ReturnType<typeof figure>) => void)[] = [];
      const measure = vi.fn<MeasureTextChange>(
        () =>
          new Promise((resolve) => {
            answers.push(resolve);
          }),
      );
      const el = render(card({ measure }));

      act(() => tick(el, 'W-10').click());
      await wait();
      act(() => tick(el, 'W-12').click());
      await wait();
      expect(answers).toHaveLength(2);

      await act(async () => answers[1]!(figure(11_111)));
      expect(section(el)!.textContent).toContain('→ 11,111');
      await act(async () => answers[0]!(figure(9_999)));

      expect(section(el)!.textContent).toContain('→ 11,111');
      expect(section(el)!.textContent).not.toContain('9,999');
      expect(section(el)!.getAttribute('data-state')).toBe('figure');
    });

    it('says why there is no figure, and still lets the items be applied', async () => {
      vi.useFakeTimers();
      const measure = vi.fn<MeasureTextChange>().mockResolvedValue({
        textChange: null,
        unavailable: 'the team is no longer in the library',
      });
      const onApply = vi.fn();
      const el = render(card({ measure, onApply }));

      act(() => tick(el, 'W-10').click());
      await wait();

      expect(section(el)!.textContent).toContain(
        'No figure: the team is no longer in the library.',
      );
      expect(button(el, APPLY).disabled).toBe(false);
      click(button(el, APPLY));
      expect(onApply).toHaveBeenCalledWith(['W-10'], {});
    });
  });
});
