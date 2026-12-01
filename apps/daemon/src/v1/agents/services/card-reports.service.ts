import { Injectable } from '@nestjs/common';

/**
 * What the window that won a card did with it, as its `card_report` says.
 *
 * TWIN PARSER: apps/ui/src/renderer/daemon-client.ts `sendCardReport`
 * writes these keys; `notifications.gateway.ts` reads them.
 */
export interface CardReport {
  runId: string;
  requestId: string;
  outcome: 'saved' | 'not-saved';
  /** The settings revision after the write, for `saved`. */
  revision?: string;
  reason?: string;
}

/** How long a pressed settings card waits for its window's report before it says so. */
export const CARD_REPORT_WAIT_MS = 30_000;
/** How long a report that arrived before its card's write began is kept. */
const EARLY_REPORT_TTL_MS = 60_000;

/**
 * The rendezvous between a card the renderer applies (app settings, which
 * only Electron main writes) and the press's write in the daemon. The window
 * whose verdict ack read `applied` writes, then reports; the write waits
 * for that report. A report can land before the wait begins (the press's
 * write is queued behind the turn's other events), so one is kept a while.
 */
@Injectable()
export class CardReportsService {
  private readonly waiting = new Map<string, (report: CardReport) => void>();
  private readonly early = new Map<
    string,
    { report: CardReport; at: number }
  >();
  private readonly listeners = new Set<(report: CardReport) => void>();

  report(report: CardReport): void {
    for (const listener of this.listeners) {
      listener(report);
    }
    const resolve = this.waiting.get(report.requestId);
    if (resolve !== undefined) {
      this.waiting.delete(report.requestId);
      resolve(report);
      return;
    }
    this.dropStale(Date.now());
    this.early.set(report.requestId, { report, at: Date.now() });
  }

  /** Called with every report as it lands (the settings snapshot adopts its revision). */
  onReport(listener: (report: CardReport) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The report for `requestId`, or null once `timeoutMs` passed without one. */
  waitFor(
    requestId: string,
    timeoutMs: number = CARD_REPORT_WAIT_MS,
  ): Promise<CardReport | null> {
    const kept = this.early.get(requestId);
    if (kept !== undefined) {
      this.early.delete(requestId);
      return Promise.resolve(kept.report);
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.waiting.get(requestId) === settle) {
          this.waiting.delete(requestId);
        }
        resolve(null);
      }, timeoutMs);
      const settle = (report: CardReport): void => {
        clearTimeout(timer);
        resolve(report);
      };
      this.waiting.set(requestId, settle);
    });
  }

  private dropStale(now: number): void {
    for (const [requestId, { at }] of this.early) {
      if (now - at > EARLY_REPORT_TTL_MS) {
        this.early.delete(requestId);
      }
    }
  }
}
