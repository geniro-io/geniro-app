import { Terminal } from '@xterm/headless';

/** Wider than any line the command draws, so no token is folded. */
export const SETUP_TOKEN_SCREEN = { cols: 400, rows: 60 };

const TOKEN = /\bsk-ant-oat\d\d-[A-Za-z0-9_-]{60,}/;

/**
 * Reads what `claude setup-token` draws. It repaints cell by cell and skips
 * the cells that already hold the right letter, so its output with the escapes
 * taken out lacks letters: only a terminal knows what is on the screen.
 */
export class SetupTokenScreen {
  private readonly terminal = new Terminal({
    ...SETUP_TOKEN_SCREEN,
    allowProposedApi: true,
    scrollback: 0,
  });

  write(chunk: string): Promise<void> {
    return new Promise((resolve) => {
      this.terminal.write(chunk, resolve);
    });
  }

  token(): string | null {
    return TOKEN.exec(this.text())?.[0] ?? null;
  }

  text(): string {
    const { active } = this.terminal.buffer;
    return Array.from(
      { length: active.length },
      (_, row) => active.getLine(row)?.translateToString(true) ?? '',
    ).join('\n');
  }

  dispose(): void {
    this.terminal.dispose();
  }
}
