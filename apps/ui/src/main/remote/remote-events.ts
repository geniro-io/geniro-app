import type { DaemonStartPhase } from '../../shared/contracts';
import {
  REMOTE_EVENT_DAEMON_STARTING,
  REMOTE_EVENT_KEPT_WORKTREES,
  REMOTE_EVENT_MACHINES,
} from '../../shared/remote';

/** What an open `REMOTE_ROUTE_EVENTS` stream needs: a frame written, or the stream ended. */
export interface RemoteEventStream {
  write(chunk: string): void;
  end(): void;
}

function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * The pushes paired devices hear over the gateway's event stream. A stream
 * that opens is told the latest start phase at once, so a phone that wakes or
 * reconnects mid-Retry shows the same line, and one that missed the end of a
 * start it saw begin learns how it ended.
 */
export class RemoteEvents {
  private readonly streams = new Map<RemoteEventStream, string>();
  private daemonStart: DaemonStartPhase | null = null;

  daemonStarting(phase: DaemonStartPhase): void {
    this.daemonStart = phase;
    this.tellAll(sseFrame(REMOTE_EVENT_DAEMON_STARTING, { phase }));
  }

  /** A machine, or how one stands, changed; a device reads the list again over the bridge. */
  machinesChanged(): void {
    this.tellAll(sseFrame(REMOTE_EVENT_MACHINES, {}));
  }

  /** A finished card's copy was kept, or a kept one went; a device reads which over the bridge. */
  keptWorktreesChanged(): void {
    this.tellAll(sseFrame(REMOTE_EVENT_KEPT_WORKTREES, {}));
  }

  open(deviceId: string, stream: RemoteEventStream): () => void {
    this.streams.set(stream, deviceId);
    if (this.daemonStart !== null) {
      stream.write(
        sseFrame(REMOTE_EVENT_DAEMON_STARTING, { phase: this.daemonStart }),
      );
    }
    return () => {
      this.streams.delete(stream);
    };
  }

  /** The devices with a stream open now. */
  devices(): Set<string> {
    return new Set(this.streams.values());
  }

  closeDevice(deviceId: string): void {
    for (const [stream, owner] of this.streams) {
      if (owner === deviceId) {
        this.streams.delete(stream);
        stream.end();
      }
    }
  }

  private tellAll(frame: string): void {
    for (const stream of this.streams.keys()) {
      stream.write(frame);
    }
  }
}
