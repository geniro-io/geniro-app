import { webHostOf } from './browser-service';

const CONSOLE_LIMIT = 200;
const CONSOLE_ENTRY_MAX = 1_000;

export interface RemoteObject {
  value?: unknown;
  description?: string;
}

/**
 * One document of a tab, by the script context Chromium gave it. The context
 * dies with its document, so a command sent to it can never reach the next one.
 */
export interface PageDocument {
  readonly contextId: number;
  readonly uniqueId: string;
  readonly frameId: string | null;
  /** The host it belongs to; null when it belongs to none, or not known yet. */
  host: string | null;
  /** Resolves once `host` is as known as it will be. */
  hostAsked: Promise<void>;
}

interface ContextDescription {
  id: number;
  uniqueId: string;
  origin: string;
  auxData?: { frameId?: string; isDefault?: boolean };
}

function describeRemote(object: RemoteObject): string {
  if (typeof object.value === 'string') {
    return object.value;
  }
  if (object.value !== undefined) {
    return JSON.stringify(object.value);
  }
  return object.description ?? '';
}

/** The documents a tab's debugger reports, and what each wrote to the console. */
export class PageDocuments {
  private readonly live = new Map<number, PageDocument>();
  private readonly lines: { document: PageDocument | null; line: string }[] =
    [];

  constructor(
    private readonly send: (
      method: string,
      params: Record<string, unknown>,
    ) => Promise<unknown>,
  ) {}

  hear(method: string, params: Record<string, unknown>): void {
    switch (method) {
      case 'Runtime.executionContextCreated':
        this.add(params.context as ContextDescription);
        break;
      case 'Runtime.executionContextDestroyed':
        this.live.delete(params.executionContextId as number);
        break;
      case 'Runtime.executionContextsCleared':
        this.live.clear();
        break;
      case 'Runtime.consoleAPICalled': {
        const args = (params.args as RemoteObject[] | undefined) ?? [];
        this.remember(
          params.executionContextId,
          `[${String(params.type)}] ${args.map(describeRemote).join(' ')}`,
        );
        break;
      }
      case 'Runtime.exceptionThrown': {
        const details = params.exceptionDetails as
          | {
              text?: string;
              exception?: RemoteObject;
              executionContextId?: number;
            }
          | undefined;
        this.remember(
          details?.executionContextId,
          `[exception] ${details?.exception?.description ?? details?.text ?? 'Uncaught'}`,
        );
        break;
      }
    }
  }

  forget(): void {
    this.live.clear();
  }

  /** The document a frame shows now, or null while it has none that runs scripts. */
  async inFrame(frameId: string): Promise<PageDocument | null> {
    const document = [...this.live.values()].find(
      (candidate) => candidate.frameId === frameId,
    );
    await document?.hostAsked;
    return document ?? null;
  }

  async hostsAsked(): Promise<void> {
    await Promise.all(
      [...this.live.values()].map(({ hostAsked }) => hostAsked),
    );
  }

  /** The console, less what a document `mayRead` refuses wrote. */
  consoleLines(mayRead: (host: string | null) => boolean): {
    shown: string[];
    withheld: number;
  } {
    const shown = this.lines
      .filter(({ document }) => mayRead(document?.host ?? null))
      .map(({ line }) => line);
    return { shown, withheld: this.lines.length - shown.length };
  }

  private add({ id, uniqueId, origin, auxData }: ContextDescription): void {
    const document: PageDocument = {
      contextId: id,
      uniqueId,
      frameId: auxData?.isDefault === true ? (auxData.frameId ?? null) : null,
      host: webHostOf(origin),
      hostAsked: Promise.resolve(),
    };
    this.live.set(id, document);
    if (document.host === null) {
      document.hostAsked = this.askHost(document);
    }
  }

  /** A sandboxed page has no origin to name, but still an address of its own. */
  private async askHost(document: PageDocument): Promise<void> {
    try {
      const { result } = (await this.send('Runtime.evaluate', {
        expression: 'location.href',
        uniqueContextId: document.uniqueId,
        returnByValue: true,
      })) as { result?: RemoteObject };
      document.host =
        typeof result?.value === 'string' ? webHostOf(result.value) : null;
    } catch {
      // It is gone already, so nothing will ever be read from it.
    }
  }

  private remember(contextId: unknown, line: string): void {
    this.lines.push({
      document:
        typeof contextId === 'number'
          ? (this.live.get(contextId) ?? null)
          : null,
      line: line.slice(0, CONSOLE_ENTRY_MAX),
    });
    if (this.lines.length > CONSOLE_LIMIT) {
      this.lines.shift();
    }
  }
}
