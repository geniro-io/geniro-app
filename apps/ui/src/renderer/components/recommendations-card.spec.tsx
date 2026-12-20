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
  it('puts Keep as report and Apply in the card footer, which docked above the composer holds them at the dock’s foot', () => {
    const el = render(
      <CardLayoutProvider value="docked">
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={TIMING}
          team
          items={ITEMS}
          applied={null}
          outcomes={{}}
          onApply={vi.fn()}
          onKeep={vi.fn()}
        />
      </CardLayoutProvider>,
    );
    const bar = el.querySelector<HTMLElement>(
      '[data-slot="recommendations-footer"]',
    )!;
    expect(bar.dataset.layout).toBe('docked');
    expect(bar.className).toContain('sticky');
    expect(bar.contains(button(el, 'Keep as report'))).toBe(true);
    expect(bar.contains(button(el, APPLY))).toBe(true);
  });

  it('counts the selection on its Apply button, and applies only what was ticked', () => {
    const onApply = vi.fn();
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={onApply}
      />,
    );
    expect(footer(el)).toContain('Apply selected');
    expect(button(el, APPLY).disabled).toBe(true);

    click(button(el, 'W-1'));
    click(button(el, 'R-1'));

    expect(footer(el)).toContain('Apply 2 selected');
    expect(projection(el)).toContain('with the 2 selected');
    click(button(el, APPLY));
    expect(onApply).toHaveBeenCalledWith(['W-1', 'R-1'], {});
  });

  it('offers Keep as report beside Apply, which needs no selection', () => {
    const onKeep = vi.fn();
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
        onKeep={onKeep}
      />,
    );

    expect(button(el, APPLY).disabled).toBe(true);
    click(button(el, 'Keep as report'));
    expect(onKeep).toHaveBeenCalledOnce();
  });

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

    it('applies both sides, and names on each row, in its tooltip, what it moves with', () => {
      const onApply = vi.fn();
      const el = render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          team={false}
          items={MOVE}
          applied={null}
          outcomes={{}}
          onApply={onApply}
        />,
      );

      act(() => tick(el, 'K-1').click());
      click(button(el, APPLY));

      expect(onApply).toHaveBeenCalledWith(['K-1', 'P-1'], {});
      expect(button(el, 'K-1').title).toContain('moves with P-1');
      expect(button(el, 'P-1').title).toContain('moves with K-1');
    });

    it('draws the knowledge group, naming the document where the location would stand', () => {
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
          folds={{ isOpen: () => true, toggle: () => undefined }}
        />,
      );

      expect(el.textContent).toContain('Knowledge');
      expect(el.textContent).toContain('project:p1 · Release checklist');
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

  it('says nothing was found worth changing when there is nothing to recommend', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team
        items={[]}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );
    expect(el.textContent).toContain(
      'No recommendations — nothing was found worth changing.',
    );
    expect(el.querySelector('[data-slot="recommendations-footer"]')).toBeNull();
  });

  it('draws no Team group for a plain chat, and the user-instruction items in their own', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={[
          recommendation('U-1'),
          recommendation('R-1'),
          recommendation('W-9'),
        ]}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );
    const headings = [...el.querySelectorAll('h4')].map((h) => h.textContent);
    expect(headings).toEqual(['Repository', 'Your agent instructions']);
    expect(el.querySelector('[data-id="W-9"]')).toBeNull();
    expect(
      el.querySelector('section:last-of-type [data-id="U-1"]'),
    ).not.toBeNull();
  });

  it('draws memory items in a Memory group of their own, after the others', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={[
          recommendation('M-1'),
          recommendation('R-1'),
          recommendation('U-1'),
        ]}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );

    const headings = [...el.querySelectorAll('h4')].map((h) => h.textContent);
    expect(headings).toEqual([
      'Repository',
      'Your agent instructions',
      'Memory',
    ]);
    expect(
      el.querySelector('section:last-of-type [data-id="M-1"]'),
    ).not.toBeNull();
  });

  it.each([
    ['a chat card', false],
    ['a team card', true],
  ])(
    'draws project items in a Project instructions group, after memory, on %s',
    (_name, team) => {
      const el = render(
        <RecommendationsCard
          look={LOOK}
          summary={null}
          timing={null}
          team={team}
          items={[
            recommendation('P-1'),
            recommendation('M-1'),
            recommendation('R-1'),
          ]}
          applied={null}
          outcomes={{}}
          onApply={vi.fn()}
        />,
      );

      const headings = [...el.querySelectorAll('h4')].map((h) => h.textContent);
      expect(headings).toEqual([
        'Repository',
        'Memory',
        'Project instructions',
      ]);
      expect(
        el.querySelector('section:last-of-type [data-id="P-1"]'),
      ).not.toBeNull();
    },
  );

  it('draws overlay items in a Project overlay group, after the project instructions', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team
        items={[
          recommendation('O-1', {
            target: 'overlay',
            kind: 'member',
            location: 'p-billing',
          }),
          recommendation('P-1'),
          recommendation('W-1'),
        ]}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );

    const headings = [...el.querySelectorAll('h4')].map((h) => h.textContent);
    expect(headings).toEqual([
      'Team instructions',
      'Project instructions',
      'Project overlay',
    ]);
    expect(
      el.querySelector('section:last-of-type [data-id="O-1"]'),
    ).not.toBeNull();
  });

  it('tags each row with its territory, and says what the territory means', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={[
          recommendation('R-1', { territory: 'process' }),
          recommendation('R-2', { territory: 'domain' }),
        ]}
        applied={null}
        outcomes={{}}
      />,
    );
    const facts = (id: string): string[] => button(el, id).title.split(' · ');

    expect(facts('R-1')[0]).toMatch(/^process: How the agents work/);
    expect(facts('R-2')[0]).toMatch(
      /^domain: What the work itself needs to know/,
    );
  });

  it('closes the estimate once, whether or not the agent ended it with a period', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team={false}
        items={[
          recommendation('R-1', { basis: 'one turn saved.', riskNote: 'x' }),
          recommendation('R-2', { basis: 'one call saved', riskNote: 'y' }),
          recommendation('R-3', {
            basis: 'a whole pass saved! ',
            riskNote: 'z',
          }),
        ]}
        applied={null}
        outcomes={{}}
      />,
    );
    for (const why of [...el.querySelectorAll('button')].filter(
      (b) => b.textContent === 'Why',
    )) {
      click(why);
    }

    expect(el.textContent).toContain('Estimate: one turn saved. If wrong: x');
    expect(el.textContent).toContain('Estimate: one call saved. If wrong: y');
    expect(el.textContent).toContain(
      'Estimate: a whole pass saved! If wrong: z',
    );
  });

  it('names the run a quote is from when the analysis read several', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team
        items={[
          recommendation('W-1', {
            evidence: [
              {
                runId: '0f3c9a2e-1111-2222-3333-444455556666',
                seq: 12,
                ts: null,
                nodeId: 'reviewer',
                quote: 'again',
              },
              { seq: 4, ts: null, nodeId: null, quote: 'newest' },
            ],
          }),
        ]}
        applied={null}
        outcomes={{}}
      />,
    );
    click(button(el, 'Why'));

    expect(el.textContent).toContain('run 0f3c9a2e · seq 12 · reviewer');
    expect(el.textContent).toContain('seq 4newest');
  });

  it('names the critical path sinks in text beside the bar', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );
    const bar = el.querySelector('[role="img"]')!;
    expect(bar.getAttribute('aria-label')).toContain('reviewer 1h 10m');
    expect(el.textContent).toContain('Critical path');
  });

  it("projects the runs' time and cost with what is ticked, and with every item while nothing is", () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );

    expect(projection(el)).toContain('with all 4');
    expect(projectionRows(el)).toEqual([
      expect.stringContaining('42m→2m'),
      expect.stringContaining('$3.10→$1.85'),
    ]);

    click(button(el, 'W-1'));
    click(button(el, 'R-1'));

    expect(projection(el)).toContain('with the 2 selected');
    expect(projectionRows(el)).toEqual([
      expect.stringContaining('42m→12m−30m · −71%'),
      expect.stringContaining('$3.10→$2.70−$0.40 · −13%'),
    ]);
  });

  it('shows a change that adds time or money as a rise, never as a saving', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        team
        items={[
          recommendation('W-1', {
            minutesSaved: -4,
            costSavedUsd: -0.5,
            outcome: 'A QA pass catches the failures before review',
          }),
        ]}
        applied={null}
        outcomes={{}}
      />,
    );
    const row = el.querySelector('[data-id="W-1"]')!;

    const facts = row.querySelector('button')?.title ?? '';
    expect(facts.split(' · ')).toContain('+4m/run');
    expect(facts.split(' · ')).toContain('+$0.50/run');
    expect(facts.split(' · ')).toContain(
      'A QA pass catches the failures before review',
    );
    expect(projectionRows(el)).toEqual([
      expect.stringContaining('42m→46m+4m · +10%'),
      expect.stringContaining('$3.10→$3.60+$0.50 · +16%'),
    ]);
  });

  it("draws the runs' measured figures: a scorecard, each agent's share of the working time, and models, runs and calls in folds", () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );
    const tiles = [...el.querySelectorAll('[data-slot="analysis-tile"]')].map(
      (tile) => tile.textContent,
    );
    const agents = [...el.querySelectorAll('[data-slot="analysis-agent"]')];

    expect(el.textContent).toContain('Team analysis · 8 runs');
    expect(tiles).toEqual([
      expect.stringContaining('Time per run42maverage of 8 runs'),
      expect.stringContaining('Cost per run$3.10$24.80 in all'),
      expect.stringContaining('Failed turns7of 196 turns'),
      expect.stringContaining('Waiting on you6m'),
    ]);
    expect(agents.map((agent) => agent.getAttribute('data-node'))).toEqual([
      'reviewer',
      'builder',
      'qa',
      'lead',
    ]);
    expect(agents[0]!.textContent).toContain('opus34m/run53%$1.80/run');
    expect(agents[3]!.textContent).toContain('29m blocked on callees');
    expect(el.querySelector('[data-slot="analysis-models"]')).toBeNull();

    click(button(el, 'Models'));
    click(button(el, 'Runs'));
    click(button(el, 'Calls between agents'));

    expect(
      el.querySelector('[data-slot="analysis-models"]')?.textContent,
    ).toContain('gpt-5.5-codex');
    expect(el.querySelectorAll('[data-slot="analysis-runs"] li')).toHaveLength(
      8,
    );
    expect(
      el.querySelector('[data-slot="analysis-calls"]')?.textContent,
    ).toContain('lead → reviewer');
    expect(
      [...el.querySelectorAll('[data-slot="analysis-call-worked"]')].map(
        (cell) => cell.textContent,
      ),
    ).toEqual(['3h 10m', '2h 30m', '—']);
    expect(el.textContent).toContain('Calls between agents · 3');
  });

  it("draws each team version's pull requests after done in a fold, a version none was measured for as not measured", () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );
    expect(el.querySelector('[data-slot="analysis-pull-requests"]')).toBeNull();
    expect(el.textContent).toContain('Pull requests after done · 3 versions');

    click(button(el, 'Pull requests after done'));

    expect(
      [
        ...el.querySelectorAll('[data-slot="analysis-pull-requests"] tbody tr'),
      ].map((row) =>
        [...row.querySelectorAll('td')].map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['v5', '5/6', '2.4', '0.8', '3.2', '1.2'],
      ['v4', '3/3', '4.0', '1.3', '4.7', '2.0'],
      ['—', '0/2', 'not measured'],
    ]);
  });

  it('draws no pull-request figures for a card that names no versions', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={{ ...TEAM_STATS, pullRequestsAfterDone: [] }}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(el.textContent).not.toContain('Pull requests after done');
    expect(el.querySelector('[data-slot="analysis-pull-requests"]')).toBeNull();
  });

  it('explains each hotspot with the figures of the agent it names, and ticks its fix from there', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        hotspots={HOTSPOTS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );
    const hotspots = [...el.querySelectorAll('[data-slot="analysis-hotspot"]')];
    const fix = hotspots[1]!.querySelector<HTMLButtonElement>(
      '[data-slot="analysis-hotspot-fix"]',
    )!;

    expect(hotspots).toHaveLength(2);
    expect(
      hotspots[0]!.querySelector('[data-slot="analysis-hotspot-figures"]')
        ?.textContent,
    ).toBe('reviewer34m/run53% of the agents’ time$1.80/run3 failed turns');
    expect(hotspots[0]!.textContent).toContain('The lead waits for reviewer-a');
    expect(fix.textContent).toBe('W-2');

    click(fix);

    expect(fix.getAttribute('aria-pressed')).toBe('true');
    expect(
      el
        .querySelector('[data-id="W-2"] button[aria-pressed]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(footer(el)).toContain('Apply 1 selected');
  });

  it("projects a plain chat's wall time from its timing, and a saving with no measured cost as a bare change", () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team={false}
        items={[recommendation('R-1', { costSavedUsd: 0.3 })]}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(projectionRows(el)).toEqual([
      expect.stringContaining('3h 0m→2h 52m'),
    ]);
    expect(projection(el)).toContain('−$0.30 per thread');
  });

  it('projects only what was applied, leaving out what failed or was skipped', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        team
        items={ITEMS}
        applied={['W-1', 'R-1', 'U-1']}
        outcomes={{
          'W-1': { status: 'applied', note: null, backup: null },
          'R-1': { status: 'failed', note: 'file moved', backup: null },
        }}
      />,
    );

    expect(projection(el)).toContain('with the 2 applied');
    expect(projectionRows(el)).toEqual([
      expect.stringContaining('42m→16m'),
      expect.stringContaining('$3.10→$2.70'),
    ]);
  });

  it('says when the calls fold lists only the longest edges', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={{ ...TEAM_STATS, callEdges: 12 }}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(el.textContent).toContain('Calls between agents · longest 3 of 12');
  });

  it('never says nothing is worth changing beside the hotspots it shows', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        hotspots={[{ ...HOTSPOTS[0]!, items: [] }]}
        team
        items={[]}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(el.textContent).toContain('No recommendations on this card.');
    expect(el.textContent).not.toContain('nothing was found worth changing');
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

  it('draws no members section for a card that assessed none', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={TIMING}
        team={false}
        items={ITEMS.filter((item) => item.target !== 'team')}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(el.querySelector('[data-slot="analysis-members"]')).toBeNull();
  });

  it('draws the runs the figures read against every run the team has, and the per-run figures over all of them', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={SAMPLED_TEAM_STATS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(populationLine(el)).toBe(
      'Read 8 of 216 runs. Over all 216: $4.60 per run · 58m worked · 27 turns',
    );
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

  it('draws no not-read note for a card whose runs were all folded', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={SAMPLED_TEAM_STATS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(el.querySelector('[data-slot="analysis-not-folded"]')).toBeNull();
  });

  it('draws no population line for a card whose figures carry none', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={TEAM_STATS}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(el.querySelector('[data-slot="analysis-population"]')).toBeNull();
    expect(el.querySelectorAll('[data-slot="analysis-tile"]')).toHaveLength(4);
  });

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

  it('leaves the projection to the runs it measured when the population is no larger', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        teamStats={{
          ...TEAM_STATS,
          population: { ...TEAM_POPULATION, runs: 8 },
        }}
        team
        items={ITEMS}
        applied={null}
        outcomes={{}}
      />,
    );

    expect(projection(el)).not.toContain('Measured over');
  });

  it('draws an external item under Other repositories, last, and ticks and applies it like any other', () => {
    const onApply = vi.fn();
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team
        items={[...ITEMS, EXTERNAL_ITEM]}
        applied={null}
        outcomes={{}}
        onApply={onApply}
      />,
    );
    const headings = [...el.querySelectorAll('h4')].map((h) => h.textContent);
    const row = el.querySelector<HTMLElement>(
      '[data-slot="recommendation-row"][data-id="X-1"]',
    )!;

    expect(headings).toEqual([
      'Team instructions',
      'Repository',
      'Your agent instructions',
      'Other repositories',
    ]);
    click(
      [...row.querySelectorAll('button')].find(
        (b) => b.textContent === 'Change',
      )!,
    );
    expect(row.textContent).toContain('/Users/dev/Projects/billing-service');

    click(button(el, 'X-1'));
    expect(footer(el)).toContain('Apply 1 selected');
    click(button(el, APPLY));
    expect(onApply).toHaveBeenCalledWith(['X-1'], {});
  });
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
  it('draws the split button in place of Apply', () => {
    const el = systemCard(vi.fn<OnAction>());

    expect(el.querySelector('[data-slot="split-button"]')).not.toBeNull();
    expect(el.textContent).not.toMatch(/Apply( \d+)? selected/);
    expect(splitMain(el).textContent).toBe('Create cards');
  });

  it('spins on the split button, keeping its label, while its action is being sent', () => {
    const props = {
      look: LOOK,
      summary: null,
      timing: null,
      team: false,
      items: SYSTEM_ITEMS,
      applied: null,
      outcomes: {},
      actions: { projects: PROJECTS, onAction: vi.fn<OnAction>() },
    };
    const el = render(<RecommendationsCard {...props} />);
    click(button(el, 'G-1'));

    act(() => {
      root!.render(<RecommendationsCard {...props} sending />);
    });

    expect(isBusyButton(splitMain(el))).toBe(true);
    expect(splitMain(el).textContent).toBe('Create cards');
    expect((splitMenu(el) as HTMLButtonElement).disabled).toBe(true);
  });

  it('needs a picked item to create cards, then opens the dialog with no project chosen', () => {
    const el = systemCard(vi.fn<OnAction>());

    expect(splitMain(el).disabled).toBe(true);
    click(button(el, 'G-1'));
    expect(splitMain(el).disabled).toBe(false);
    click(splitMain(el));

    const dialog = dialogOf(el);
    expect(dialog?.textContent).toContain('Create cards in which project?');
    expect(dialog?.textContent).toContain('Choose a project');
    expect(button(dialog!, 'Create cards').disabled).toBe(true);
  });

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

  it('implements right away through its own dialog', () => {
    const onAction = vi.fn<OnAction>();
    const el = systemCard(onAction);

    click(button(el, 'G-2'));
    click(splitMenu(el));
    click(menuOption('Implement right away'));
    expect(splitMain(el).textContent).toBe('Implement right away');
    click(splitMain(el));
    expect(dialogOf(el)?.textContent).toContain(
      'Implement right away in which project?',
    );
    click(dialogOf(el)!.querySelector<HTMLElement>('[data-menu-trigger]')!);
    click(menuOption('Billing'));
    click(button(dialogOf(el)!, 'Implement right away'));

    expect(onAction).toHaveBeenCalledWith('implement', ['G-2'], 'p1');
  });

  it('keeps the picks as a report at once, with no dialog and no project', () => {
    const onAction = vi.fn<OnAction>();
    const el = systemCard(onAction);

    click(splitMenu(el));
    click(menuOption('Keep as report'));
    expect(splitMain(el).textContent).toBe('Keep as report');
    expect(splitMain(el).disabled).toBe(false);
    click(splitMain(el));

    expect(onAction).toHaveBeenCalledWith('report', [], null);
    expect(dialogOf(el)).toBeNull();
  });

  it('draws the Geniro group first', () => {
    const el = systemCard(vi.fn<OnAction>(), {
      items: [EXTERNAL_ITEM, ...SYSTEM_ITEMS],
    });

    const headings = [...el.querySelectorAll('h4')].map((h) => h.textContent);
    expect(headings).toEqual([
      'Geniro — code and system instructions',
      'Other repositories',
    ]);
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

  it('shows the key of a card whose start failed beside Failed, with the reason', () => {
    const el = systemCard(vi.fn<OnAction>(), {
      outcomes: {
        'G-1': {
          status: 'failed',
          note: 'could not start QB-3: the project folder is gone',
          backup: null,
        },
        'G-2': { status: 'applied', note: 'started QB-2', backup: null },
      },
    });

    expect(
      systemRow(el, 'G-1').querySelector('[data-slot="recommendation-filed"]')
        ?.textContent,
    ).toBe('QB-3');
    expect(
      systemRow(el, 'G-1').querySelector('[data-slot="recommendation-outcome"]')
        ?.textContent,
    ).toBe('Failed');
    expect(systemRow(el, 'G-1').textContent).toContain(
      'Could not start: the project folder is gone',
    );
    expect(
      systemRow(el, 'G-2').querySelector('[data-slot="recommendation-filed"]')
        ?.textContent,
    ).toBe('QB-2');
    expect(
      systemRow(el, 'G-2').querySelector('[data-slot="recommendation-outcome"]')
        ?.textContent,
    ).toBe('Started');
  });

  it('names the flags an item answers in its Why detail', () => {
    const el = systemCard(vi.fn<OnAction>());

    const why = [...systemRow(el, 'G-2').querySelectorAll('button')].find(
      (b) => b.textContent === 'Why',
    )!;
    click(why);

    expect(systemRow(el, 'G-2').textContent).toContain(
      'Answers flags F-4d5e6f, F-7a8b9c',
    );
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

  it('shows neither a verdict nor Data on an item about no tool', () => {
    const el = card(SYSTEM_ITEMS);

    expect(el.querySelector('[data-slot="recommendation-verdict"]')).toBeNull();
    expect(
      [...el.querySelectorAll('button')].some((b) => b.textContent === 'Data'),
    ).toBe(false);
  });
});

describe('RecommendationsCard in a plain thread', () => {
  it('heads its card Analysis of this thread, with the count of its recommendations', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={[recommendation('R-1'), recommendation('R-2')]}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );
    expect(
      el.querySelector('[data-slot="recommendations-card"]')?.textContent,
    ).toContain('Analysis of this thread2 recommendations');
  });

  it('offers one Apply in its footer, with no Select all or Clear', () => {
    const el = render(
      <RecommendationsCard
        look={LOOK}
        summary={null}
        timing={null}
        team={false}
        items={[recommendation('R-1')]}
        applied={null}
        outcomes={{}}
        onApply={vi.fn()}
      />,
    );
    const labels = [
      ...el.querySelectorAll('[data-slot="recommendations-footer"] button'),
    ].map((button) => button.textContent);
    expect(labels).toEqual(['Apply selected']);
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

  it('says why from the team text alone, with no empty evidence and no claimed saving', () => {
    const el = render(card({ folds: openAll }));
    const why = row(el, 'W-10');

    expect(why.textContent).toContain('Where it says so');
    expect(why.textContent).toContain('Shared block «settings»');
    expect(why.textContent).toContain('builder · instructions');
    expect(
      [...why.querySelectorAll('blockquote')].map((q) => q.textContent),
    ).toEqual([
      'Never push to main; open a draft pull request.',
      'Do not push to main. Open a draft pull request.',
    ]);
    expect(why.textContent).toContain(
      'Seen in the team’s text; no run shows it cost time or money. If wrong:',
    );
    expect(why.textContent).not.toContain('Estimate:');
    expect(why.textContent).not.toContain('seq ');
  });

  it('keeps the estimate on an item a run shows the cost of', () => {
    const el = render(card({ items: [ITEMS[0]!], folds: openAll }));

    expect(row(el, 'W-1').textContent).toContain('Estimate:');
    expect(row(el, 'W-1').textContent).not.toContain('Where it says so');
  });

  it('draws each change as old and new text under its place, with the size by role', () => {
    const el = render(card({ items: [DUPLICATE_ITEM], folds: openAll }));
    const change = row(el, 'W-10').querySelector(
      '[data-slot="recommendation-text-edit"]',
    )!;

    expect(change.firstElementChild?.textContent).toBe(
      'builder · instructions',
    );
    expect(change.querySelector('[data-slot="diff"]')?.textContent).toContain(
      '-Do not push to main. Open a draft pull request.',
    );
    expect(
      row(el, 'W-10').querySelector('[data-slot="recommendation-role-sizes"]')
        ?.textContent,
    ).toContain('builder5,200 → 3,960about −310');
    expect(row(el, 'W-10').querySelector('pre')).toBeNull();
  });

  it('keeps the prose change of an item that carries no edits', () => {
    const el = render(card({ items: [ITEMS[0]!], folds: openAll }));

    expect(row(el, 'W-1').querySelector('pre')?.textContent).toBe(
      ITEMS[0]!.change,
    );
    expect(
      row(el, 'W-1').querySelector('[data-slot="recommendation-text-edit"]'),
    ).toBeNull();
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

  it('does not tick an unpicked contradiction from Fixed by or Select all', () => {
    const onAction = vi.fn();
    const el = render(
      card({
        onApply: undefined,
        actions: { projects: [{ id: 'p', name: 'P' } as ProjectRef], onAction },
        hotspots: [{ ...HOTSPOTS[0]!, items: ['W-11'] }],
      }),
    );
    const fix = el.querySelector<HTMLButtonElement>(
      '[data-slot="analysis-hotspot-fix"]',
    )!;

    expect(fix.disabled).toBe(true);
    expect(fix.title).toBe('Pick an option first');

    click(button(el, 'Select all'));

    expect(tick(el, 'W-11').getAttribute('aria-pressed')).toBe('false');
    expect(tick(el, 'W-10').getAttribute('aria-pressed')).toBe('true');
    expect(footer(el)).toContain('2 of 3 selected');
  });

  it('does not tick the document a move pairs with an unpicked contradiction', () => {
    const el = render(
      card({
        items: [
          CONTRADICTION_ITEM,
          {
            ...ITEMS[0]!,
            id: 'K-1',
            target: 'knowledge',
            movesWith: 'W-11',
          },
        ],
      }),
    );

    expect(tick(el, 'K-1').disabled).toBe(true);

    act(() => radio(el, 'a').click());

    expect(tick(el, 'K-1').getAttribute('aria-pressed')).toBe('true');
    expect(tick(el, 'W-11').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the picked option marked and locked once applied', () => {
    const el = render(
      card({
        applied: ['W-11'],
        appliedChoices: { 'W-11': 'b' },
      }),
    );

    expect([radio(el, 'a').checked, radio(el, 'b').checked]).toEqual([
      false,
      true,
    ]);
    expect([radio(el, 'a').disabled, radio(el, 'b').disabled]).toEqual([
      true,
      true,
    ]);
  });

  it('draws the review of the team text with its scope, also with nothing found', () => {
    const el = render(
      card({ items: [], instructionReview: INSTRUCTION_REVIEW }),
    );
    const review = el.querySelector(
      '[data-slot="analysis-instruction-review"]',
    )!;

    expect(review.textContent).toContain('The team’s instructions');
    expect(review.textContent).toContain(INSTRUCTION_REVIEW.checked);
    expect(review.textContent).toContain(
      '24 fields · 12,300 characters · 3 members',
    );
    expect(el.textContent).toContain('No recommendations');
  });

  it('draws no review section on an older card', () => {
    const el = render(card());

    expect(
      el.querySelector('[data-slot="analysis-instruction-review"]'),
    ).toBeNull();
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

    it('is not drawn once applied, nor without a way to measure', () => {
      const applied = render(card({ measure: vi.fn(), applied: ['W-10'] }));
      expect(section(applied)).toBeNull();
    });

    it('projects no time or cost on a card whose items all rest on the text', () => {
      expect(projection(render(card()))).toBe('');
    });

    it('says beside the button that the Apply failed, where a scrolled card still shows it', () => {
      const el = render(card({ error: 'Could not reach the daemon' }));

      expect(footer(el)).toContain('Could not reach the daemon');
      expect(el.querySelectorAll('[role="alert"]')).toHaveLength(1);
    });

    it('colours no bar while the ticked items claim no change', () => {
      const el = render(
        card({ timing: TIMING, items: [...INSTRUCTION_ITEMS, ...ITEMS] }),
      );

      act(() => tick(el, 'W-10').click());

      expect(projectionRows(el)[0]).not.toMatch(/[−+]\d/);
      expect(
        el.querySelector(
          '[data-slot="analysis-projection"] .bg-destructive, [data-slot="analysis-projection"] .bg-success',
        ),
      ).toBeNull();
    });

    it('projects them once some item claims them', () => {
      const el = render(card({ items: [...INSTRUCTION_ITEMS, ...ITEMS] }));

      expect(projection(el)).toContain('Projected per run');
    });

    it('draws no section with no way to measure', () => {
      const el = render(card());

      act(() => tick(el, 'W-10').click());

      expect(section(el)).toBeNull();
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

    it('keeps the last figure dimmed while it measures again', async () => {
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
      await act(async () => answers[0]!(figure(11_060)));
      act(() => tick(el, 'W-12').click());

      expect(section(el)!.getAttribute('data-state')).toBe('measuring');
      expect(section(el)!.getAttribute('aria-busy')).toBe('true');
      expect(section(el)!.textContent).toContain('→ 11,060');
      expect(section(el)!.querySelector('.opacity-50')).not.toBeNull();
    });

    it('says it could not measure, and measures again on Try again', async () => {
      vi.useFakeTimers();
      const measure = vi
        .fn<MeasureTextChange>()
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValue(figure(11_060));
      const el = render(card({ measure }));

      act(() => tick(el, 'W-10').click());
      await wait();
      expect(section(el)!.textContent).toContain(
        'Could not measure the change.',
      );

      act(() => button(el, 'Try again').click());
      await wait();

      expect(section(el)!.textContent).toContain('→ 11,060');
      expect(measure).toHaveBeenCalledTimes(2);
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
