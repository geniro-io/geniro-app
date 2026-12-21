// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import {
  mountIntoDocument,
  mountRoots,
} from '../__tests__/mount-into-document';
import { AgentIdentityContext } from '../agent-identity';
import type * as buttonModule from '../components/ui/button';
import { PHONE_TOUCH_REACH_TIGHT_CLASS } from '../components/ui/touch-reach';
import type * as remoteRemoteSessionModule from '../remote/remote-session';
import { CHAT_AGENT_KEY } from './agent-activity';
import { agentStanding } from './agent-standing';
import { ChatHeader } from './chat-header';
import { systemChatActions } from './system-chat-actions';

const remote = vi.hoisted(() => ({ value: false }));
const buttonRenders = vi.hoisted(() => ({ count: 0 }));

vi.mock('../components/ui/button', async (importOriginal) => {
  const actual = await importOriginal<typeof buttonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      buttonRenders.count += 1;
      return actual.Button(props);
    },
  };
});

vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteRemoteSessionModule>()),
  isRemoteRuntime: () => remote.value,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

afterEach(() => {
  remote.value = false;
  localStorage.clear();
});

const baseProps = {
  label: 'Review team',
  isTeam: true,
  status: 'running' as const,
  lastActivityAt: new Date(Date.now() - 60_000).toISOString(),
};

/**
 * The header's ONE figures readout — what the thread worked and what it spent.
 *
 * Read through the slot rather than off the whole header, which is what the
 * redesign made possible and what these assertions are worth more for: before,
 * every duration test matched `worked 10m 0s` anywhere in the row, so a figure
 * that had drifted into the wrong element still passed.
 */
function metrics(el: HTMLElement): string {
  return el.querySelector('[data-slot="thread-metrics"]')?.textContent ?? '';
}

/** The sentence behind that readout — the turn count lives there now. */
function metricsTitle(el: HTMLElement): string {
  return (
    el.querySelector('[data-slot="thread-metrics"]')?.getAttribute('title') ??
    ''
  );
}

describe('ChatHeader', () => {
  it('shows the sidebar identity — label + status — and hides the date while running', () => {
    const el = render(<ChatHeader {...baseProps} />);
    expect(el.querySelector('h2')?.textContent).toBe('Review team');
    expect(el.textContent).toContain('Working');
    expect(
      el.querySelector(
        '[data-slot="thread-status"] [data-slot="spinner"].spinner-frames',
      ),
    ).not.toBeNull();
    expect(el.querySelector('.animate-spin')).toBeNull();
    expect(el.textContent).not.toContain('1m');
    // The working directory moved to the composer's folder chip — the header
    // carries no cwd line anymore.
    expect(el.textContent).not.toContain('/proj');
  });

  it("names a system chat's kind and source and opens the source, and shows neither on any other chat", () => {
    const onOpen = vi.fn();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="Team builder"
        systemSource={{
          prefix: 'Team',
          label: 'Dev Team',
          action: 'Open the team',
          onOpen,
        }}
      />,
    );
    expect(
      el.querySelector('[data-slot="system-chat-kind"]')?.textContent,
    ).toBe('System · Team builder');
    const chip = el.querySelector<HTMLButtonElement>(
      '[data-slot="system-source-chip"]',
    );
    expect(chip?.getAttribute('aria-label')).toBe('Team: Dev Team');
    expect(chip?.textContent).toBe('Open the team');
    act(() => {
      chip!.click();
    });
    expect(onOpen).toHaveBeenCalledTimes(1);

    const plain = render(<ChatHeader {...baseProps} />);
    expect(plain.querySelector('[data-slot="system-source-chip"]')).toBeNull();
    expect(plain.querySelector('[data-slot="system-chat-kind"]')).toBeNull();
  });

  it("draws a system chat's worked time and spend in the same readout as any thread, between the source chip and the actions", () => {
    const on = {
      onNewAnalysis: vi.fn<() => void>(),
      onNewSystemAnalysis: vi.fn<() => void>(),
      onStartOver: vi.fn<() => void>(),
    };
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        systemKind="Team analysis"
        systemSource={{
          prefix: 'Team',
          label: 'Dev Team',
          action: 'Open the team',
          onOpen: vi.fn(),
        }}
        systemActions={systemChatActions('team_analysis', on)}
        workedMs={252_000}
        turnCount={6}
        costUsd={1.25}
        costedTurns={6}
      />,
    );

    expect(metrics(el)).toContain('4m 12s');
    expect(metrics(el)).toContain('$1.25');
    expect(metricsTitle(el)).toBe('Worked 4m 12s · 6 turns\nCost $1.25');
    const chip = el.querySelector('[data-slot="system-source-chip"]')!;
    const readout = el.querySelector('[data-slot="thread-metrics"]')!;
    const actions = el.querySelector('[data-slot="chat-header-actions"]')!;
    expect(
      chip.compareDocumentPosition(readout) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expect(
      readout.compareDocumentPosition(actions) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
  });

  it('says nothing but why on a system chat whose agent reports no cost, and never draws a zero', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        systemKind="Team analysis"
        workedMs={252_000}
        turnCount={6}
        costUsd={null}
        costedTurns={0}
      />,
    );

    expect(metrics(el)).toContain('4m 12s');
    expect(metrics(el)).not.toContain('$');
    expect(metricsTitle(el)).toBe('Worked 4m 12s · 6 turns\nCost not reported');
  });

  it("keeps a running system chat's readout counting", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    try {
      const el = render(
        <ChatHeader
          {...baseProps}
          systemKind="System analysis"
          workedMs={600_000}
          turnCount={5}
          costUsd={0.5}
          costedTurns={5}
          openTurns={[
            {
              agentKey: CHAT_AGENT_KEY,
              startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
              parkedMs: 0,
              openSince: [],
            },
          ]}
        />,
      );

      expect(metrics(el)).toContain('11m 0s');
      expect(metrics(el)).toContain('$0.50');
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(metrics(el)).toContain('11m 30s');
    } finally {
      vi.useRealTimers();
    }
  });

  describe("a system chat's readout and the room its title keeps", () => {
    const openRoot = mountRoots();
    const PADDING = 32;
    const GAP = 10;
    const MIN_TITLE = 96;
    const READOUT = 92.13;
    const PART_WIDTHS: Record<string, number> = {
      'system-chat-kind': 148,
      'system-source-chip': 142,
      'chat-header-actions': 113,
      'chat-header-menu': 28,
    };
    const geometry = { header: 0, pill: 86, readout: READOUT };
    const resizeCallbacks: ((entries: unknown[]) => void)[] = [];
    let layoutReads = 0;

    const slotOf = (el: Element): string =>
      (el as HTMLElement).dataset.slot ?? '';
    const inFlow = (el: Element): boolean =>
      slotOf(el) !== 'thread-metrics-probe';
    const widthOf = (el: Element): number => {
      const slot = slotOf(el);
      if (slot === 'chat-header') {
        return geometry.header;
      }
      if (slot === 'thread-status') {
        return geometry.pill;
      }
      if (slot === 'thread-metrics' || slot === 'thread-metrics-probe') {
        return geometry.readout;
      }
      if (slot === 'chat-header-aside') {
        const parts = [...el.children].filter(inFlow);
        return (
          parts.reduce((sum, part) => sum + widthOf(part), 0) +
          GAP * Math.max(parts.length - 1, 0)
        );
      }
      if (slot === 'chat-header-lead') {
        const header = el.parentElement!;
        const aside = header.querySelector('[data-slot="chat-header-aside"]')!;
        return (
          geometry.header -
          PADDING -
          GAP * (header.children.length - 1) -
          widthOf(aside)
        );
      }
      if (slotOf(el.firstElementChild ?? el) === 'chat-header-menu') {
        return PART_WIDTHS['chat-header-menu']!;
      }
      return PART_WIDTHS[slot] ?? 0;
    };
    const headerFor = (room: number, pill: number): number =>
      room +
      PADDING +
      GAP +
      (PART_WIDTHS['system-chat-kind']! + pill + 2 * GAP) +
      (PART_WIDTHS['system-source-chip']! +
        READOUT +
        PART_WIDTHS['chat-header-actions']! +
        PART_WIDTHS['chat-header-menu']! +
        3 * GAP);

    beforeEach(() => {
      geometry.pill = 86;
      geometry.readout = READOUT;
      resizeCallbacks.length = 0;
      layoutReads = 0;
      const realStyle = globalThis.getComputedStyle.bind(globalThis);
      vi.spyOn(globalThis, 'getComputedStyle').mockImplementation(
        (el: Element, pseudo?: string | null) => {
          const slot = slotOf(el);
          if (slot === 'chat-header') {
            return {
              columnGap: '10px',
              paddingLeft: '20px',
              paddingRight: '12px',
            } as CSSStyleDeclaration;
          }
          if (slot === 'chat-header-lead' || slot === 'chat-header-aside') {
            return { columnGap: '10px' } as CSSStyleDeclaration;
          }
          return realStyle(el, pseudo);
        },
      );
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: Element) {
          layoutReads += 1;
          return { width: widthOf(this) } as DOMRect;
        },
      );
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(
        function (this: HTMLElement) {
          return Math.round(widthOf(this));
        },
      );
      vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(
        function (this: Element) {
          return Math.round(widthOf(this));
        },
      );
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: (entries: unknown[]) => void) {
            this.callback = callback;
          }
          callback: (entries: unknown[]) => void;
          observe(el: Element): void {
            if (slotOf(el) === 'chat-header') {
              resizeCallbacks.push(this.callback);
            }
          }
          unobserve(): void {}
          disconnect(): void {}
        },
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    const systemHeader = (
      props: Partial<React.ComponentProps<typeof ChatHeader>> = {},
    ): React.JSX.Element => (
      <ChatHeader
        {...baseProps}
        status="completed"
        systemKind="System analysis"
        systemSource={{
          prefix: 'System',
          label: 'Dev Team',
          action: 'Open the team',
          onOpen: vi.fn(),
        }}
        systemActions={systemChatActions('system_analysis', {
          onNewAnalysis: vi.fn<() => void>(),
          onNewSystemAnalysis: vi.fn<() => void>(),
          onStartOver: vi.fn<() => void>(),
        })}
        onSearch={vi.fn()}
        workedMs={252_000}
        turnCount={6}
        costUsd={1.25}
        costedTurns={6}
        {...props}
      />
    );

    const mountSystemHeader = (
      header: number,
      pill = 86,
      props: Partial<React.ComponentProps<typeof ChatHeader>> = {},
    ): { el: HTMLElement; rerender: (next?: typeof props) => void } => {
      geometry.header = header;
      geometry.pill = pill;
      const { root, container } = openRoot();
      act(() => {
        root.render(systemHeader(props));
      });
      return {
        el: container,
        rerender: (next = props) => {
          act(() => {
            root.render(systemHeader(next));
          });
        },
      };
    };

    const resizeHeaderTo = (header: number): void => {
      geometry.header = header;
      act(() => {
        for (const callback of resizeCallbacks) {
          callback([{ contentRect: { width: header - PADDING, height: 46 } }]);
        }
      });
    };

    const drawn = (el: HTMLElement): 'beside' | 'menu' =>
      el.querySelector('[data-slot="thread-metrics"]') === null
        ? 'menu'
        : 'beside';

    it.each([86, 146, 183, 191])(
      'keeps the readout beside the buttons while the title keeps 96px, under a %ipx status pill',
      (pill) => {
        expect(drawn(mountSystemHeader(headerFor(96.13, pill), pill).el)).toBe(
          'beside',
        );
        expect(drawn(mountSystemHeader(headerFor(95.87, pill), pill).el)).toBe(
          'menu',
        );
      },
    );

    it("moves the readout into the menu's note when the title would have no room, and draws it beside the buttons again once it has", () => {
      const { el } = mountSystemHeader(headerFor(60, 146), 146);
      expect(
        el.querySelector('[data-slot="thread-metrics-probe"]'),
      ).not.toBeNull();
      act(() => {
        el.querySelector<HTMLButtonElement>(
          '[data-slot="chat-header-menu"]',
        )!.click();
      });
      const panel = document.querySelector('[data-slot="menu-panel"]');
      expect(panel?.textContent).toContain('4m 12s');
      expect(panel?.textContent).toContain('$1.25');

      const wide = mountSystemHeader(headerFor(140, 146), 146).el;
      expect(
        wide.querySelector('[data-slot="thread-metrics-probe"]'),
      ).toBeNull();
    });

    it('brings a readout that left back only once the title has 98px, and takes it out again under 96', () => {
      const { el } = mountSystemHeader(headerFor(120, 86));
      const at = (room: number): 'beside' | 'menu' => {
        resizeHeaderTo(headerFor(room, 86));
        return drawn(el);
      };
      expect(at(97)).toBe('beside');
      expect(at(95.9)).toBe('menu');
      expect(at(97)).toBe('menu');
      expect(at(97.9)).toBe('menu');
      expect(at(98.1)).toBe('beside');
      expect(at(96.1)).toBe('beside');
      expect(at(95.9)).toBe('menu');
    });

    it('settles on one decision at the pixel where the in-flow and the out-of-flow measures used to disagree', () => {
      expect(() => {
        const { el } = mountSystemHeader(893.54, 183);
        expect(drawn(el)).toBe('menu');
        resizeHeaderTo(893.54);
        expect(drawn(el)).toBe('menu');
      }).not.toThrow();
    });

    it.each([86, 146, 183, 191])(
      'flips a %ipx-pill header once going up and once going down through the boundary, never twice',
      (pill) => {
        const { el } = mountSystemHeader(headerFor(90, pill), pill);
        const flips = (rooms: number[]): number => {
          let last = drawn(el);
          let count = 0;
          for (const room of rooms) {
            resizeHeaderTo(headerFor(room, pill));
            if (drawn(el) !== last) {
              count += 1;
              last = drawn(el);
            }
          }
          return count;
        };
        const rooms = Array.from({ length: 160 }, (_, i) => 90 + i * 0.1);
        expect(flips(rooms)).toBe(1);
        expect(flips([...rooms].reverse())).toBe(1);
      },
    );

    const kindDrawn = (el: HTMLElement): 'badge' | 'none' =>
      el
        .querySelector('[data-slot="system-chat-kind"]')
        ?.getAttribute('aria-hidden') === 'true'
        ? 'none'
        : 'badge';
    const titleDrawn = (el: HTMLElement): 'title' | 'none' =>
      el
        .querySelector('[data-slot="chat-header-lead"]')!
        .classList.contains('invisible')
        ? 'none'
        : 'title';
    const READOUT_ROW = READOUT + GAP;
    const KIND_ROW = PART_WIDTHS['system-chat-kind']! + GAP;
    const KEEPS_KIND = MIN_TITLE - READOUT_ROW;
    const KEEPS_TITLE = MIN_TITLE - READOUT_ROW - KIND_ROW;

    it.each([86, 146, 191])(
      'drops the kind badge once the title would keep under 96px even with the readout in the menu, under a %ipx status pill',
      (pill) => {
        const keeps = mountSystemHeader(
          headerFor(KEEPS_KIND + 0.01, pill),
          pill,
        ).el;
        expect([drawn(keeps), kindDrawn(keeps)]).toEqual(['menu', 'badge']);
        const drops = mountSystemHeader(
          headerFor(KEEPS_KIND - 0.01, pill),
          pill,
        ).el;
        expect([drawn(drops), kindDrawn(drops)]).toEqual(['menu', 'none']);
        expect(titleDrawn(drops)).toBe('title');
      },
    );

    it('draws the badge out of the flow, unseen and hidden from a screen reader, so its width is still measured', () => {
      const { el } = mountSystemHeader(headerFor(KEEPS_KIND - 20, 86), 86);
      const badge = el.querySelector('[data-slot="system-chat-kind"]')!;

      expect(badge.textContent).toBe('System · System analysis');
      expect(badge.getAttribute('aria-hidden')).toBe('true');
      expect(badge.classList.contains('invisible')).toBe(true);
      expect(badge.classList.contains('absolute')).toBe(true);
    });

    it.each([86, 146, 191])(
      'clears the whole title side, as a heading only a screen reader meets, when even without the badge the title would keep under 96px, under a %ipx status pill',
      (pill) => {
        const fits = mountSystemHeader(
          headerFor(KEEPS_TITLE + 0.01, pill),
          pill,
        ).el;
        expect([kindDrawn(fits), titleDrawn(fits)]).toEqual(['none', 'title']);
        const cleared = mountSystemHeader(
          headerFor(KEEPS_TITLE - 0.01, pill),
          pill,
        ).el;
        expect([kindDrawn(cleared), titleDrawn(cleared)]).toEqual([
          'none',
          'none',
        ]);
        const heading = cleared.querySelector('h2')!;
        expect(heading.textContent).not.toBe('');
        expect(heading.classList.contains('sr-only')).toBe(true);
        expect(heading.classList.contains('visible')).toBe(true);
      },
    );

    it('leaves the source chip and the actions as they are while the title side is cleared', () => {
      const { el } = mountSystemHeader(headerFor(KEEPS_TITLE - 60, 86), 86);
      const aside = el.querySelector('[data-slot="chat-header-aside"]')!;
      const chip = aside.querySelector<HTMLElement>(
        '[data-slot="system-source-chip"]',
      )!;

      expect(titleDrawn(el)).toBe('none');
      expect(chip.textContent).toBe('Open the team');
      expect(aside.querySelector('[data-slot="chat-header-actions"]')).not.toBe(
        null,
      );
      expect(aside.closest('.invisible')).toBeNull();
    });

    it('gives an ordinary chat its title and status back after a system chat whose title side was cleared, in both directions', () => {
      const { el, rerender } = mountSystemHeader(
        headerFor(KEEPS_TITLE - 60, 86),
        86,
      );
      expect(titleDrawn(el)).toBe('none');

      rerender({ systemKind: null, systemSource: null, systemActions: [] });
      expect(titleDrawn(el)).toBe('title');
      expect(el.querySelector('h2')!.classList.contains('sr-only')).toBe(false);
      expect(el.querySelector('[data-slot="thread-status"]')).not.toBeNull();

      rerender({});
      expect(titleDrawn(el)).toBe('none');
      rerender({ systemKind: null, systemSource: null, systemActions: [] });
      expect(titleDrawn(el)).toBe('title');
    });

    it.each([86, 191])(
      'flips the badge and the title side once each going up through their boundaries and once each going down, never twice, under a %ipx status pill',
      (pill) => {
        const { el } = mountSystemHeader(headerFor(-200, pill), pill);
        const sweep = (rooms: number[]): { kind: number; title: number } => {
          let kind = kindDrawn(el);
          let title = titleDrawn(el);
          const flips = { kind: 0, title: 0 };
          for (const room of rooms) {
            resizeHeaderTo(headerFor(room, pill));
            if (kindDrawn(el) !== kind) {
              flips.kind += 1;
              kind = kindDrawn(el);
            }
            if (titleDrawn(el) !== title) {
              flips.title += 1;
              title = titleDrawn(el);
            }
          }
          return flips;
        };
        const rooms = Array.from({ length: 441 }, (_, i) => -200 + i * 0.5);
        expect(sweep(rooms)).toEqual({ kind: 1, title: 1 });
        expect(sweep([...rooms].reverse())).toEqual({ kind: 1, title: 1 });
      },
    );

    it("reads the layout again only when something that changes a part's width has changed", () => {
      const { rerender } = mountSystemHeader(headerFor(120, 86));
      layoutReads = 0;
      rerender({ workedMs: 253_000 });
      expect(layoutReads).toBe(0);
      rerender({ workedMs: 4_000_000 });
      expect(layoutReads).toBeGreaterThan(0);
    });
  });

  it('says what a thread waiting on the user waits for, and only then', () => {
    const el = render(
      <ChatHeader {...baseProps} status="needs-input" awaiting="continue" />,
    );
    expect(el.querySelector('[data-slot="thread-status"]')?.textContent).toBe(
      'Waiting for you to continue it',
    );
    expect(
      render(<ChatHeader {...baseProps} status="running" awaiting="continue" />)
        .textContent,
    ).not.toMatch(/waiting for you/i);
  });

  it('says an approval the thread waits on is an approval, and a question an answer', () => {
    const approval = render(
      <ChatHeader {...baseProps} status="needs-input" awaiting="approval" />,
    );
    expect(
      approval.querySelector('[data-slot="thread-status"]')?.textContent,
    ).toBe('Needs your approval');
    const question = render(
      <ChatHeader {...baseProps} status="needs-input" awaiting="question" />,
    );
    expect(
      question.querySelector('[data-slot="thread-status"]')?.textContent,
    ).toBe('Needs your answer');
  });

  it('shows the activity time once settled', () => {
    const el = render(<ChatHeader {...baseProps} status="completed" />);
    expect(el.textContent).toContain('1m');
    expect(el.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(el.querySelector('.animate-spin')).toBeNull();
  });

  it('carries no side-panel control, and no counter, at all', () => {
    const el = render(<ChatHeader {...baseProps} />);
    // The old agent chips must stay gone — the panel is the agents surface.
    expect(el.querySelector('button[aria-label^="Agent "]')).toBeNull();
    // And so must the toggle that used to open it, in both its labels.
    expect(el.querySelector('button[aria-label="Open side panel"]')).toBeNull();
    expect(
      el.querySelector('button[aria-label="Close side panel"]'),
    ).toBeNull();
    // The COUNTS the toggle left behind have since moved on themselves: the
    // running terminals, the working delegates and the task list are all chips
    // on the composer shelf now, one row above where the user types. Pinned
    // here as an absence because the move is only half done if the header goes
    // on drawing its own copy — two readouts of one number is exactly the
    // header/sidebar disagreement this app has already had to fix once.
    expect(el.querySelector('[data-slot="side-panel-counts"]')).toBeNull();
    expect(el.querySelector('[data-slot="running-subagents"]')).toBeNull();
    expect(el.querySelector('[data-slot="open-tasks"]')).toBeNull();
    expect(el.querySelector('[data-slot="running-shells"]')).toBeNull();
  });

  it('never lets the right-hand group wrap onto a line of its own', async () => {
    // REPORTED against a screenshot: "subagent icon не должен переноситься на
    // новую строку". The outer row used to wrap, and wrapping there is
    // all-or-nothing — the identity group grows with the thread until the whole
    // right-hand group drops to a second line. The delegate counter that was
    // reported has moved to the shelf; the RULE outlived it, because the group
    // still holds the identity chip and the figures.
    //
    // Asserted on the emitted classes, not on computed style: Tailwind is a
    // build step and jsdom loads no stylesheet, so `getComputedStyle` reports
    // the default for every element here and would pass with the fix deleted.
    // The class IS the mechanism, so the class is the observable.
    const el = render(
      <ChatHeader {...baseProps} agentKind="claude" costUsd={1.11} />,
    );
    const row = el.querySelector('[data-slot="chat-header"]')!;
    const aside = el.querySelector('[data-slot="chat-header-aside"]')!;

    expect(row.className).not.toContain('flex-wrap');
    // Nor inside the identity — that variant kept the counters in place while
    // orphaning "· worked 2.7s · $0.20" on a line of its own.
    expect(row.firstElementChild!.className).not.toContain('flex-wrap');
    // It gives up width on the side that can truncate, never on the numbers.
    expect(aside.className).toContain('shrink-0');
    expect(row.firstElementChild!.className).toContain('min-w-0');
    expect(row.firstElementChild!.className).toContain('flex-1');
    expect(el.querySelector('h2')!.className).toContain('truncate');
  });

  it('keeps the header one row, and moves where and the readout into the menu when it is narrow', () => {
    const widthSpy = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockReturnValue(480);
    try {
      const el = render(
        <ChatHeader
          {...baseProps}
          agentKind="claude"
          cwd="/Users/me/geniro-app"
          workedMs={600_000}
          costUsd={0.42}
          onSearch={vi.fn()}
        />,
      );
      const row = el.querySelector('[data-slot="chat-header"]')!;
      expect(row.className).not.toContain('flex-wrap');
      expect(el.querySelector('[data-slot="thread-identity"]')).toBeNull();
      expect(metrics(el)).toBe('');

      act(() => {
        el.querySelector<HTMLButtonElement>(
          '[data-slot="chat-header-menu"]',
        )!.click();
      });
      const panel = document.querySelector('[data-slot="menu-panel"]');
      expect(panel?.textContent).toContain('geniro-app');
      expect(panel?.textContent).toContain('10m');
      expect(panel?.textContent).toContain('$0.42');
    } finally {
      widthSpy.mockRestore();
    }
  });

  it.each([
    [480, false],
    [560, true],
  ])(
    'at a header %ipx wide keeps the avatars, the status time and the Browser and Terminal buttons in the bar: %s',
    (width, inBar) => {
      const widthSpy = vi
        .spyOn(Element.prototype, 'clientWidth', 'get')
        .mockReturnValue(width);
      try {
        const el = render(
          <ChatHeader
            {...baseProps}
            status="completed"
            lastActivityAt={new Date(Date.now() - 2 * 3_600_000).toISOString()}
            members={[
              {
                id: 'lead',
                name: 'Lead',
                colorIndex: 0,
                standing: agentStanding({ status: 'running' }),
                lead: false,
                called: false,
              },
              {
                id: 'qa',
                name: 'QA',
                colorIndex: 1,
                standing: null,
                lead: false,
                called: false,
              },
            ]}
            onOpenAgents={vi.fn()}
            onTogglePanel={vi.fn()}
            onToggleBrowser={vi.fn()}
            onToggleTerminal={vi.fn()}
            onSearch={vi.fn()}
          />,
        );
        const status = el.querySelector('[data-slot="thread-status"]');
        expect(el.querySelector('[data-slot="header-members"]') !== null).toBe(
          inBar,
        );
        expect(status?.textContent?.includes('·')).toBe(inBar);
        expect(status?.getAttribute('title') ?? null).toBe(
          inBar ? null : `${status?.textContent} · 2h`,
        );
        for (const label of ['Browser', 'Terminal']) {
          expect(
            el.querySelector(`button[aria-label="${label}"]`) !== null,
          ).toBe(inBar);
        }
        expect(
          el.querySelector('button[aria-label="Side panel"]'),
        ).not.toBeNull();
      } finally {
        widthSpy.mockRestore();
      }
    },
  );

  it.each([560, 720])(
    "keeps the Open the thread chip worded at a system chat's header %ipx wide",
    (width) => {
      const widthSpy = vi
        .spyOn(Element.prototype, 'clientWidth', 'get')
        .mockReturnValue(width);
      try {
        const el = render(
          <ChatHeader
            {...baseProps}
            status="completed"
            systemKind="Team analysis"
            systemSource={{
              prefix: 'Team',
              label: 'Dev Team',
              action: 'Open the thread',
              onOpen: vi.fn(),
            }}
          />,
        );
        const chip = el.querySelector<HTMLElement>(
          '[data-slot="system-source-chip"]',
        )!;
        expect(chip.textContent).toBe('Open the thread');
        expect(chip.getAttribute('aria-label')).toBe('Team: Dev Team');
        expect(chip.dataset.size).toBe('default');
      } finally {
        widthSpy.mockRestore();
      }
    },
  );

  it("clips a system chat header's title side, so its status never paints under the buttons, and leaves an ordinary thread's alone", () => {
    const system = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        systemKind="Team analysis"
        systemSource={{
          prefix: 'Team',
          label: 'Dev Team',
          action: 'Open the thread',
          onOpen: vi.fn(),
        }}
      />,
    );
    expect(
      system.querySelector('[data-slot="chat-header-lead"]')!.className,
    ).toContain('overflow-hidden');

    const plain = render(<ChatHeader {...baseProps} />);
    expect(
      plain.querySelector('[data-slot="chat-header-lead"]')!.className,
    ).not.toContain('overflow-hidden');
  });

  it('offers Browser and Terminal from the menu of a narrow header, marked while open, and toggles them from there', () => {
    const widthSpy = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockReturnValue(480);
    try {
      const onToggleBrowser = vi.fn();
      const onToggleTerminal = vi.fn();
      const el = render(
        <ChatHeader
          {...baseProps}
          browserOpen
          onToggleBrowser={onToggleBrowser}
          onToggleTerminal={onToggleTerminal}
          onTogglePanel={vi.fn()}
          onSearch={vi.fn()}
        />,
      );
      const openMenu = (): HTMLButtonElement[] => {
        act(() => {
          el.querySelector<HTMLButtonElement>(
            '[data-slot="chat-header-menu"]',
          )!.click();
        });
        return [
          ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
        ];
      };
      const rows = openMenu();
      const row = (label: string): HTMLButtonElement =>
        rows.find((option) => option.textContent?.startsWith(label))!;
      expect(row('Browser').getAttribute('aria-selected')).toBe('true');
      expect(row('Terminal').getAttribute('aria-selected')).toBe('false');
      act(() => {
        row('Terminal').click();
      });
      expect(onToggleTerminal).toHaveBeenCalledTimes(1);
      const again = openMenu();
      act(() => {
        again
          .find((option) => option.textContent?.startsWith('Browser'))!
          .click();
      });
      expect(onToggleBrowser).toHaveBeenCalledTimes(1);
    } finally {
      widthSpy.mockRestore();
    }
  });

  it('names the agent by its published short name when the thread has no folder, never by its wire id', () => {
    const el = render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <ChatHeader {...baseProps} isTeam={false} agentKind="cursor-agent" />
      </AgentIdentityContext.Provider>,
    );
    const identity = el.querySelector('[data-slot="thread-identity"]')!;
    expect(identity.textContent).toBe('Cursor');
    expect(identity.querySelector('button')!.getAttribute('aria-label')).toBe(
      'Thread identity: Cursor',
    );
  });

  it('names the agent by its short name in the narrow menu’s where note when the thread has no folder', () => {
    const widthSpy = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockReturnValue(480);
    try {
      const el = render(
        <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
          <ChatHeader
            {...baseProps}
            isTeam={false}
            agentKind="cursor-agent"
            onSearch={vi.fn()}
          />
        </AgentIdentityContext.Provider>,
      );
      act(() => {
        el.querySelector<HTMLButtonElement>(
          '[data-slot="chat-header-menu"]',
        )!.click();
      });
      const menu = document.body.textContent ?? '';
      expect(menu).toContain('Cursor');
      expect(menu).not.toContain('cursor-agent');
    } finally {
      widthSpy.mockRestore();
    }
  });

  it('names the folder in the where readout and keeps the full path out of the bar', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        cwd="/Users/me/geniro-app"
      />,
    );
    expect(
      el.querySelector('[data-slot="thread-identity"]')?.textContent,
    ).toContain('geniro-app');
    expect(el.textContent).not.toContain('/Users/me');
  });
});

describe('ChatHeader — the members as faces', () => {
  const faces = (el: HTMLElement): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>(
      '[data-slot="header-members"] [data-slot="avatar"]',
    ),
  ];
  const member = (
    id: string,
    name: string,
    colorIndex: number,
    role: { lead: boolean; called: boolean },
  ) => ({ id, name, colorIndex, standing: null, ...role });

  it('draws the lead first, badged and titled, and each other member as a called member', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        members={[
          member('worker', 'Worker', 0, { lead: false, called: true }),
          member('boss', 'Boss', 1, { lead: true, called: false }),
        ]}
        onOpenAgents={vi.fn()}
      />,
    );
    const [lead, called] = faces(el);

    expect(lead!.getAttribute('title')).toBe('Boss — lead');
    expect(called!.getAttribute('title')).toBe('Worker — called member');
    expect(el.querySelectorAll('[data-slot="lead-badge"]')).toHaveLength(1);
    expect(
      lead!.parentElement!.querySelector('[data-slot="lead-badge"]'),
    ).not.toBeNull();
    expect(
      called!.parentElement!.querySelector('[data-slot="lead-badge"]'),
    ).toBeNull();
    expect(lead!.parentElement!.className).toContain('z-[1]');
    expect(called!.parentElement!.className).not.toContain('z-[1]');
  });

  it('names a solo chat’s agent plainly, with no lead badge and no role', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        isTeam={false}
        members={[
          member(CHAT_AGENT_KEY, 'Claude', 0, { lead: false, called: false }),
        ]}
        onOpenAgents={vi.fn()}
      />,
    );

    expect(faces(el)[0]!.getAttribute('title')).toBe('Claude');
    expect(el.querySelector('[data-slot="lead-badge"]')).toBeNull();
  });

  it('passes a member’s own look through and falls back to initials without one', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        members={[
          {
            ...member('ada', 'Ada', 0, { lead: false, called: true }),
            avatar: { kind: 'emoji', value: '🦊' },
          },
          member('bob', 'Bob', 1, { lead: false, called: true }),
        ]}
        onOpenAgents={vi.fn()}
      />,
    );
    const [withLook, without] = faces(el);

    expect(withLook!.getAttribute('data-avatar-kind')).toBe('emoji');
    expect(withLook!.textContent).toBe('🦊');
    expect(without!.getAttribute('data-avatar-kind')).toBe('initials');
  });

  it('shows four faces and a +N bubble naming the hidden members', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        members={['A', 'B', 'C', 'D', 'E', 'F'].map((name, index) =>
          member(name, `Member ${name}`, index, { lead: false, called: true }),
        )}
        onOpenAgents={vi.fn()}
      />,
    );
    const rest = el.querySelector('[data-slot="header-members-rest"]');

    expect(faces(el)).toHaveLength(4);
    expect(rest!.textContent).toBe('+2');
    expect(rest!.getAttribute('title')).toBe('Member E, Member F');
  });
});

describe('ChatHeader — how long this turn has been running', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows ONE clock while a turn is running, and it is the worked total', () => {
    // REPORTED against `running · 21s · worked 21s`: "у нас сейчас два раза
    // показывается таймер… нам нужен только таймер, сколько он в целом
    // работал". This turn's raw wall clock used to sit here, and on a thread's
    // first turn the two are the same number printed twice.
    //
    // The relative time is NOT what takes its place while running — it reads
    // "just now" for a whole turn and answers nothing, which is why the wall
    // clock was here at all. `worked` answers it instead, because it ticks.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:00:21Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        status="running"
        workedMs={0}
        turnCount={0}
        lastActivityAt="2026-08-04T00:00:00.000Z"
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );

    expect(metrics(el)).toContain('21s');
    // Exactly one duration on the line — the pair is what was reported.
    expect(el.textContent?.match(/21s/g)).toHaveLength(1);
    expect(el.querySelector('[data-slot="thread-metrics"]')).not.toBeNull();
  });

  it('still says when a SETTLED thread last spoke, beside what it worked', () => {
    // Only the running half went. `completed · 4m · worked 1h 41m 5s` is two
    // different answers — "when did this last speak" and "how much work is in
    // here" — not one of them twice, and the second had no answer anywhere in
    // the app before it was added.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:04:00Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={600_000}
        turnCount={5}
        lastActivityAt="2026-08-04T00:00:00.000Z"
      />,
    );

    // Two different figures on the header: when it last spoke, and what it
    // worked. They are now on opposite sides of the row, which is what lets
    // this assert they are not one value read twice — the relative time is in
    // the identity half and `10m 0s` is in the figures half.
    expect(el.textContent).toContain('· 4m');
    expect(metrics(el)).toContain('10m 0s');
    expect(metrics(el)).not.toContain('4m·');
  });

  it('names the config directory this run belongs to — on the chip’s label, in full behind it', async () => {
    // A run on a second profile is a different ACCOUNT with different tools —
    // the one fact about a conversation that is invisible everywhere else.
    //
    // It used to be a chip of its own, and the reported "we have soo much
    // information here" is what folded it in: the LEAF is now on one identity
    // chip's accessible name and the whole path is behind it, which the chip
    // could never show at all.
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        cwd="/Users/me/Desktop/Projects/Lab"
        configDir="/Users/me/Desktop/Projects/Lab/.claude-lab"
      />,
    );

    const trigger = el
      .querySelector('[data-slot="thread-identity"]')!
      .querySelector('button')!;
    expect(trigger.getAttribute('aria-label')).toContain(
      '/Users/me/Desktop/Projects/Lab/.claude-lab',
    );
    // Closed, the paths are not in the DOM — the line shows the folder leaf.
    expect(el.textContent).toContain('Lab');
    expect(el.textContent).not.toContain('.claude-lab');

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // All three, each under its own name and each in full.
    expect(el.textContent).toContain('claude');
    expect(el.textContent).toContain('/Users/me/Desktop/Projects/Lab');
    expect(el.textContent).toContain(
      '/Users/me/Desktop/Projects/Lab/.claude-lab',
    );
  });

  it('names the REPOSITORY a task’s worktree was cut from, not the worktree’s id', async () => {
    // REPORTED as "seems like it didnt take correct directory": a task's agent
    // works in a worktree named by the task's id, so the chip read
    // `794addc7-273d-4924-8…`. The directory was right; the name said nothing.
    const worktree =
      '/Users/me/Library/Application Support/Geniro/worktrees/794addc7-273d-4924-81b6-52ed20a63396';
    const el = render(
      <ChatHeader
        {...baseProps}
        isTeam={false}
        agentKind="claude"
        cwd={worktree}
        worktreeOf="/Users/me/Desktop/Projects/Geniro/geniro-app"
      />,
    );

    const identity = el.querySelector('[data-slot="thread-identity"]')!;
    expect(identity.textContent).toContain('geniro-app');
    expect(identity.textContent).not.toContain('794addc7');

    await act(async () => {
      identity
        .querySelector('button')!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Both, in full: where the agent works, and what that is a checkout of.
    expect(el.textContent).toContain(worktree);
    expect(el.textContent).toContain('Repository');
    expect(el.textContent).toContain(
      '/Users/me/Desktop/Projects/Geniro/geniro-app',
    );
  });

  it('keeps a run on the CLI’s own profile off the LINE, and names the default behind it', async () => {
    // The default is not news, so it earns no room on a row the title
    // truncates for. Inside the panel — which is opened deliberately — the
    // opposite holds: a missing Profile row would leave the commonest case as
    // the one the header says nothing about at all.
    const el = render(
      <ChatHeader
        {...baseProps}
        cwd="/Users/me/Desktop/Projects/Lab"
        configDir={null}
      />,
    );

    const trigger = el
      .querySelector('[data-slot="thread-identity"]')!
      .querySelector('button')!;
    expect(trigger.textContent).toBe('Lab');
    expect(trigger.getAttribute('aria-label')).not.toContain('Profile');

    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(el.textContent).toContain('The CLI’s default');
  });

  it('reports the PINNED profile and names the file that decided it', async () => {
    // This test has now asserted both answers, which is the reason to state
    // the measurement rather than the conclusion. On 2.1.247, with
    // `CLAUDE_CONFIG_DIR` naming a personal `max` profile throughout and
    // `get_usage` asked every 12s: from a folder whose
    // `.claude/settings.local.json` pins the team profile the reply was `max`
    // at +4s…+25s and `team` from +37s on; from an unpinned folder it never
    // moved off `max`. The pin wins, about half a minute in — so a probe that
    // asks once at spawn measures the window before it lands, which is how
    // this row twice came to claim a profile the turn was not on.
    //
    // What the pin does NOT decide is the MCP set, loaded at startup ahead of
    // it — that is `effectiveConfigDir`, and the two are deliberately separate
    // functions.
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        cwd="/Users/me/Desktop/Projects/Lab"
        configDir="/profiles/personal"
        configDirPin={{
          effective: '/profiles/team',
          source: '/Users/me/Desktop/Projects/Lab/.claude/settings.local.json',
        }}
      />,
    );

    const trigger = el
      .querySelector('[data-slot="thread-identity"]')!
      .querySelector('button')!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const profile = [...el.querySelectorAll('li')].find((row) =>
      row.textContent?.startsWith('Profile'),
    )!;
    expect(profile.textContent).toContain('/profiles/team');
    // The pin outranks the pick on THIS row, or the header goes back to
    // naming an account the turn is not billing to.
    expect(profile.textContent).not.toContain('/profiles/personal');

    // …and the pick is not simply dropped: the row below names the file doing
    // the overriding, which is the only thing a reader can act on, and states
    // what it overrode.
    const pinned = [...el.querySelectorAll('li')].find((row) =>
      row.textContent?.startsWith('Pinned by'),
    )!;
    expect(pinned.textContent).toContain(
      '/Users/me/Desktop/Projects/Lab/.claude/settings.local.json',
    );
    expect(pinned.textContent).toContain('/profiles/personal');
  });

  it('bounds a long value at three rows and keeps the whole of it on hover', async () => {
    // REPORTED as "titles should look as one line, and the value max 3 rows,
    // then on hover i can see full value" — so the clamp may not be allowed to
    // LOSE anything, which is what the `title` carries. jsdom computes no
    // layout, so the clamp itself is unobservable here; what a test can pin is
    // that nothing is dropped by it. Driven off the PROFILE row now that the
    // pin row is gone — a config directory is the same kind of long absolute
    // path, and the clamp is a property of the row rather than of any one fact.
    const configDir =
      '/Users/me/Desktop/Projects/Lab/profiles/.claude-work-personal';
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        cwd="/Users/me/Desktop/Projects/Lab"
        configDir={configDir}
        configDirPin={null}
      />,
    );

    const trigger = el
      .querySelector('[data-slot="thread-identity"]')!
      .querySelector('button')!;
    await act(async () => {
      trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const profileRow = [...el.querySelectorAll('li')].find((row) =>
      row.textContent?.startsWith('Profile'),
    )!;
    const spans = [...profileRow.querySelectorAll('span')];
    const label = spans[0]!;
    const value = spans[1]!;
    // The label is one line whatever the panel's width — two words wrapped, and
    // the wrap pushed its own value up against the row above.
    expect(label.className).toContain('whitespace-nowrap');
    // Three rows, and the rest reachable rather than gone.
    expect(value.className).toContain('line-clamp-3');
    expect(value.getAttribute('title')).toBe(value.textContent);
    expect(value.getAttribute('title')).toContain(configDir);
  });
});

describe('ChatHeader — how long this thread WORKED', () => {
  it('states the worked total beside the relative time, not instead of it', () => {
    // The two answer different questions, and it was the second that had no
    // answer anywhere once a turn had settled: `3h` says when this last spoke,
    // `worked 4m 12s` says how much work is in it.
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
      />,
    );

    expect(metrics(el)).toContain('4m 12s');
    // The turn count moved onto the readout's own sentence — it is what the
    // figure is a sum OVER, which is a thing you ask about rather than scan.
    expect(metricsTitle(el)).toContain('6 turns');
    expect(metrics(el)).not.toContain('turns');
    // The relative time is still there — this is an addition, not a swap.
    expect(el.textContent).toContain('1m');
  });

  it('renders nothing for a thread that has not worked yet', () => {
    // `worked 0s` on a brand-new chat would be a claim about work that has not
    // been asked for. Absent is the honest state.
    const el = render(
      <ChatHeader {...baseProps} status="completed" workedMs={0} />,
    );

    expect(el.querySelector('[data-slot="thread-metrics"]')).toBeNull();
    expect(el.textContent).not.toContain('0s');
  });

  it('says NOTHING on the row for an unpriced thread, and why behind it', () => {
    // Decided twice. It drew nothing, then an em dash — REPORTED as "I dont
    // see how much i spend for thread - i should see it" on a cursor thread,
    // where an empty slot read as a header with no spend readout — and now
    // nothing again, on the report that closed it: "если мы не можем показать
    // цену, там вообще дефис не нужен". The daemon was right to send no figure
    // either way; cursor reports no cost on any channel, so a mark standing in
    // for a price there can never become one.
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
        costUsd={null}
        costedTurns={0}
      />,
    );

    // The worked figure still draws — only the spend slot is empty.
    expect(metrics(el)).toContain('4m 12s');
    expect(metrics(el)).not.toContain('—');
    // Never a fabricated zero: the rule that outlived both renderings.
    expect(metrics(el)).not.toContain('$');
    // Not lost, moved: the hover is where "free or broken?" is answered.
    expect(metricsTitle(el)).toBe('Worked 4m 12s · 6 turns\nCost not reported');
  });

  it('claims nothing while the totals have simply not been read yet', () => {
    // Two ways to have no price, and only one of them is a fact about the
    // thread. A read that failed or has not landed knows nothing about its
    // turns, so the hover must NOT say none of them was priced — that would be
    // an answer invented out of a missing one. `costedTurns` null, not zero, is
    // what separates them, and the hover is now the only place it shows.
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
        costUsd={null}
        costedTurns={null}
      />,
    );

    expect(metrics(el)).not.toContain('—');
    expect(metricsTitle(el)).not.toContain('Cost');
  });

  it('shows the PRICE on a thread that reported one', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
        costUsd={1.25}
        costedTurns={6}
      />,
    );

    expect(metrics(el)).toContain('$1.25');
    expect(metrics(el)).not.toContain('—');
    expect(metricsTitle(el)).toBe('Worked 4m 12s · 6 turns\nCost $1.25');
  });

  it('tells the Done state’s figures apart as the whole thread’s', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
        costUsd={1.25}
        costedTurns={6}
      />,
    );
    const state = el.querySelector('[data-slot="thread-status"]')!;

    expect(state.textContent).toContain('Done');
    expect(state.getAttribute('title')).toBe(
      'Whole thread: worked 4m 12s, $1.25 in all',
    );
  });

  it('says a finish that asks the user to decide something, with the flag, not Done', () => {
    const el = render(
      <ChatHeader {...baseProps} status="completed" deciding />,
    );
    const state = el.querySelector('[data-slot="thread-status"]')!;

    expect(state.textContent).toContain('Needs your decision');
    expect(state.textContent).not.toContain('Done');

    const working = render(
      <ChatHeader {...baseProps} status="running" deciding />,
    );
    expect(
      working.querySelector('[data-slot="thread-status"]')!.textContent,
    ).not.toContain('Needs your decision');
  });

  it('keeps a live pill and draws the flag beside it while the thread works or waits on a monitor', () => {
    for (const status of ['monitoring', 'held', 'running'] as const) {
      const el = render(<ChatHeader {...baseProps} status={status} deciding />);
      const state = el.querySelector('[data-slot="thread-status"]')!;
      expect(state.textContent).not.toContain('Needs your decision');
      expect(
        el.querySelector('[data-slot="thread-flag"]')?.textContent,
      ).toContain('Needs your decision');
    }
    const monitoring = render(
      <ChatHeader {...baseProps} status="monitoring" deciding />,
    );
    expect(
      monitoring.querySelector('[data-slot="thread-status"]')!.textContent,
    ).toContain('On a monitor');
    const settled = render(
      <ChatHeader {...baseProps} status="completed" deciding />,
    );
    expect(settled.querySelector('[data-slot="thread-flag"]')).toBeNull();
  });

  it('shortens the deciding word below sm and keeps the full one, its aria label and its tooltip from sm up', () => {
    const el = render(
      <ChatHeader {...baseProps} status="completed" deciding />,
    );
    const state = el.querySelector('[data-slot="thread-status"]')!;
    const spans = [...state.querySelectorAll('span')];

    expect(
      spans
        .find((span) => span.textContent === 'Decide')
        ?.classList.contains('sm:hidden'),
    ).toBe(true);
    expect(
      spans
        .find((span) => span.textContent === 'Needs your decision')
        ?.classList.contains('max-sm:hidden'),
    ).toBe(true);
    expect(state.getAttribute('aria-label')).toBe('Needs your decision');
    expect(state.getAttribute('title')).toBe('Needs your decision');
  });

  it('leaves the status pill without the whole-thread title while not Done', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        status="running"
        workedMs={252_000}
        turnCount={6}
        costUsd={1.25}
        costedTurns={6}
      />,
    );
    const state = el.querySelector('[data-slot="thread-status"]')!;

    expect(state.getAttribute('title') ?? '').not.toContain('Whole thread');
  });

  it('marks a price geniro computed itself as an estimate, and says so on hover', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
        costUsd={1.25}
        estimatedCostUsd={1.25}
        costedTurns={6}
      />,
    );

    expect(metrics(el)).toContain('≈$1.25');
    expect(metricsTitle(el)).toBe(
      'Worked 4m 12s · 6 turns\nCost ≈$1.25\nAll of it estimated from tokens',
    );
  });

  it('names the estimated part of a cost on a line of its own, capitalised', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
        costUsd={302.7}
        estimatedCostUsd={26.45}
        costedTurns={6}
      />,
    );

    expect(metricsTitle(el)).toBe(
      'Worked 4m 12s · 6 turns\nCost ≈$302.70\nOf it estimated ≈$26.45',
    );
  });

  it('says "1 turn" rather than "1 turns" for a single-turn thread', () => {
    // The figure IS that turn, and `1 turns` is the kind of small wrongness a
    // reader trusts a number less for.
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={7618}
        turnCount={1}
      />,
    );

    expect(metrics(el)).toContain('7.6s');
    expect(metricsTitle(el)).toBe('Worked 7.6s · 1 turn');
  });
});

describe('ChatHeader — the worked total while a turn is in flight', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps counting, second by second, instead of standing still', () => {
    // The reported defect: a header reading `running · 18s · worked 64m 34s`
    // where the 64m had not moved for the whole turn.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        workedMs={600_000}
        turnCount={5}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );

    // 10m settled + 1m of the turn in flight.
    expect(metrics(el)).toContain('11m 0s');

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(metrics(el)).toContain('11m 30s');
  });

  it('redraws the readout each second, never the rest of the header', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        workedMs={600_000}
        turnCount={5}
        onSearch={() => undefined}
        onRename={() => undefined}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );
    const before = buttonRenders.count;
    expect(before).toBeGreaterThan(0);

    act(() => {
      vi.advanceTimersByTime(5_000);
    });

    expect(metrics(el)).toContain('11m 5s');
    expect(buttonRenders.count).toBe(before);
  });

  it('counts the turn in flight in the tally its time is part of', () => {
    // A sum over six turns labelled "5 turns" is the kind of small lie a reader
    // has no way to catch.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        workedMs={600_000}
        turnCount={5}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );

    expect(metricsTitle(el)).toContain('· 6 turns');
  });

  it('freezes while the turn waits on the user, and never resumes late', () => {
    // The elapsed clock beside it keeps running — that one IS the wall clock.
    // This one claims WORK, and nothing is working while a card sits open.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        status="needs-input"
        workedMs={600_000}
        turnCount={5}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [Date.parse('2026-08-04T00:00:20.000Z')],
          },
        ]}
      />,
    );

    // 10m settled + the 20s worked before the card opened.
    expect(metrics(el)).toContain('10m 20s');

    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(metrics(el)).toContain('10m 20s');
  });

  it('freezes a TEAM’s clock while a card waits with nothing running, however many turns are open', () => {
    // A Manager awaiting its Engineer, who is parked on a question.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const T = Date.parse('2026-08-04T00:00:00.000Z');
    const el = render(
      <ChatHeader
        {...baseProps}
        status="needs-input"
        turnCount={0}
        activeSpans={[]}
        pausedSpans={[{ startMs: T + 20_000, endMs: Number.POSITIVE_INFINITY }]}
        openTurns={[
          { agentKey: 'manager', startedAt: T, parkedMs: 0, openSince: [] },
          {
            agentKey: 'engineer',
            startedAt: T + 10_000,
            parkedMs: 0,
            openSince: [T + 20_000],
          },
        ]}
      />,
    );

    expect(metrics(el)).toBe('20s');

    act(() => {
      vi.advanceTimersByTime(3_600_000);
    });
    expect(metrics(el)).toBe('20s');
  });

  it('names a TEAM’s row figure as the clock and states its agents’ time added up, as "Where the run went" does', () => {
    const T = Date.parse('2026-08-04T00:00:00.000Z');
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={15_300_000}
        turnCount={8}
        activeSpans={[{ startMs: T, endMs: T + 5_700_000 }]}
        openTurns={[]}
      />,
    );

    expect(metrics(el)).toBe('1h 35m 0s');
    expect(metricsTitle(el)).toBe(
      'Worked 1h 35m 0s (wall clock)\nAgent time 4h 15m · 8 turns',
    );
  });

  it('keeps a 1:1 chat’s sentence, with no agent time beside its sum', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={600_000}
        turnCount={5}
        openTurns={[]}
      />,
    );

    expect(metricsTitle(el)).toBe('Worked 10m 0s · 5 turns');
  });

  it('stands still once the run has no turn in flight', () => {
    // The settled reading is the sum and nothing else — this pins that the
    // ticking is driven by the open turn, not by the component being mounted.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:01:00Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={600_000}
        turnCount={5}
        openTurns={[]}
      />,
    );

    expect(metrics(el)).toContain('10m 0s');
    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(metrics(el)).toContain('10m 0s');
  });

  it('shows a live figure for a first turn that has settled nothing yet', () => {
    // `workedMs` is 0 for the whole of a thread's first turn, and the old
    // `workedMs > 0` gate rendered nothing at all through it.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-04T00:00:45Z'));
    const el = render(
      <ChatHeader
        {...baseProps}
        workedMs={0}
        turnCount={0}
        openTurns={[
          {
            agentKey: CHAT_AGENT_KEY,
            startedAt: Date.parse('2026-08-04T00:00:00.000Z'),
            parkedMs: 0,
            openSince: [],
          },
        ]}
      />,
    );

    expect(metrics(el)).toContain('45s');
    // One turn, so no tally — the figure IS that turn.
    expect(metricsTitle(el)).not.toContain('turns');
  });
});

describe('ChatHeader — what this thread SPENT', () => {
  it('states the thread total beside what it worked', () => {
    // The reported ask. The per-turn price was already on each `turn_complete`
    // row; what the header had no answer for is what the whole thread cost.
    const el = render(
      <ChatHeader
        {...baseProps}
        status="completed"
        workedMs={252_000}
        turnCount={6}
        costUsd={12.3456}
      />,
    );

    expect(metrics(el)).toContain('$12.35');
    // An addition, not a swap: the worked figure is still there, and the two
    // are one readout now rather than two spans with their own middots.
    expect(metrics(el)).toContain('4m 12s');
  });

  it('renders NOTHING when nothing measured a cost, rather than $0.00', () => {
    // cursor-agent reports no cost unless its currency is USD. `$0.00` would
    // state that the thread was free, which is a different claim from "we were
    // not told" — and the one the user would act on.
    const el = render(
      <ChatHeader {...baseProps} status="completed" costUsd={null} />,
    );

    expect(el.querySelector('[data-slot="thread-metrics"]')).toBeNull();
    expect(el.textContent).not.toContain('$');
  });

  it('keeps a sub-cent thread out of the $0.00 trap', () => {
    // A cheap thread has still been measured, and rounding it to `$0.00` makes
    // it indistinguishable from the case above that means the opposite.
    const el = render(
      <ChatHeader {...baseProps} status="completed" costUsd={0.0003} />,
    );

    expect(el.textContent).toContain('$0.0003');
  });
});

describe('ChatHeader — the browser globe', () => {
  it('draws no browser globe: the agents panel draws it', () => {
    const el = render(<ChatHeader {...baseProps} />);
    expect(el.querySelector('[data-slot="browser-toggle"]')).toBeNull();
  });
});

/** Makes every media query match: a phone, for `useNarrowViewport`. */
function stubPhoneViewport(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

describe('ChatHeader — the phone sheet and the desktop header’s changes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("spreads the phone header's waiting pill, faces and ⋯ 12px apart, so their 40px press boxes meet without overlapping", () => {
    stubPhoneViewport();
    const el = render(<ChatHeader {...baseProps} agentKind="claude" />);
    const cluster = el.querySelector(
      '[data-slot="chat-header-phone-actions"]',
    )!;
    expect(cluster.className.split(/\s+/)).toContain('gap-[12px]');
  });

  it('lists Timeline in the phone sheet, with its summary, and no Context row', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        progressSummary="5 of 8 goals"
        onOpenProgress={vi.fn()}
      />,
    );
    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="chat-header-menu"]',
      )!.click();
    });

    const rows = [
      ...document.querySelectorAll<HTMLButtonElement>('li > button'),
    ].map((row) => row.textContent ?? '');
    expect(rows.find((row) => row.includes('Timeline'))).toContain(
      '5 of 8 goals',
    );
    expect(rows.some((row) => row.includes('Context'))).toBe(false);
  });

  it('lists Pull requests in the phone sheet with their count, and only for a thread that has some', () => {
    stubPhoneViewport();
    const openPullRequests = vi.fn();
    const sheetRows = (el: HTMLElement): HTMLButtonElement[] => {
      act(() => {
        el.querySelector<HTMLButtonElement>(
          '[data-slot="chat-header-menu"]',
        )!.click();
      });
      return [...document.querySelectorAll<HTMLButtonElement>('li > button')];
    };
    const without = sheetRows(
      render(
        <ChatHeader {...baseProps} agentKind="claude" onNotes={vi.fn()} />,
      ),
    );
    expect(
      without.some((row) => row.textContent?.includes('Pull requests')),
    ).toBe(false);

    const row = sheetRows(
      render(
        <ChatHeader
          {...baseProps}
          agentKind="claude"
          pullRequestCount={28}
          onOpenPullRequests={openPullRequests}
        />,
      ),
    ).find((candidate) => candidate.textContent?.includes('Pull requests'))!;
    expect(row.textContent).toContain('28');

    act(() => row.click());
    expect(openPullRequests).toHaveBeenCalledTimes(1);
  });

  it('adds the comments not sent to the phone sheet Changes row', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        changesCount={3}
        unsentComments={1}
        onOpenChanges={vi.fn()}
      />,
    );
    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="chat-header-menu"]',
      )!.click();
    });

    const rows = [
      ...document.querySelectorAll<HTMLButtonElement>('li > button'),
    ].map((row) => row.textContent ?? '');
    expect(rows.find((row) => row.includes('Changes'))).toContain(
      '3 files · 1 comment not sent',
    );
  });

  it('says a changes count that is a floor, with its plus', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        changesCount={12}
        changesTruncated
        onOpenChanges={vi.fn()}
      />,
    );
    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="chat-header-menu"]',
      )!.click();
    });

    const rows = [
      ...document.querySelectorAll<HTMLButtonElement>('li > button'),
    ].map((row) => row.textContent ?? '');
    expect(rows.find((row) => row.includes('Changes'))).toContain('12+ files');
  });

  it('draws no Changes button in the desktop header, whatever the count', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        changesCount={2}
        onOpenChanges={vi.fn()}
      />,
    );

    expect(el.querySelector('button[aria-label="Changes"]')).toBeNull();
    expect(el.textContent).not.toContain('Changes 2');
  });
});

describe('ChatHeader — a system chat’s own actions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const handlers = () => ({
    onNewAnalysis: vi.fn<() => void>(),
    onNewSystemAnalysis: vi.fn<() => void>(),
    onStartOver: vi.fn<() => void>(),
  });

  const sheetRow = (label: string): HTMLButtonElement | undefined =>
    [...document.querySelectorAll<HTMLButtonElement>('li > button')].find(
      (row) => row.textContent?.includes(label),
    );

  it('offers a team analysis’s New analysis as a row of the phone’s ⋯ sheet', () => {
    stubPhoneViewport();
    const on = handlers();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="Team analysis"
        systemActions={systemChatActions('team_analysis', on)}
      />,
    );

    expect(el.querySelector('[data-slot="chat-header-actions"]')).toBeNull();
    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="chat-header-menu"]',
      )!.click();
    });
    act(() => {
      sheetRow('New analysis')!.click();
    });

    expect(on.onNewAnalysis).toHaveBeenCalledTimes(1);
  });

  it('offers the system analysis’s New analysis on a phone, which leads to Settings', () => {
    stubPhoneViewport();
    const on = handlers();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="System analysis"
        systemActions={systemChatActions('system_analysis', on)}
      />,
    );

    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="chat-header-menu"]',
      )!.click();
    });
    act(() => {
      sheetRow('New analysis')!.click();
    });

    expect(on.onNewSystemAnalysis).toHaveBeenCalledTimes(1);
    expect(on.onNewAnalysis).not.toHaveBeenCalled();
  });

  it('draws New analysis as a labelled button on a desktop, for the system analysis too', () => {
    const on = handlers();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="System analysis"
        systemActions={systemChatActions('system_analysis', on)}
      />,
    );

    const button = el.querySelector<HTMLButtonElement>(
      '[data-slot="chat-header-actions"] button[aria-label="New analysis"]',
    );
    expect(button?.textContent).toBe('New analysis');
    act(() => {
      button!.click();
    });
    expect(on.onNewSystemAnalysis).toHaveBeenCalledTimes(1);
  });

  it('asks before Start over from the phone sheet, and starts over only on the confirm', () => {
    stubPhoneViewport();
    const on = handlers();
    const el = render(
      <ChatHeader
        {...baseProps}
        systemKind="Team builder"
        systemActions={systemChatActions('builder', on)}
      />,
    );

    act(() => {
      el.querySelector<HTMLButtonElement>(
        '[data-slot="chat-header-menu"]',
      )!.click();
    });
    act(() => {
      sheetRow('Start over')!.click();
    });
    expect(on.onStartOver).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Start over?');

    const confirm = [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].filter((button) => button.textContent?.trim() === 'Start over');
    act(() => {
      confirm.at(-1)!.click();
    });
    expect(on.onStartOver).toHaveBeenCalledTimes(1);
  });
});

describe('ChatHeader — the phone header’s waiting count and status line', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the waiting count before the members on a phone', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        waiting={<span data-slot="waiting-node">2</span>}
        members={[
          {
            id: 'lead',
            name: 'Lead',
            colorIndex: 0,
            standing: null,
            lead: false,
            called: false,
          },
        ]}
        onOpenAgents={vi.fn()}
      />,
    );
    const waiting = el.querySelector('[data-slot="waiting-node"]')!;
    const members = el.querySelector('[data-slot="header-members"]')!;

    expect(
      waiting.compareDocumentPosition(members) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('stretches the phone header’s back, members and ⋯ buttons to 40px tall by the shared tight box', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        onBack={vi.fn()}
        onArchive={vi.fn()}
        members={[
          {
            id: 'lead',
            name: 'Lead',
            colorIndex: 0,
            standing: null,
            lead: false,
            called: false,
          },
        ]}
        onOpenAgents={vi.fn()}
      />,
    );
    const reach = PHONE_TOUCH_REACH_TIGHT_CLASS.split(' ');

    for (const selector of [
      '[data-slot="chat-back"]',
      'button[aria-label="Agents"]',
      '[data-slot="chat-header-menu"]',
    ]) {
      const button = el.querySelector<HTMLButtonElement>(selector);
      expect(button, selector).not.toBeNull();
      expect(button!.className.split(/\s+/), selector).toEqual(
        expect.arrayContaining(reach),
      );
    }
  });

  it('draws no waiting count in the desktop header', () => {
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        waiting={<span data-slot="waiting-node">2</span>}
      />,
    );

    expect(el.querySelector('[data-slot="waiting-node"]')).toBeNull();
  });

  it('keeps the phone status line’s state whole and drops the figures it has no room for, each whole', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader
        {...baseProps}
        agentKind="claude"
        workedMs={600_000}
        costUsd={0.42}
      />,
    );
    const line = el.querySelector('[data-slot="chat-header-status-line"]')!;
    for (const token of ['flex-wrap', 'h-[1lh]', 'overflow-hidden']) {
      expect(line.classList).toContain(token);
    }
    const word = line.querySelector('[data-slot="chat-header-status-word"]')!;
    expect(word.classList).toContain('shrink-0');
    expect(word.classList).toContain('truncate');
    const figures = [
      ...line.querySelector('[data-slot="thread-metrics"]')!.children,
    ];
    expect(figures.map((figure) => figure.textContent)).toEqual([
      '· 10m 0s',
      '· $0.42',
    ]);
    for (const figure of figures) {
      expect(figure.classList).toContain('shrink-0');
      expect(figure.classList).toContain('whitespace-nowrap');
    }
  });

  it('gives the phone status line the same short word', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader {...baseProps} status="completed" deciding />,
    );
    const spans = [
      ...el.querySelectorAll('[data-slot="chat-header-status-line"] span'),
    ];

    expect(
      spans
        .find((span) => span.textContent === 'Decide')
        ?.classList.contains('sm:hidden'),
    ).toBe(true);
    expect(
      spans
        .find((span) => span.textContent === 'Needs your decision')
        ?.classList.contains('max-sm:hidden'),
    ).toBe(true);
  });

  it('says its state on the phone status line in the same whole words a desktop reads', () => {
    stubPhoneViewport();
    for (const [status, waits, words] of [
      ['monitoring', { monitors: 1 }, 'On a monitor'],
      ['monitoring', { monitors: 3 }, 'On 3 monitors'],
      ['held', { waitsFor: 'agents' }, 'Waiting for agents'],
      ['held', { commands: 1 }, 'Waiting on a command'],
    ] as const) {
      const el = render(
        <ChatHeader {...baseProps} status={status} waits={waits} />,
      );
      expect(
        el.querySelector('[data-slot="chat-header-status-line"]')!.textContent,
      ).toContain(words);
    }
  });

  it('draws the working glyph on the phone status line from the animated picture, with no CSS animation', () => {
    stubPhoneViewport();
    const el = render(<ChatHeader {...baseProps} />);
    const line = el.querySelector('[data-slot="chat-header-status-line"]')!;

    expect(
      line.querySelector('[data-slot="spinner"].spinner-frames'),
    ).not.toBeNull();
    expect(el.querySelector('.animate-spin')).toBeNull();

    const settled = render(<ChatHeader {...baseProps} status="completed" />);
    expect(settled.querySelector('[data-slot="spinner"]')).toBeNull();
  });

  it('keeps the live word on the phone status line and marks a standing flag with its glyph alone', () => {
    stubPhoneViewport();
    const el = render(
      <ChatHeader {...baseProps} status="monitoring" deciding />,
    );
    const line = el.querySelector('[data-slot="chat-header-status-line"]')!;
    const flag = line.querySelector('[data-slot="chat-header-flag"]')!;

    expect(line.textContent).toContain('On a monitor');
    expect(flag.getAttribute('aria-label')).toBe('Needs your decision');
    expect(flag.textContent).toBe('');
  });
});
