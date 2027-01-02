import { nativeImage } from 'electron';

import {
  type BrowserPickedElement,
  PHONE_PAGE_WIDTH,
} from '../../shared/contracts';
import type { BrowserTab } from './browser-service';
import { pictureInTurn, tapWithMouse } from './page-width';
import {
  pickedElementOf,
  READ_ELEMENT,
  type ReadElement,
} from './picked-element';
import { attachDebugger } from './tab-debugger';

export interface PickedFromPage {
  element: BrowserPickedElement;
  /** base64 PNG bytes. */
  data: string;
}

export interface PickerEvents {
  onPicked: (picked: PickedFromPage) => void;
  onProblem: (message: string) => void;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PageMetrics {
  cssVisualViewport: {
    pageX: number;
    pageY: number;
    scale: number;
    zoom: number;
  };
}

export interface Point {
  x: number;
  y: number;
}

/** A frame of another site: a debugger session of its own, inside the session of the page it stands in. */
interface Frame {
  targetId: string;
  within: string | undefined;
  /** Rejects once the frame is gone, with which Chromium drops every command still out to it unanswered. */
  gone: Promise<never>;
  leave: () => void;
}

/** How much of the page round the element its picture shows. */
const PICTURE_MARGIN = 6;

const HIGHLIGHT = {
  showInfo: true,
  showAccessibilityInfo: true,
  contentColor: { r: 51, g: 122, b: 183, a: 0.16 },
  paddingColor: { r: 51, g: 122, b: 183, a: 0.1 },
  borderColor: { r: 51, g: 122, b: 183, a: 1 },
};

const PICK_MODE = { mode: 'searchForNode', highlightConfig: HIGHLIGHT };
/** Draws nothing and still keeps the pointer from the page, while a picture of it is taken. */
const UNSEEN_MODE = { mode: 'searchForNode', highlightConfig: {} };
const NO_MODE = { mode: 'none', highlightConfig: {} };

const PRESSES: ReadonlySet<Electron.MouseInputEvent['type']> = new Set([
  'mouseDown',
  'mouseUp',
  'contextMenu',
]);

/** What an agent's press carries of a pixel, where a mouse gives whole points: by it main tells the two apart. */
const markOf = (): number => 0.2 + Math.random() * 0.2;
/** Chromium keeps a place in single precision. */
const MARK_PRECISION = 0.002;

const carries = (place: number | undefined, mark: number): boolean =>
  place !== undefined &&
  Math.abs(place - Math.floor(place) - mark) < MARK_PRECISION;

const FRAMES_OF_OTHER_SITES = {
  waitForDebuggerOnStart: false,
  flatten: true,
};

/**
 * Chromium's own element inspector on a tab draws the frame round what the
 * pointer is over and keeps its moves from the page. It would hand the page a
 * press that no move came before, so no press gets past main: the element is
 * looked up under the point instead. A frame of another site is a page of its own to
 * Chromium and is inspected through a session of its own.
 *
 * An agent may work in the tab meanwhile. Its press meets the inspector and main
 * like the user's own, so it goes through {@link letAgent}.
 */
export class ElementPicker {
  /** The frames of other sites, by debugger session. */
  private readonly frames = new Map<string, Frame>();
  private stopped = false;
  /** From a click until its element is sent: another click meanwhile is dropped. */
  private taking = false;
  /** The reading of an element under way. */
  private reading: Promise<void> | null = null;
  /** Set while an agent has the page to itself. */
  private agent: { mark: Point; done: PromiseWithResolvers<void> } | null =
    null;

  constructor(
    private readonly tab: BrowserTab,
    private readonly events: PickerEvents,
  ) {}

  private get tapsWithMouse(): boolean {
    return this.tab.pageWidth === PHONE_PAGE_WIDTH;
  }

  private get mode(): typeof PICK_MODE | typeof NO_MODE {
    if (this.agent !== null) {
      return NO_MODE;
    }
    return this.reading === null ? PICK_MODE : UNSEEN_MODE;
  }

  /** Sends everything at once: what a busy page answers late is still followed by what {@link stop} sends. */
  async start(): Promise<void> {
    attachDebugger(this.tab);
    this.page.on('message', this.hear);
    this.tab.view.webContents.on('before-mouse-event', this.press);
    await Promise.all([
      // A tap made of a mouse press is no mouse event, and would reach the page.
      ...(this.tapsWithMouse ? [tapWithMouse(this.tab, false)] : []),
      this.arm(undefined),
    ]);
  }

  async stop(): Promise<void> {
    if (this.stopped) {
      return;
    }
    this.stopped = true;
    this.agent?.done.resolve();
    // Gone with a page that closed itself, though Electron's typings say otherwise.
    const contents = this.tab.view.webContents as
      Electron.WebContents | undefined;
    if (contents === undefined || contents.isDestroyed()) {
      return;
    }
    this.page.removeListener('message', this.hear);
    this.tab.view.webContents.removeListener('before-mouse-event', this.press);
    // The frames' sessions end with the attaching, and their inspectors with them.
    for (const session of [...this.frames.keys()]) {
      this.leave(session);
    }
    await Promise.allSettled([
      this.send('Overlay.setInspectMode', NO_MODE),
      this.send('Overlay.disable'),
      this.send('Target.setAutoAttach', {
        autoAttach: false,
        ...FRAMES_OF_OTHER_SITES,
      }),
      ...(this.tapsWithMouse ? [tapWithMouse(this.tab, true)] : []),
    ]);
  }

  /**
   * Gives an agent the page for a press or a picture, with no frame drawn on it.
   * The user's clicks stay kept from the page, and one made meanwhile is read
   * right after. Presses sent at the point `mark` answers with are the agent's.
   * Ends with `work`, or as `signal` trips.
   */
  async letAgent<T>(
    signal: AbortSignal,
    work: (mark: (at: Point) => Point) => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted();
    const mine = {
      mark: { x: markOf(), y: markOf() },
      done: Promise.withResolvers<void>(),
    };
    const end = (): void => {
      if (this.agent === mine) {
        this.agent = null;
        void this.show();
      }
      mine.done.resolve();
    };
    this.agent = mine;
    signal.addEventListener('abort', end, { once: true });
    try {
      await this.reading;
      await this.show();
      return await work(({ x, y }) => ({
        x: Math.floor(x) + mine.mark.x,
        y: Math.floor(y) + mine.mark.y,
      }));
    } finally {
      signal.removeEventListener('abort', end);
      end();
    }
  }

  /** Brings every inspector to the mode of the moment. */
  private async show(): Promise<void> {
    if (this.stopped) {
      return;
    }
    const { mode } = this;
    await Promise.allSettled(
      this.sessions().flatMap((each) => [
        this.send('Overlay.setInspectMode', mode, each),
        ...(mode === PICK_MODE
          ? []
          : [this.send('Overlay.hideHighlight', {}, each)]),
      ]),
    );
  }

  private leave(session: string): void {
    this.frames.get(session)?.leave();
    this.frames.delete(session);
  }

  private get page(): Electron.Debugger {
    return this.tab.view.webContents.debugger;
  }

  private sessions(): (string | undefined)[] {
    return [undefined, ...this.frames.keys()];
  }

  private send<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    session?: string,
  ): Promise<T> {
    const frame = session === undefined ? undefined : this.frames.get(session);
    const answer = this.page.sendCommand(method, params, session) as Promise<T>;
    return frame === undefined ? answer : Promise.race([answer, frame.gone]);
  }

  private async arm(session: string | undefined): Promise<void> {
    await Promise.all([
      this.send('DOM.enable', {}, session),
      this.send('Overlay.enable', {}, session),
      this.send('Overlay.setInspectMode', this.mode, session),
      this.send(
        'Target.setAutoAttach',
        { autoAttach: true, ...FRAMES_OF_OTHER_SITES },
        session,
      ),
    ]);
  }

  private readonly hear = (
    _event: unknown,
    method: string,
    params: Record<string, unknown>,
    session?: string,
  ): void => {
    const from = session === '' ? undefined : session;
    if (method === 'Target.attachedToTarget') {
      const { sessionId, targetInfo } = params as {
        sessionId: string;
        targetInfo: { targetId: string; type: string };
      };
      if (targetInfo.type === 'iframe') {
        const { promise: gone, reject } = Promise.withResolvers<never>();
        gone.catch(() => undefined);
        this.frames.set(sessionId, {
          targetId: targetInfo.targetId,
          within: from,
          gone,
          leave: () => reject(new Error('the frame is gone')),
        });
        this.arm(sessionId).catch(() => this.leave(sessionId));
      }
    } else if (method === 'Target.detachedFromTarget') {
      this.leave(String(params.sessionId));
    }
  };

  private readonly press = (
    event: Electron.Event,
    mouse: Electron.MouseInputEvent,
  ): void => {
    if (!PRESSES.has(mouse.type) || this.isAgents(mouse)) {
      return;
    }
    event.preventDefault();
    if (mouse.type === 'mouseDown' && mouse.button === 'left') {
      void this.take(this.placeOf(mouse));
    }
  };

  private isAgents({ globalX, globalY }: Electron.MouseInputEvent): boolean {
    return (
      this.agent !== null &&
      carries(globalX, this.agent.mark.x) &&
      carries(globalY, this.agent.mark.y)
    );
  }

  /** Where in the tab's view the press fell: a frame of another site is told its own place alone. */
  private placeOf({ x, y, globalX, globalY }: Electron.MouseInputEvent): Point {
    const host = this.tab.attachedTo;
    if (host === null || globalX === undefined || globalY === undefined) {
      return { x, y };
    }
    const window = host.getContentBounds();
    const view = this.tab.view.getBounds();
    return {
      x: globalX - window.x - view.x,
      y: globalY - window.y - view.y,
    };
  }

  private async take(place: Point): Promise<void> {
    if (this.taking) {
      return;
    }
    this.taking = true;
    while (this.agent !== null && !this.stopped) {
      await this.agent.done.promise;
    }
    if (!this.stopped) {
      this.reading = this.readAt(place);
      await this.reading;
      this.reading = null;
      await this.show();
    }
    this.taking = false;
  }

  private async readAt(place: Point): Promise<void> {
    try {
      const { backendNodeId, session } = await this.nodeAt(place);
      await this.show();
      this.events.onPicked(await this.read(backendNodeId, session));
    } catch {
      this.events.onProblem(
        'That element could not be read. Point at it again, or pick one around it.',
      );
    }
  }

  /** The element under a point of the view, looked for through the frames of other sites. */
  private async nodeAt({
    x,
    y,
  }: Point): Promise<{ backendNodeId: number; session: string | undefined }> {
    const drawn = this.drawnAt(await this.viewOf(undefined));
    let at = { x: x / drawn, y: y / drawn };
    let session: string | undefined;
    for (;;) {
      const view = await this.viewOf(session);
      const { backendNodeId } = await this.send<{ backendNodeId: number }>(
        'DOM.getNodeForLocation',
        { x: Math.floor(at.x + view.pageX), y: Math.floor(at.y + view.pageY) },
        session,
      );
      const { node } = await this.send<{ node: { frameId?: string } }>(
        'DOM.describeNode',
        { backendNodeId },
        session,
      );
      const inside = [...this.frames].find(
        ([, { targetId, within }]) =>
          targetId === node.frameId && within === session,
      )?.[0];
      if (inside === undefined) {
        return { backendNodeId, session };
      }
      const frame = await this.boxIn('content', { backendNodeId }, session);
      at = { x: at.x - frame.x, y: at.y - frame.y };
      session = inside;
    }
  }

  /** How many points of the view one CSS pixel of the page takes. */
  private drawnAt({ scale, zoom }: PageMetrics['cssVisualViewport']): number {
    return (this.tab.viewport?.scale ?? 1) * scale * zoom;
  }

  private async viewOf(
    session: string | undefined,
  ): Promise<PageMetrics['cssVisualViewport']> {
    const { cssVisualViewport } = await this.send<PageMetrics>(
      'Page.getLayoutMetrics',
      {},
      session,
    );
    return cssVisualViewport;
  }

  private async read(
    backendNodeId: number,
    session: string | undefined,
  ): Promise<PickedFromPage> {
    const { object } = await this.send<{ object: { objectId?: string } }>(
      'DOM.resolveNode',
      { backendNodeId },
      session,
    );
    const [{ result }, { nodes }, box] = await Promise.all([
      this.send<{ result: { value?: ReadElement } }>(
        'Runtime.callFunctionOn',
        {
          objectId: object.objectId,
          functionDeclaration: READ_ELEMENT,
          returnByValue: true,
        },
        session,
      ),
      this.send<{ nodes: { role?: { value?: unknown } }[] }>(
        'Accessibility.getPartialAXTree',
        { backendNodeId, fetchRelatives: false },
        session,
      ),
      this.boxOf(backendNodeId, session),
    ]);
    if (result.value === undefined) {
      throw new Error('the page did not describe the element');
    }
    const role = nodes[0]?.role?.value;
    return {
      element: pickedElementOf({
        read: result.value,
        role: typeof role === 'string' ? role : '',
        pageUrl: this.tab.view.webContents.getURL(),
        framed: session !== undefined,
        width: box.width,
        height: box.height,
      }),
      data: await this.pictureOf(box),
    };
  }

  /** Where the element stands in the tab's window, its frame's own place added. */
  private async boxOf(
    backendNodeId: number,
    session: string | undefined,
  ): Promise<Box> {
    const box = await this.boxIn('border', { backendNodeId }, session);
    const frame = session === undefined ? undefined : this.frames.get(session);
    if (frame === undefined) {
      return box;
    }
    const owner = await this.send<{ backendNodeId: number }>(
      'DOM.getFrameOwner',
      { frameId: frame.targetId },
      frame.within,
    );
    const place = await this.boxIn(
      'content',
      { backendNodeId: owner.backendNodeId },
      frame.within,
    );
    return { ...box, x: box.x + place.x, y: box.y + place.y };
  }

  private async boxIn(
    edge: 'border' | 'content',
    node: { backendNodeId: number },
    session: string | undefined,
  ): Promise<Box> {
    const { model } = await this.send<{
      model: Record<'border' | 'content', number[]>;
    }>('DOM.getBoxModel', node, session);
    const quad = model[edge];
    const across = [quad[0]!, quad[2]!, quad[4]!, quad[6]!];
    const down = [quad[1]!, quad[3]!, quad[5]!, quad[7]!];
    const x = Math.min(...across);
    const y = Math.min(...down);
    return {
      x,
      y,
      width: Math.max(...across) - x,
      height: Math.max(...down) - y,
    };
  }

  /**
   * The part of the element in view, with a little of the page round it. Cut
   * here out of a picture of the whole view: to cut it itself Chromium gives the
   * page another size for a moment, and the clicks a frame of another site gets
   * from then on go to the page it stands in.
   */
  private async pictureOf(box: Box): Promise<string> {
    const view = await this.viewOf(undefined);
    const { data } = await pictureInTurn(this.tab, () =>
      this.send<{ data: string }>('Page.captureScreenshot', { format: 'png' }),
    );
    const whole = nativeImage.createFromBuffer(Buffer.from(data, 'base64'));
    const size = whole.getSize();
    const each =
      (size.width / this.tab.view.getBounds().width) * this.drawnAt(view);
    const left = Math.max(0, Math.round((box.x - PICTURE_MARGIN) * each));
    const top = Math.max(0, Math.round((box.y - PICTURE_MARGIN) * each));
    const right = Math.round((box.x + box.width + PICTURE_MARGIN) * each);
    const bottom = Math.round((box.y + box.height + PICTURE_MARGIN) * each);
    const part = {
      x: Math.min(left, size.width - 1),
      y: Math.min(top, size.height - 1),
      width: Math.max(1, Math.min(right, size.width) - left),
      height: Math.max(1, Math.min(bottom, size.height) - top),
    };
    return whole.crop(part).toPNG().toString('base64');
  }
}
