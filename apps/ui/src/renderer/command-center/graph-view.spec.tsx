// @vitest-environment jsdom
import type * as xyflowReactModule from '@xyflow/react';
import type { ReactFlowInstance, ReactFlowProps } from '@xyflow/react';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { blockIdOf } from './block-places';
import type { ContactState } from './contact-edge';
import {
  FIXTURE_NOW,
  FIXTURE_PROJECTS,
  graphThreadsOf,
} from './graph-fixtures';
import type { GraphOpenCard, GraphThread } from './graph-view';
import {
  cardBox,
  graphBlocks,
  GraphView,
  MAX_THREAD_NODES,
  shownThreads,
  wholeFit,
  widthFit,
} from './graph-view';
import { THREAD_CARD_WIDTH, threadCardHeight } from './thread-card';
import { CARD_HEAD_HEIGHT, largestCard } from './thread-card-layer';

const seams = vi.hoisted(() => ({
  setViewport: [] as unknown[][],
  moveStart: null as (() => void) | null,
  flow: null as ReactFlowProps | null,
  flowApi: null as ReactFlowInstance | null,
}));

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof xyflowReactModule>();
  const spied = new WeakMap<object, object>();
  return {
    ...actual,
    ReactFlow: (props: React.ComponentProps<typeof actual.ReactFlow>) => {
      seams.flow = props;
      seams.moveStart =
        props.onMoveStart === undefined
          ? null
          : () => props.onMoveStart?.(null, { x: 0, y: 0, zoom: 1 });
      return <actual.ReactFlow {...props} />;
    },
    useReactFlow: () => {
      const flow = actual.useReactFlow();
      seams.flowApi = flow;
      let wrapped = spied.get(flow);
      if (wrapped === undefined) {
        wrapped = {
          ...flow,
          setViewport: (...args: Parameters<typeof flow.setViewport>) => {
            seams.setViewport.push(args);
            return flow.setViewport(...args);
          },
        };
        spied.set(flow, wrapped);
      }
      return wrapped;
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const MINUTE = 60_000;

const MANAGER = {
  agentLabel: 'Claude',
  model: 'opus',
  status: { state: 'idle', kind: null, text: 'Idle' } as const,
  lastActivityAt: new Date(FIXTURE_NOW - 3 * MINUTE).toISOString(),
};

const settle = async (): Promise<void> => {
  for (let round = 0; round < 40; round += 1) {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
    });
  }
};

describe('shownThreads', () => {
  it('keeps working cards in place while their threads stream, a newer activity moving none of them', () => {
    const [template] = graphThreadsOf(1);
    const working: GraphThread[] = ['a', 'b', 'c'].map((id, index) => ({
      ...template!,
      id,
      createdAt: new Date(FIXTURE_NOW - (30 - index) * MINUTE).toISOString(),
      view: {
        ...template!.view,
        attention: 'working',
        lastAt: new Date(FIXTURE_NOW - (3 - index) * MINUTE).toISOString(),
      },
    }));
    const before = shownThreads(working).map((thread) => thread.id);
    expect(before).toEqual(['c', 'b', 'a']);

    const streamed = working.map((thread) =>
      thread.id === 'a'
        ? {
            ...thread,
            view: {
              ...thread.view,
              lastAt: new Date(FIXTURE_NOW).toISOString(),
            },
          }
        : thread,
    );

    expect(shownThreads(streamed).map((thread) => thread.id)).toEqual(before);
  });

  it('draws an open thread in the band it had when its card opened, not the band it has now', () => {
    const threads = graphThreadsOf(30);
    const shownIds = new Set(shownThreads(threads).map((thread) => thread.id));
    const hidden = threads.find((thread) => !shownIds.has(thread.id))!;
    expect(hidden.view.attention).toBe('inactive');
    const band = {
      attention: 'blocked' as const,
      lastAt: new Date(FIXTURE_NOW).toISOString(),
    };

    const shown = shownThreads(threads, new Map([[hidden.id, { band }]]));

    expect(shown[0]!.id).toBe(hidden.id);
  });
});

describe('wholeFit', () => {
  it('fits the whole graph, the taller side deciding, centred, never past 1', () => {
    expect(
      wholeFit({ width: 800, height: 1200 }, { width: 1000, height: 632 }),
    ).toEqual({ x: 300, y: 16, zoom: 0.5 });
    expect(
      wholeFit({ width: 400, height: 300 }, { width: 1000, height: 632 }),
    ).toEqual({ x: 300, y: 166, zoom: 1 });
  });
});

describe('widthFit', () => {
  it('shrinks a wide graph to the canvas width, from the top, never under the minimum zoom', () => {
    expect(widthFit({ width: 2000 }, { width: 1016 })).toEqual({
      x: 16,
      y: 16,
      zoom: 0.492,
    });
    expect(widthFit({ width: 40_000 }, { width: 1016 }).zoom).toBe(0.25);
  });

  it('centres a narrow graph at its own size rather than zooming it in', () => {
    expect(widthFit({ width: 400 }, { width: 1000 })).toEqual({
      x: 300,
      y: 16,
      zoom: 1,
    });
  });
});

describe('GraphView', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    stubResizeObserver();
    vi.stubGlobal(
      'DOMMatrixReadOnly',
      class {
        m22 = 1;
      },
    );
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    seams.setViewport.splice(0);
    seams.moveStart = null;
    seams.flow = null;
    seams.flowApi = null;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  async function draw(
    overrides: Partial<React.ComponentProps<typeof GraphView>> = {},
  ): Promise<void> {
    act(() => {
      root.render(
        <GraphView
          manager={MANAGER}
          pendingStarts={0}
          threads={[]}
          contacts={{}}
          pulses={[]}
          now={FIXTURE_NOW}
          narrow={false}
          active
          onOpenInChats={() => undefined}
          onToggleCard={() => undefined}
          openCards={[]}
          onCloseCard={() => undefined}
          onResizeCard={() => undefined}
          positions={{}}
          onPlaceNode={() => undefined}
          blockPlaces={{}}
          onPlaceBlock={() => undefined}
          blockOrders={{}}
          onOrderBlock={() => undefined}
          onResetLayout={() => undefined}
          onFocused={() => undefined}
          renderCardChat={() => null}
          focus={null}
          projects={[]}
          asking={new Map()}
          onAnswer={() => undefined}
          onUnplaceNode={() => undefined}
          {...overrides}
        />,
      );
    });
    await settle();
  }

  const all = (slot: string): HTMLElement[] =>
    Array.from(
      container.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`),
    );

  function threadCard(threadId: string): HTMLElement {
    const card = container.querySelector<HTMLElement>(
      `[data-slot="graph-thread"][data-thread-id="${threadId}"] [data-slot="thread-card"]`,
    );
    if (card === null) {
      throw new Error(`no thread card for ${threadId}`);
    }
    return card;
  }

  function nodeAt(slot: string, id?: string): { x: number; y: number } {
    const inner = container.querySelector<HTMLElement>(
      id === undefined
        ? `[data-slot="${slot}"]`
        : `[data-slot="${slot}"][data-thread-id="${id}"]`,
    )!;
    const wrapper = inner.closest<HTMLElement>('.react-flow__node')!;
    const [, x, y] = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px\)/.exec(
      wrapper.style.transform,
    )!;
    return { x: Number(x), y: Number(y) };
  }

  function nodeY(slot: string, id?: string): number {
    return nodeAt(slot, id).y;
  }

  function dragCardTo(runId: string, position: { x: number; y: number }): void {
    act(() => {
      seams.flow!.onNodesChange!([
        { type: 'position', id: `thread:${runId}`, position, dragging: true },
      ]);
    });
  }

  function dropCard(runId: string): void {
    act(() => {
      seams.flow!.onNodeDragStop!(
        new MouseEvent('mouseup'),
        flowNode(`thread:${runId}`),
        [],
      );
    });
  }

  it('heads the tree with the manager and hangs every project block under it, wires going down', async () => {
    await draw({ threads: graphThreadsOf(4), projects: FIXTURE_PROJECTS });

    expect(all('graph-manager')).toHaveLength(1);
    expect(all('graph-thread')).toHaveLength(4);
    expect(
      all('contact-edge')
        .map((edge) => edge.dataset.edge)
        .sort(),
    ).toEqual(['contact:block:project-billing', 'contact:block:project-cache']);
    const managerY = nodeY('graph-manager');
    for (const id of ['thread-1', 'thread-2', 'thread-3', 'thread-4']) {
      expect(nodeY('graph-thread', id)).toBeGreaterThan(managerY);
    }
  });

  it('gives a node the height its card is drawn at, so a card whose title takes two lines pushes the row under it down', async () => {
    const threads = graphThreadsOf(8);
    const first = threads[0]!.id;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.threadId === first ? 400 : 0;
      },
    );

    await draw({ threads });

    const top = nodeY('graph-thread', first);
    const below = threads
      .map((thread) => nodeY('graph-thread', thread.id))
      .filter((y) => y > top);
    expect(below.length).toBeGreaterThan(0);
    expect(Math.min(...below)).toBeGreaterThanOrEqual(top + 400);
  });

  it('shows on the manager one line of what it runs: its agent, what it does, its threads and the starts waiting', async () => {
    const contacts: Record<string, ContactState> = {
      'thread-2': {
        lastAt: new Date(FIXTURE_NOW - 40 * MINUTE).toISOString(),
        awaitingReply: true,
      },
    };
    await draw({
      threads: graphThreadsOf(5),
      contacts,
      pendingStarts: 2,
      manager: {
        ...MANAGER,
        status: { state: 'working', kind: 'running', text: 'Working' },
      },
    });

    const manager = all('graph-manager')[0]!;
    expect(
      manager.querySelector('[data-slot="graph-manager-state"]')!.textContent,
    ).toBe('Working');
    expect(
      manager.querySelector(
        '[data-slot="graph-manager-state"] [data-slot="spinner"].spinner-frames',
      ),
    ).not.toBeNull();
    expect(manager.className).not.toContain('cc-breathe');
    expect(
      manager.querySelector('[data-slot="graph-manager-line"]')!.textContent,
    ).toBe('Claude · working · 5 threads · 2 starts waiting');
    expect(manager.getAttribute('aria-label')).toBe(
      'Manager, Working: 5 threads, 2 working, 1 awaiting a reply, 2 waiting to start',
    );
  });

  it('shows what a waiting manager waits on, with its glyph and no loader', async () => {
    await draw({
      threads: graphThreadsOf(2),
      manager: {
        ...MANAGER,
        status: { state: 'waiting', kind: 'monitoring', text: 'On 2 monitors' },
      },
    });
    const manager = all('graph-manager')[0]!;
    const chip = manager.querySelector<HTMLElement>(
      '[data-slot="graph-manager-state"]',
    )!;

    expect(chip.textContent).toBe('On 2 monitors');
    expect(chip.dataset.state).toBe('waiting');
    expect(chip.querySelector('[data-status="monitoring"]')).not.toBeNull();
    expect(manager.querySelector('[data-slot="spinner"]')).toBeNull();
    expect(manager.getAttribute('aria-label')).toMatch(
      /^Manager, On 2 monitors: /,
    );
  });

  it('draws at most 24 thread cards, the rest behind a Show N more press inside their own project’s block, with one wire per block and none to the press', async () => {
    const threads = graphThreadsOf(30);
    await draw({ threads, projects: FIXTURE_PROJECTS });

    expect(all('graph-thread')).toHaveLength(MAX_THREAD_NODES);
    const blocks = graphBlocks(
      shownThreads(threads),
      FIXTURE_PROJECTS,
      new Map(),
      new Map(),
      threads,
    );
    const left = blocks.filter((block) => block.footer !== undefined);
    expect(left.length).toBeGreaterThan(0);
    expect(
      left.reduce((sum, block) => sum + block.total - block.threads.length, 0),
    ).toBe(threads.length - MAX_THREAD_NODES);
    expect(nodesOfType('more')).toHaveLength(left.length);
    for (const block of left) {
      const frame = flowNode(block.id);
      const more = flowNode(block.footer!.id);
      expect(more.position.x).toBeGreaterThan(frame.position.x);
      expect(more.position.y + (more.height ?? 0)).toBeLessThan(
        frame.position.y + (frame.height ?? 0),
      );
      expect(more.data).toEqual({
        blockId: block.id,
        hidden: block.total - block.threads.length,
      });
    }
    const edges = seams.flow?.edges ?? [];
    expect(edges.map((edge) => edge.target).sort()).toEqual(
      blocks.map((block) => block.id).sort(),
    );
  });

  it('keeps a block where it stands when Show N more grows it, and moves a block placed beside it out of its way', async () => {
    const base = graphThreadsOf(30);
    const capped = shownThreads(base);
    const hidden = base.filter((thread) => !capped.includes(thread));
    const tiny = new Set([
      capped.at(-1)!.id,
      ...hidden.slice(0, 3).map((t) => t.id),
    ]);
    const threads = base.map((thread) =>
      tiny.has(thread.id) ? { ...thread, projectId: 'project-tiny' } : thread,
    );
    await draw({ threads, projects: FIXTURE_PROJECTS });
    const grownId = blockIdOf({ projectId: 'project-tiny' });
    const more = nodesOfType('more').find(
      (node) => node.data.blockId === grownId,
    )!;
    expect(more.data.hidden).toBe(3);
    const neighbour = nodesOfType('block').find((node) => node.id !== grownId)!;
    const manager = nodesOfType('manager')[0]!;
    const grown = flowNode(grownId);
    const beside = {
      x: grown.position.x + (grown.width ?? 0) + 40 - manager.position.x,
      y: grown.position.y - manager.position.y,
    };
    await draw({
      threads,
      projects: FIXTURE_PROJECTS,
      blockPlaces: { [neighbour.id]: beside },
    });
    const before = flowNode(grownId).position;

    const press = container.querySelector<HTMLElement>(
      `.react-flow__node[data-id="${more.id}"] [data-slot="graph-more"]`,
    )!;
    act(() => press.click());
    await settle();

    const after = flowNode(grownId);
    expect(after.width!).toBeGreaterThan(grown.width!);
    expect(after.position).toEqual(before);
    expect(flowNode(neighbour.id).position.x).toBeGreaterThanOrEqual(
      after.position.x + (after.width ?? 0),
    );
  });

  it('reveals the block of a thread past the cap when the view is asked to focus it', async () => {
    const threads = graphThreadsOf(30);
    await draw({ threads, projects: FIXTURE_PROJECTS });
    const hidden = threads.find(
      (thread) =>
        container.querySelector(
          `[data-slot="graph-thread"][data-thread-id="${thread.id}"]`,
        ) === null,
    )!;

    await draw({
      threads,
      projects: FIXTURE_PROJECTS,
      focus: { runId: hidden.id, seq: 1 },
    });

    expect(
      container.querySelector(
        `[data-slot="graph-thread"][data-thread-id="${hidden.id}"]`,
      ),
    ).not.toBeNull();
  });

  it('turns a thread into its card from its Open chat button and from its title, not by navigating to it', async () => {
    const onOpenInChats = vi.fn();
    const onToggleCard = vi.fn();
    await draw({ threads: graphThreadsOf(3), onOpenInChats, onToggleCard });

    act(() =>
      threadCard('thread-3')
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-head-open-chat"]',
        )!
        .click(),
    );
    act(() =>
      threadCard('thread-3')
        .querySelector<HTMLButtonElement>('[data-slot="thread-card-title"]')!
        .click(),
    );

    expect(onToggleCard).toHaveBeenNthCalledWith(1, 'thread-3');
    expect(onToggleCard).toHaveBeenNthCalledWith(2, 'thread-3');
    expect(onOpenInChats).not.toHaveBeenCalled();
  });

  it('offers Answer only on a thread holding a card for the user, and answers it here rather than opening it', async () => {
    const onAnswer = vi.fn();
    const onOpenInChats = vi.fn();
    const onToggleCard = vi.fn();
    await draw({
      threads: graphThreadsOf(3),
      asking: new Map([['thread-2', 'approval' as const]]),
      onAnswer,
      onOpenInChats,
      onToggleCard,
    });

    expect(
      threadCard('thread-1').querySelector('[data-slot="thread-card-answer"]'),
    ).toBeNull();
    expect(
      threadCard('thread-2').querySelector('[data-slot="thread-card-answer"]')!
        .textContent,
    ).toBe('Review');
    const button = threadCard('thread-2').querySelector<HTMLButtonElement>(
      '[data-slot="thread-card-answer"]',
    )!;
    act(() => button.click());
    expect(onAnswer).toHaveBeenCalledWith('thread-2', button);
    expect(onOpenInChats).not.toHaveBeenCalled();
    expect(onToggleCard).not.toHaveBeenCalled();
  });

  it('keeps every block wire drawn when a reply rebuilds the cards, its state moving from awaiting to lit', async () => {
    const threads = graphThreadsOf(3);
    const sentAt = new Date(FIXTURE_NOW - MINUTE).toISOString();
    await draw({
      threads,
      contacts: { 'thread-1': { lastAt: sentAt, awaitingReply: true } },
    });
    expect(all('contact-edge')).toHaveLength(2);

    await draw({
      threads: threads.map((thread) => ({ ...thread })),
      contacts: {
        'thread-1': {
          lastAt: new Date(FIXTURE_NOW).toISOString(),
          awaitingReply: false,
        },
      },
    });

    expect(all('contact-edge')).toHaveLength(2);
    expect(
      container
        .querySelector('[data-edge="contact:block:project-billing"]')
        ?.getAttribute('data-state'),
    ).toBe('lit');
  });

  it('lays a phone out as one column it scrolls, every project’s cards under its heading in block order', async () => {
    const threads = graphThreadsOf(4);
    await draw({ threads, narrow: true, projects: FIXTURE_PROJECTS });

    const graph = all('command-center-graph')[0]!;
    expect(graph.dataset.layout).toBe('column');
    const ys = graphBlocks(shownThreads(threads), FIXTURE_PROJECTS)
      .flatMap((block) => block.threads)
      .map((thread) => nodeY('graph-thread', thread.id));
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(ys[0]).toBeGreaterThan(nodeY('graph-manager'));
    expect(all('contact-edge')).toHaveLength(0);
  });

  it('frames each project’s cards in the phone column, headed by its name, in its colour, and never movable there', async () => {
    const threads = graphThreadsOf(4);
    await draw({ threads, narrow: true, projects: FIXTURE_PROJECTS });

    expect(all('project-block').map((frame) => frame.dataset.color)).toEqual([
      'blue',
      'purple',
    ]);
    expect(
      all('project-block-header').map((header) => header.textContent),
    ).toEqual([
      expect.stringContaining('QA Billing'),
      expect.stringContaining('QA Cache'),
    ]);
    for (const block of graphBlocks(shownThreads(threads), FIXTURE_PROJECTS)) {
      const frame = flowNode(block.id);
      expect(frame.draggable).toBe(false);
      for (const thread of block.threads) {
        const card = flowNode(`thread:${thread.id}`);
        expect(card.position.y).toBeGreaterThan(frame.position.y);
        expect(card.position.x).toBeGreaterThan(frame.position.x);
        expect(card.position.y + (card.height ?? 0)).toBeLessThan(
          frame.position.y + (frame.height ?? 0),
        );
      }
    }
    expect(
      container.querySelector(
        '[data-slot="project-block-header"].cc-block-handle',
      ),
    ).toBeNull();
  });

  it('draws an open thread as a slot in the graph, with its card over the slot holding the chat renderCardChat gives', async () => {
    await draw({
      threads: graphThreadsOf(3),
      openCards: [openCard('thread-2')],
      renderCardChat: (threadId) => (
        <span data-slot="card-chat">{`chat of ${threadId}`}</span>
      ),
    });

    expect(all('graph-slot').map((slot) => slot.dataset.threadId)).toEqual([
      'thread-2',
    ]);
    expect(
      container.querySelector(
        '[data-slot="graph-thread"][data-thread-id="thread-2"]',
      ),
    ).toBeNull();
    const cards = all('thread-canvas-card');
    expect(cards.map((card) => card.dataset.runId)).toEqual(['thread-2']);
    expect(
      cards[0]!.querySelector('[data-slot="card-chat"]')!.textContent,
    ).toBe('chat of thread-2');
  });

  it('gives the thread the phone shows next a chat of its own, not the last one’s', async () => {
    const CardChat = ({
      threadId,
    }: {
      threadId: string;
    }): React.JSX.Element => {
      const [startedFor] = useState(threadId);
      return <span data-slot="card-chat">{startedFor}</span>;
    };
    const overrides = {
      narrow: true,
      threads: graphThreadsOf(2),
      renderCardChat: (threadId: string) => <CardChat threadId={threadId} />,
    };
    await draw({ ...overrides, openCards: [openCard('thread-1')] });
    await draw({
      ...overrides,
      openCards: [openCard('thread-1'), openCard('thread-2')],
    });

    expect(all('card-chat').map((chat) => chat.textContent)).toEqual([
      'thread-2',
    ]);
  });

  it.each([
    ['on the canvas', false],
    ['on a phone', true],
  ])(
    'says over an open thread’s chat %s where its card’s run works',
    async (_, narrow) => {
      await draw({
        narrow,
        threads: graphThreadsOf(1).map((thread) => ({
          ...thread,
          view: { ...thread.view, workplace: 'checkout' },
        })),
        openCards: [openCard('thread-1')],
      });

      expect(
        all('thread-canvas-card-workplace').map((label) => label.textContent),
      ).toEqual(['Checkout']);
      expect(all('thread-canvas-card-labels')[0]!.classList).toContain(
        'overflow-hidden',
      );
    },
  );

  it.each([
    ['on the canvas', false],
    ['on a phone', true],
  ])(
    'tells on the collapsed cards %s a run in its own worktree from one in the current checkout',
    async (_, narrow) => {
      const [first, second] = graphThreadsOf(2);
      await draw({
        narrow,
        threads: [
          { ...first!, view: { ...first!.view, workplace: 'worktree' } },
          { ...second!, view: { ...second!.view, workplace: 'checkout' } },
        ],
      });

      expect(
        Object.fromEntries(
          [first!, second!].map(({ id }) => [
            id,
            threadCard(id).querySelector('[data-slot="thread-card-workplace"]')
              ?.textContent,
          ]),
        ),
      ).toEqual({ [first!.id]: 'Worktree', [second!.id]: 'Checkout' });
      for (const token of ['flex-wrap', 'h-[18px]', 'overflow-hidden']) {
        expect(
          threadCard(second!.id).querySelector(
            '[data-slot="thread-card-labels"]',
          )?.classList,
        ).toContain(token);
      }
    },
  );

  it('keeps the board card next to the state, so what is left out of one line is the labels after it', async () => {
    const [first] = graphThreadsOf(1);
    await draw({
      threads: [
        {
          ...first!,
          view: {
            ...first!.view,
            workplace: 'checkout',
            agentLabel: 'Claude',
            pullRequest: { number: 7, state: 'open', url: null },
            boardCard: {
              identifier: 'GEN-1',
              title: 'card',
              status: 'in_progress',
            },
          },
        },
      ],
    });

    const slotsIn = (slot: string): (string | undefined)[] =>
      [
        ...threadCard(first!.id).querySelector(`[data-slot="${slot}"]`)!
          .children,
      ].map((chip) => (chip as HTMLElement).dataset.slot);
    expect(slotsIn('thread-card-labels')).toEqual(
      ['state', 'pull-request', 'workplace', 'agent'].map(
        (name) => `thread-card-${name}`,
      ),
    );
    expect(slotsIn('thread-card-state')).toEqual([
      'thread-card-status',
      'thread-card-board-card',
    ]);
  });

  it('cuts the state, never the board card’s key, when a line cannot hold both', async () => {
    const [first] = graphThreadsOf(1);
    const boardCard = (identifier: string | null) => ({
      identifier,
      title: 'A card with a long title of its own',
      status: 'in_progress',
    });
    const chips = async (identifier: string | null) => {
      await draw({
        threads: [
          {
            ...first!,
            view: { ...first!.view, boardCard: boardCard(identifier) },
          },
        ],
      });
      const slot = (name: string) =>
        threadCard(first!.id).querySelector<HTMLElement>(
          `[data-slot="thread-card-${name}"]`,
        )!;
      return {
        status: slot('status'),
        key: slot('board-card'),
        keyText: slot('board-card').querySelector('span')!,
      };
    };

    const keyed = await chips('QAEDGE-90211');
    expect(keyed.keyText.textContent).toBe('QAEDGE-90211');
    expect([...keyed.key.classList]).not.toContain('max-w-24');
    expect([...keyed.keyText.classList]).not.toContain('truncate');
    expect([...keyed.status.classList]).toEqual(
      expect.arrayContaining(['min-w-0', 'shrink']),
    );
    expect([...keyed.status.querySelector('span')!.classList]).toContain(
      'truncate',
    );

    const unkeyed = await chips(null);
    expect([...unkeyed.key.classList]).toContain('max-w-24');
    expect([...unkeyed.keyText.classList]).toContain('truncate');
  });

  it('keeps the flow and each open card’s chat mounted while the page is hidden and measures 0×0', async () => {
    const previous = globalThis.ResizeObserver;
    const canvasSizes: ((entries: ResizeObserverEntry[]) => void)[] = [];
    globalThis.ResizeObserver = class {
      private readonly callback: (entries: ResizeObserverEntry[]) => void;

      constructor(callback: (entries: ResizeObserverEntry[]) => void) {
        this.callback = callback;
      }

      observe(target: Element): void {
        if (target.parentElement?.dataset.slot === 'command-center-graph') {
          canvasSizes.push(this.callback);
        }
      }

      unobserve(): void {}

      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
    const mounts: string[] = [];
    function CardChat({ threadId }: { threadId: string }): React.JSX.Element {
      useEffect(() => {
        mounts.push(threadId);
      }, [threadId]);
      return <span data-slot="card-chat">{threadId}</span>;
    }
    const resize = (width: number, height: number): void =>
      act(() => {
        canvasSizes.at(-1)!([
          { contentRect: { width, height } },
        ] as unknown as ResizeObserverEntry[]);
      });
    try {
      await draw({
        threads: graphThreadsOf(3),
        openCards: [openCard('thread-2')],
        renderCardChat: (threadId) => <CardChat threadId={threadId} />,
      });
      expect(mounts).toEqual(['thread-2']);

      resize(0, 0);
      expect(container.querySelector('.react-flow')).not.toBeNull();
      expect(all('card-chat').map((chat) => chat.textContent)).toEqual([
        'thread-2',
      ]);

      resize(1200, 700);
      expect(mounts).toEqual(['thread-2']);
    } finally {
      globalThis.ResizeObserver = previous;
    }
  });

  it('keeps a resized open card, its block and the blocks before it in place, moves only the block after it, and does not refit', async () => {
    await draw({
      threads: graphThreadsOf(3),
      openCards: [openCard('thread-1')],
    });
    const card = flowNode('thread:thread-1').position;
    const billing = flowNode('block:project-billing').position;
    const cache = flowNode('block:project-cache').position;
    expect(cache.y).toBe(billing.y);
    expect(cache.x).toBeGreaterThan(billing.x);
    seams.setViewport.splice(0);

    await draw({
      threads: graphThreadsOf(3),
      openCards: [openCard('thread-1', { width: 700, height: 560 })],
    });

    expect(flowNode('thread:thread-1').position).toEqual(card);
    expect(flowNode('block:project-billing').position).toEqual(billing);
    expect(flowNode('block:project-cache').position).toEqual({
      x: cache.x + 240,
      y: cache.y,
    });
    expect(seams.setViewport).toEqual([]);
  });

  it('hands a focus over after its pan, and the pan is no move the viewer made', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const onViewportMove = vi.fn();
    const onFocused = vi.fn();
    await draw({ threads: graphThreadsOf(3), onViewportMove });

    clock.mockReturnValue(5_000);
    await draw({
      threads: graphThreadsOf(3),
      onViewportMove,
      focus: { runId: 'thread-2', seq: 1 },
      onFocused,
    });
    expect(onFocused).toHaveBeenCalledWith(1);

    act(() => seams.moveStart?.());
    expect(onViewportMove).not.toHaveBeenCalled();

    clock.mockReturnValue(6_000);
    act(() => seams.moveStart?.());
    expect(onViewportMove).toHaveBeenCalledTimes(1);
  });

  it('draws a stored card no bigger than the pane, its slot and its card agreeing on that size', async () => {
    const largest = largestCard({ width: 1200, height: 700 });
    expect(largest.width).toBe(1200 - 32);

    await draw({
      threads: graphThreadsOf(3),
      openCards: [openCard('thread-2', { width: 2000, height: 2000 })],
    });

    const node = container
      .querySelector<HTMLElement>(
        '[data-slot="graph-slot"][data-thread-id="thread-2"]',
      )!
      .closest<HTMLElement>('.react-flow__node')!;
    expect(node.style.width).toBe(`${largest.width}px`);
    expect(node.style.height).toBe(`${CARD_HEAD_HEIGHT + largest.height}px`);
    const card = container.querySelector<HTMLElement>(
      '[data-slot="thread-canvas-card"][data-run-id="thread-2"]',
    )!;
    expect(card.style.width).toBe(`${largest.width}px`);
    expect(card.style.height).toBe(`${CARD_HEAD_HEIGHT + largest.height}px`);
  });

  it('lets no node be dragged on a phone, where the column is the layout', async () => {
    await draw({ threads: graphThreadsOf(3), narrow: true });

    const nodes = seams.flow?.nodes ?? [];
    expect(nodes.length).toBeGreaterThan(1);
    expect(nodes.every((node) => node.draggable === false)).toBe(true);
  });

  it('moves a dragged thread node with the pointer, and on release outside its block places it at the drop, relative to the manager', async () => {
    const onPlaceNode = vi.fn();
    const onUnplaceNode = vi.fn();
    await draw({ threads: graphThreadsOf(3), onPlaceNode, onUnplaceNode });
    const start = flowNode('thread:thread-1').position;
    const to = { x: start.x + 1000, y: start.y };

    act(() => {
      seams.flow!.onNodesChange!([
        {
          type: 'position',
          id: 'thread:thread-1',
          position: to,
          dragging: true,
        },
      ]);
    });
    const during = nodeAt('graph-thread', 'thread-1');
    expect(during.x).toBeCloseTo(to.x, 5);
    expect(during.y).toBeCloseTo(to.y, 5);
    expect(onPlaceNode).not.toHaveBeenCalled();

    act(() => {
      seams.flow!.onNodeDragStop!(
        new MouseEvent('mouseup'),
        flowNode('thread:thread-1'),
        [],
      );
    });
    const manager = nodesOfType('manager')[0]!.position;
    expect(onPlaceNode).toHaveBeenCalledTimes(1);
    expect(onPlaceNode).toHaveBeenCalledWith('thread-1', {
      x: to.x - manager.x,
      y: to.y - manager.y,
    });
    expect(onUnplaceNode).not.toHaveBeenCalled();
  });

  it('takes a card dropped back inside its own block off its pin, and places it nowhere', async () => {
    const onPlaceNode = vi.fn();
    const onUnplaceNode = vi.fn();
    await draw({ threads: graphThreadsOf(4) });
    const home = flowNode('block:project-billing').position;

    await draw({
      threads: graphThreadsOf(4),
      positions: { 'thread-1': { x: 900, y: 600 } },
      onPlaceNode,
      onUnplaceNode,
    });
    const inside = { x: home.x + 16, y: home.y + 40 };
    act(() => {
      seams.flow!.onNodesChange!([
        {
          type: 'position',
          id: 'thread:thread-1',
          position: inside,
          dragging: true,
        },
      ]);
    });
    act(() => {
      seams.flow!.onNodeDragStop!(
        new MouseEvent('mouseup'),
        flowNode('thread:thread-1'),
        [],
      );
    });

    expect(onUnplaceNode).toHaveBeenCalledWith('thread-1');
    expect(onPlaceNode).not.toHaveBeenCalled();
  });

  it('orders a card dropped into its own block after the block’s other card, and places nothing', async () => {
    const onPlaceNode = vi.fn();
    const onUnplaceNode = vi.fn();
    const onOrderBlock = vi.fn();
    await draw({
      threads: graphThreadsOf(4),
      projects: FIXTURE_PROJECTS,
      blockOrders: { 'block:project-billing': ['thread-1', 'thread-3'] },
      onPlaceNode,
      onUnplaceNode,
      onOrderBlock,
    });
    const other = flowNode('thread:thread-3');

    dragCardTo('thread-1', other.position);
    dropCard('thread-1');

    expect(onOrderBlock).toHaveBeenCalledTimes(1);
    expect(onOrderBlock).toHaveBeenCalledWith('block:project-billing', [
      'thread-3',
      'thread-1',
    ]);
    expect(onPlaceNode).not.toHaveBeenCalled();
    expect(onUnplaceNode).not.toHaveBeenCalled();
  });

  it('draws each project block behind its threads, with no pointer of its own but its header, which drags it', async () => {
    await draw({ threads: graphThreadsOf(4), projects: FIXTURE_PROJECTS });

    const blocks = nodesOfType('block');
    expect(blocks.map((node) => node.id)).toEqual([
      'block:project-billing',
      'block:project-cache',
    ]);
    for (const node of blocks) {
      expect(node.zIndex).toBe(-1);
      expect(node.style?.pointerEvents).toBe('none');
      expect(node.draggable).toBe(true);
      expect(node.dragHandle).toBe('.cc-block-handle');
      expect(node.selectable).toBe(false);
    }
    expect(
      all('project-block-header').every((header) =>
        header.classList.contains('cc-block-handle'),
      ),
    ).toBe(true);
    expect(all('project-block').map((frame) => frame.dataset.color)).toEqual([
      'blue',
      'purple',
    ]);
  });

  it('moves a dragged project block with its threads by the same offset, leaves the other block where it stood, and places it on release', async () => {
    const onPlaceBlock = vi.fn();
    await draw({
      threads: graphThreadsOf(4),
      projects: FIXTURE_PROJECTS,
      onPlaceBlock,
    });
    const billing = flowNode('block:project-billing').position;
    const billingThreads = ['thread-1', 'thread-3'];
    const threadsBefore = billingThreads.map((id) =>
      nodeAt('graph-thread', id),
    );
    const cacheBefore = flowNode('block:project-cache').position;
    const cacheThreadBefore = nodeAt('graph-thread', 'thread-2');
    const to = { x: billing.x + 200, y: billing.y + 100 };

    act(() => {
      seams.flow!.onNodesChange!([
        {
          type: 'position',
          id: 'block:project-billing',
          position: to,
          dragging: true,
        },
      ]);
    });

    expect(flowNode('block:project-billing').position.x).toBeCloseTo(to.x, 5);
    expect(flowNode('block:project-billing').position.y).toBeCloseTo(to.y, 5);
    billingThreads.forEach((id, index) => {
      expect(nodeAt('graph-thread', id).x).toBeCloseTo(
        threadsBefore[index]!.x + 200,
        5,
      );
      expect(nodeAt('graph-thread', id).y).toBeCloseTo(
        threadsBefore[index]!.y + 100,
        5,
      );
    });
    expect(flowNode('block:project-cache').position).toEqual(cacheBefore);
    expect(nodeAt('graph-thread', 'thread-2')).toEqual(cacheThreadBefore);
    expect(onPlaceBlock).not.toHaveBeenCalled();

    const manager = nodesOfType('manager')[0]!.position;
    act(() => {
      seams.flow!.onNodeDragStop!(
        new MouseEvent('mouseup'),
        { ...flowNode('block:project-billing'), position: to },
        [],
      );
    });

    expect(onPlaceBlock).toHaveBeenCalledTimes(1);
    expect(onPlaceBlock).toHaveBeenCalledWith('block:project-billing', {
      x: to.x - manager.x,
      y: to.y - manager.y,
    });
  });

  it('moves a dragged project block’s wire with it at once, while the other block’s wire keeps gliding', async () => {
    await draw({ threads: graphThreadsOf(4), projects: FIXTURE_PROJECTS });
    const wire = (id: string): HTMLElement =>
      container.querySelector<HTMLElement>(
        `[data-slot="contact-edge"][data-edge="contact:${id}"]`,
      )!;
    const gliding = (id: string): boolean =>
      !/(^|\s)transition-none(\s|$)/.test(
        wire(id).querySelector('path')!.getAttribute('class')!,
      );
    expect(gliding('block:project-billing')).toBe(true);
    const billing = flowNode('block:project-billing').position;

    act(() => {
      seams.flow!.onNodesChange!([
        {
          type: 'position',
          id: 'block:project-billing',
          position: { x: billing.x + 200, y: billing.y + 100 },
          dragging: true,
        },
      ]);
    });

    expect(wire('block:project-billing').dataset.moving).toBe('true');
    expect(gliding('block:project-billing')).toBe(false);
    expect(wire('block:project-cache').dataset.moving).toBeUndefined();
    expect(gliding('block:project-cache')).toBe(true);
  });

  it('places no block released by its header without having been dragged', async () => {
    const onPlaceBlock = vi.fn();
    await draw({
      threads: graphThreadsOf(4),
      projects: FIXTURE_PROJECTS,
      onPlaceBlock,
    });

    act(() => {
      seams.flow!.onNodeDragStop!(
        new MouseEvent('mouseup'),
        flowNode('block:project-billing'),
        [],
      );
    });

    expect(onPlaceBlock).not.toHaveBeenCalled();
  });

  it('offers Reset layout only while a node keeps a place of its own, and gives the automatic layout back on a click', async () => {
    const onResetLayout = vi.fn();
    const resetButton = () =>
      container.querySelector<HTMLButtonElement>(
        '[data-slot="graph-reset-layout"]',
      );
    await draw({ threads: graphThreadsOf(3), onResetLayout });
    expect(resetButton()).toBeNull();

    await draw({
      threads: graphThreadsOf(3),
      positions: { 'thread-2': { x: 240, y: 360 } },
      onResetLayout,
    });
    expect(resetButton()).not.toBeNull();
    act(() => resetButton()!.click());

    expect(onResetLayout).toHaveBeenCalledTimes(1);
  });

  it('keeps the manager where it stood when a card opens wider than its node, so moved nodes stay put', async () => {
    await draw({
      threads: graphThreadsOf(6),
      positions: { 'thread-5': { x: -300, y: 400 } },
    });
    const manager = nodeAt('graph-manager');
    const moved = nodeAt('graph-thread', 'thread-5');

    await draw({
      threads: graphThreadsOf(6),
      positions: { 'thread-5': { x: -300, y: 400 } },
      openCards: [openCard('thread-2', { width: 900, height: 420 })],
    });

    expect(nodeAt('graph-manager')).toEqual(manager);
    expect(nodeAt('graph-thread', 'thread-5')).toEqual(moved);
  });

  it('keeps a two-finger pan that started on the graph moving the graph over an open card, and leaves a scroll that started on the card to the card', async () => {
    await draw({
      threads: graphThreadsOf(3),
      openCards: [openCard('thread-2')],
    });
    const pane = container.querySelector<HTMLElement>('.react-flow__pane')!;
    const cardBody = container.querySelector<HTMLElement>(
      '[data-slot="thread-canvas-card"][data-run-id="thread-2"]',
    )!;
    const wheel = (
      target: HTMLElement,
      at: number,
    ): { event: WheelEvent; prevented: boolean } => {
      const event = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaX: 12,
        deltaY: 8,
      });
      Object.defineProperty(event, 'timeStamp', { value: at });
      act(() => {
        target.dispatchEvent(event);
      });
      return { event, prevented: event.defaultPrevented };
    };

    wheel(pane, 1_000);
    seams.setViewport.splice(0);
    expect(wheel(cardBody, 1_050).prevented).toBe(true);
    expect(seams.setViewport).toHaveLength(1);

    seams.setViewport.splice(0);
    expect(wheel(cardBody, 2_000).prevented).toBe(false);
    expect(seams.setViewport).toEqual([]);
  });
});

describe('graphBlocks', () => {
  it('sizes an open thread’s box as its card, and every other thread as its node', () => {
    const threads = graphThreadsOf(3);
    const size = { width: 500, height: 300 };
    const open = new Map<string, GraphOpenCard>([
      ['thread-2', openCard('thread-2', size)],
    ]);

    const items = graphBlocks(
      shownThreads(threads, open),
      FIXTURE_PROJECTS,
      open,
    ).flatMap((block) => block.items);

    expect(items.find((box) => box.id === 'thread:thread-2')).toEqual({
      id: 'thread:thread-2',
      ...cardBox(size),
    });
    expect(items.find((box) => box.id === 'thread:thread-1')).toEqual({
      id: 'thread:thread-1',
      width: THREAD_CARD_WIDTH,
      height: threadCardHeight(threads[0]!.view),
    });
  });

  it('stands a block’s threads in the order the user set for it, and the other blocks in theirs', () => {
    const threads = graphThreadsOf(4);
    const shown = shownThreads(threads);
    const automatic = (id: string): string[] =>
      graphBlocks(shown, FIXTURE_PROJECTS)
        .find((block) => block.id === id)!
        .threads.map((thread) => thread.id);
    const billing = [...automatic('block:project-billing')].reverse();

    const blocks = graphBlocks(
      shown,
      FIXTURE_PROJECTS,
      new Map(),
      new Map(),
      threads,
      { 'block:project-billing': billing },
    );

    expect(
      blocks
        .find((block) => block.id === 'block:project-billing')!
        .threads.map((thread) => thread.id),
    ).toEqual(billing);
    expect(
      blocks
        .find((block) => block.id === 'block:project-cache')!
        .threads.map((thread) => thread.id),
    ).toEqual(automatic('block:project-cache'));
  });
});

type FlowNode = NonNullable<ReactFlowProps['nodes']>[number];

function nodesOfType(type: string): FlowNode[] {
  return (seams.flow?.nodes ?? []).filter((node) => node.type === type);
}

function flowNode(id: string): FlowNode {
  const node = (seams.flow?.nodes ?? []).find((step) => step.id === id);
  if (node === undefined) {
    throw new Error(`no flow node ${id}`);
  }
  return node;
}

function openCard(
  runId: string,
  size: { width: number; height: number } = { width: 460, height: 420 },
): GraphOpenCard {
  return {
    runId,
    band: { attention: 'working', lastAt: new Date(FIXTURE_NOW).toISOString() },
    size,
  };
}
