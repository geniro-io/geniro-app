import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  LOOPBACK_HOSTS,
  type ReturnAddress,
} from '../../machines/utils/browser-return';

/** Whole or not there: the reader looks again every moment. */
const KEEP_PAGE = `#!/bin/sh
cd "\${0%/*}" && printf '%s' "$1" > page.part && mv page.part page
`;

/** A sign-in's browser is on another computer: the page a CLI opens is kept, for its owner to be sent there. */
export class BrowserElsewhere {
  private readonly folder = mkdtempSync(join(tmpdir(), 'geniro-sign-in-'));
  readonly env: Readonly<Record<string, string>>;

  constructor() {
    const program = join(this.folder, 'open');
    writeFileSync(program, KEEP_PAGE, { mode: 0o700 });
    this.env = { BROWSER: program };
  }

  /** The page the CLI asked a browser for, once it did. */
  page(): string | null {
    try {
      return readFileSync(join(this.folder, 'page'), 'utf8');
    } catch {
      return null;
    }
  }

  dispose(): void {
    rmSync(this.folder, { recursive: true, force: true });
  }
}

/** Where a sign-in page sends the browser back to on its own computer, or null when it sends it nowhere. */
export function returnAddressOf(page: string): ReturnAddress | null {
  const named = URL.canParse(page)
    ? new URL(page).searchParams.get('redirect_uri')
    : null;
  if (named === null || !URL.canParse(named)) {
    return null;
  }
  const { protocol, hostname, port, pathname } = new URL(named);
  const host = LOOPBACK_HOSTS.find((known) => known === hostname);
  return protocol === 'http:' && host !== undefined && port !== ''
    ? { host, port: Number(port), path: pathname }
    : null;
}
