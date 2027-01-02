import { Terminal } from '@xterm/headless';

import { lastProgressLine } from '../../../../auth/utils/login-output';
import { CLAUDE_LOGIN_CODE_PROMPT_MARKERS } from '../claude.const';

/** Wider than any line the command draws, so no token is folded. */
export const SETUP_TOKEN_SCREEN = { cols: 400, rows: 60 };

const TOKEN = /\bsk-ant-oat\d\d-[A-Za-z0-9_-]{60,}/;
/** The command then waits for a key nobody is there to press (2.1.354). */
const FAILED = /OAuth error: *(\S.*?) *\n\s*Press Enter to retry/;
const PAGE = /https?:\/\/\S+/;
/** Words, and nothing long enough to be a code or a token. */
const SENTENCE = /^(?!.*\S{40}).*\p{L}{2}\S*\s+\S/u;
const MAX_WORDS_CHARS = 200;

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

  /** Why the sign-in in the browser failed, once the command says so. */
  problem(): string | null {
    return FAILED.exec(this.text())?.[1] ?? null;
  }

  /** The last sentence it drew, or null when it said nothing past its sign-in page. */
  lastWords(): string | null {
    const words = lastProgressLine(
      this.text().split(PAGE).at(-1) ?? '',
      (line) =>
        !SENTENCE.test(line) ||
        CLAUDE_LOGIN_CODE_PROMPT_MARKERS.some((marker) =>
          line.toLowerCase().includes(marker),
        ),
    );
    return words?.slice(0, MAX_WORDS_CHARS) ?? null;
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
