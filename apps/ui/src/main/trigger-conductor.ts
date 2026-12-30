import type { DaemonHandle } from '../shared/contracts';
import { type FireStartDeps, startFire } from './fire-start';
import { daemonPostRead, messageOf } from './task-run-start';

/** A person is waiting for the answer where they wrote. */
const LISTENING_INTERVAL_MS = 5_000;
const IDLE_INTERVAL_MS = 20_000;

/** TWIN: `TRIGGER_START_PREFIX` in `apps/daemon/src/v1/triggers/entity/trigger-message.entity.ts`. */
const TRIGGER_START_PREFIX = 'msg-';

/** Whether a fire's id is that of a chat a message started, rather than a schedule's. */
export function isTriggerStart(fireId: string): boolean {
  return fireId.startsWith(TRIGGER_START_PREFIX);
}

/** TWIN PARSER: `DueTriggerStart` in `apps/daemon/src/v1/triggers/`, read defensively. */
interface DueStart {
  startId: string;
  triggerId: string;
  name: string;
  projectId: string;
  folder: string;
  branch: string;
}

export interface TriggerConductorDeps extends FireStartDeps {
  /** The daemon to talk to, or null while none is running. */
  handle: () => DaemonHandle | null;
  /** Whether a message can still come in, after each read: the daemon stays open while one can. */
  holdDaemon: (held: boolean) => void;
}

/**
 * The tick that starts the chats the owner asked for from outside, such as in
 * Slack. The daemon listens and decides; this only cuts a worktree and posts
 * the start, since git is main's.
 */
export class TriggerConductor {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private ticking = false;
  private listening = false;
  private unreachable = false;

  constructor(private readonly deps: TriggerConductorDeps) {}

  start(): void {
    this.running = true;
    this.wait();
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    const handle = this.deps.handle();
    if (this.ticking || handle === null) {
      return;
    }
    this.ticking = true;
    try {
      const { starts, listening } = await daemonPostRead<{
        starts?: unknown;
        listening?: unknown;
      }>(handle, '/v1/triggers/due', {}, this.deps.fetchTimeoutMs);
      this.unreachable = false;
      this.listening = listening === true;
      this.deps.holdDaemon(this.listening);
      for (const start of Array.isArray(starts)
        ? starts.filter(isDueStart)
        : []) {
        await startFire(this.deps, handle, {
          fireId: start.startId,
          ownerId: start.triggerId,
          projectId: start.projectId,
          folder: start.folder,
          branch: start.branch,
          label: `the chat of message ${start.startId}`,
          route: `/v1/triggers/starts/${encodeURIComponent(start.startId)}`,
          takenCode: 'TRIGGER_START_TAKEN',
        });
      }
    } catch (error) {
      if (!this.unreachable) {
        this.unreachable = true;
        this.deps.log(`messages could not be read: ${messageOf(error)}`);
      }
    } finally {
      this.ticking = false;
    }
  }

  private wait(): void {
    this.timer = setTimeout(
      () => {
        void this.tick().finally(() => {
          if (this.running) {
            this.wait();
          }
        });
      },
      this.listening ? LISTENING_INTERVAL_MS : IDLE_INTERVAL_MS,
    );
    this.timer.unref?.();
  }
}

function isDueStart(value: unknown): value is DueStart {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const start = value as Record<string, unknown>;
  return [
    'startId',
    'triggerId',
    'name',
    'projectId',
    'folder',
    'branch',
  ].every((field) => typeof start[field] === 'string');
}
