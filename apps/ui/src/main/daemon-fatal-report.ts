import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { writeNoteFile } from './daemon-pidfile';

export const DAEMON_FATAL_LOG_NAME = 'daemon-fatal.log';

const FATAL = /^FATAL ERROR: /;
const OUT_OF_MEMORY =
  /^FATAL ERROR: .*Allocation failed - (?:JavaScript heap|process) out of memory/;
const TECHNICAL = [
  FATAL,
  /^<--- .* --->$/,
  /^----- .* -----$/,
  /^\[\d+:0x[0-9a-f]+\]\s+\d+ ms: /,
  /^\s*\d+: 0x[0-9a-f]+(?: |$)/,
];
const LEAD_LINES = 8;
const REPORT_LINES = 40;
const LINE_CHARS = 300;
const PENDING_CHARS = 4_000;

export class DaemonFatalReport {
  outOfMemory = false;
  private pending = '';
  private readonly lead: string[] = [];
  private readonly lines: string[] = [];

  hear(chunk: string): void {
    const lines = (this.pending + chunk).split('\n');
    this.pending = (lines.pop() ?? '').slice(0, PENDING_CHARS);
    for (const line of lines) {
      this.take(line.trimEnd());
    }
  }

  text(): string | null {
    return this.lines.length === 0 ? null : `${this.lines.join('\n')}\n`;
  }

  private take(line: string): void {
    if (!TECHNICAL.some((pattern) => pattern.test(line))) {
      return;
    }
    this.outOfMemory ||= OUT_OF_MEMORY.test(line);
    // A native frame ends with the path of the library it is in.
    const kept = line.replace(/ \[\/[^\]]*\]$/, '').slice(0, LINE_CHARS);
    if (this.lines.length === 0 && !FATAL.test(line)) {
      this.lead.push(kept);
      this.lead.splice(0, this.lead.length - LEAD_LINES);
      return;
    }
    if (this.lines.length === 0) {
      this.lines.push(...this.lead);
    }
    if (this.lines.length < REPORT_LINES) {
      this.lines.push(kept);
    }
  }
}

/** Replaces the last report, so the file never grows. */
export function writeFatalReport(path: string, report: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeNoteFile(path, report);
}
