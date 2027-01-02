import type { BrowserPickedElement } from '../../shared/contracts';
import type { BrowserTab } from './browser-service';
import { tapWithMouse } from './page-width';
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
    clientWidth: number;
    clientHeight: number;
  };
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
/** Draws nothing and still takes the clicks: a second one must not reach the page while the first is read. */
const UNSEEN_MODE = { mode: 'searchForNode', highlightConfig: {} };
const NO_MODE = { mode: 'none', highlightConfig: {} };

const FRAMES_OF_OTHER_SITES = {
  waitForDebuggerOnStart: false,
  flatten: true,
};

/**
 * Chromium's own element inspector on a tab: it draws the frame round what the
 * pointer is over and takes every mouse event for itself, so the page is
 * neither changed nor told. A frame of another site is a page of its own to
 * Chromium and is inspected through a session of its own.
 */
export class ElementPicker {
  /** The frames of other sites, by debugger session, with the session each stands in. */
  private readonly frames = new Map<
    string,
    { targetId: string; within: string | undefined }
  >();
  private stopped = false;
  private reading = false;

  constructor(
    private readonly tab: BrowserTab,
    private readonly events: PickerEvents,
    private readonly tapsWithMouse: boolean,
  ) {}

  async start(): Promise<void> {
    attachDebugger(this.tab);
    this.page.on('message', this.hear);
    if (this.tapsWithMouse) {
      // A tap made of a mouse press would reach the page past the inspector.
      await tapWithMouse(this.tab, false);
    }
    await this.arm(undefined);
    await this.send('Target.setAutoAttach', {
      autoAttach: true,
      ...FRAMES_OF_OTHER_SITES,
    });
  }

  async stop(): Promise<void> {
    if (this.stopped) {
      return;
    }
    this.stopped = true;
    if (this.tab.view.webContents.isDestroyed()) {
      return;
    }
    this.page.removeListener('message', this.hear);
    await Promise.allSettled([
      ...this.sessions().flatMap((session) => [
        this.send('Overlay.setInspectMode', NO_MODE, session),
        this.send('Overlay.disable', {}, session),
      ]),
      this.send('Target.setAutoAttach', {
        autoAttach: false,
        ...FRAMES_OF_OTHER_SITES,
      }),
      ...(this.tapsWithMouse ? [tapWithMouse(this.tab, true)] : []),
    ]);
    this.frames.clear();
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
    return this.page.sendCommand(method, params, session) as Promise<T>;
  }

  private async arm(session: string | undefined): Promise<void> {
    await this.send('DOM.enable', {}, session);
    await this.send('Overlay.enable', {}, session);
    await this.send('Overlay.setInspectMode', PICK_MODE, session);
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
        this.frames.set(sessionId, {
          targetId: targetInfo.targetId,
          within: from,
        });
        this.arm(sessionId)
          .then(() =>
            this.send(
              'Target.setAutoAttach',
              { autoAttach: true, ...FRAMES_OF_OTHER_SITES },
              sessionId,
            ),
          )
          .catch(() => this.frames.delete(sessionId));
      }
    } else if (method === 'Target.detachedFromTarget') {
      this.frames.delete(String(params.sessionId));
    } else if (method === 'Overlay.inspectNodeRequested') {
      void this.take(Number(params.backendNodeId), from);
    }
  };

  private async take(
    backendNodeId: number,
    session: string | undefined,
  ): Promise<void> {
    if (this.reading || this.stopped) {
      return;
    }
    this.reading = true;
    try {
      await Promise.allSettled(
        this.sessions().flatMap((each) => [
          this.send('Overlay.setInspectMode', UNSEEN_MODE, each),
          this.send('Overlay.hideHighlight', {}, each),
        ]),
      );
      this.events.onPicked(await this.read(backendNodeId, session));
    } catch {
      this.events.onProblem(
        'That element could not be read. Point at it again, or pick one around it.',
      );
    } finally {
      this.reading = false;
      if (!this.stopped) {
        await Promise.allSettled(
          this.sessions().map((each) =>
            this.send('Overlay.setInspectMode', PICK_MODE, each),
          ),
        );
      }
    }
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
      this.send<{
        nodes: { role?: { value?: unknown }; name?: { value?: unknown } }[];
      }>(
        'Accessibility.getPartialAXTree',
        { backendNodeId, fetchRelatives: false },
        session,
      ),
      this.boxOf(backendNodeId, session),
    ]);
    if (result.value === undefined) {
      throw new Error('the page did not describe the element');
    }
    const said = (value: unknown): string =>
      typeof value === 'string' ? value : '';
    return {
      element: pickedElementOf({
        read: result.value,
        role: said(nodes[0]?.role?.value),
        name: said(nodes[0]?.name?.value),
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

  /** The part of the element in view, with a little of the page round it. */
  private async pictureOf(box: Box): Promise<string> {
    const { cssVisualViewport: view } = await this.send<PageMetrics>(
      'Page.getLayoutMetrics',
    );
    const left = Math.max(0, box.x - PICTURE_MARGIN);
    const top = Math.max(0, box.y - PICTURE_MARGIN);
    const right = Math.min(
      view.clientWidth,
      box.x + box.width + PICTURE_MARGIN,
    );
    const bottom = Math.min(
      view.clientHeight,
      box.y + box.height + PICTURE_MARGIN,
    );
    const { data } = await this.send<{ data: string }>(
      'Page.captureScreenshot',
      {
        format: 'png',
        clip: {
          x: left + view.pageX,
          y: top + view.pageY,
          width: Math.max(1, right - left),
          height: Math.max(1, bottom - top),
          scale: 1,
        },
      },
    );
    return data;
  }
}
