interface LogLine {
  text: string;
  times: number;
}

const TRUNCATED = '[logs truncated]';

/** `text`, with how many times it came when that is more than once. */
function counted({ text, times }: LogLine): string {
  return times === 1 ? text : `${text} (×${times})`;
}

/** What one script logged, as `execute` answers it: at most `budget` characters, a line shown once counted once. */
export class ScriptLog {
  private readonly shown: LogLine[] = [];
  private readonly notes = new Map<string, LogLine>();
  /** The script's own line right before, which an equal one is counted in. */
  private last: LogLine | null = null;
  private length = 0;

  constructor(private readonly budget: number) {}

  /**
   * A line the script logged itself. Only one equal to the line right before it
   * is counted instead of repeated: where a line stands may be what it says, as
   * in a file logged line by line.
   */
  write(level: string, text: string): void {
    const line = level === 'log' ? text : `${level}: ${text}`;
    if (this.last?.text === line) {
      this.last.times += 1;
      return;
    }
    this.last = this.add(line);
  }

  /** The note a tool opened its answer with, shown where it first came and counted from then on. */
  note(text: string): void {
    const known = this.notes.get(text);
    if (known !== undefined) {
      known.times += 1;
      return;
    }
    const line = this.add(text);
    this.last = null;
    if (line !== null) {
      this.notes.set(text, line);
    }
  }

  lines(): string[] {
    return this.shown.map(counted);
  }

  private add(text: string): LogLine | null {
    if (this.length > this.budget) {
      return null;
    }
    this.length += text.length;
    const cut = this.length > this.budget;
    const line = { text: cut ? TRUNCATED : text, times: 1 };
    this.shown.push(line);
    return cut ? null : line;
  }
}
