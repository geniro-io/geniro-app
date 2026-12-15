import type { McpListKind } from './mcp-server-lists.store';

interface Kept {
  value: unknown;
  at: number;
}

/** What a command server last listed in a folder, in memory only, so a folder is read again once its list is older than the window. */
export class McpFolderLists {
  private readonly entries = new Map<string, Map<McpListKind, Kept>>();

  remember(
    key: string,
    kind: McpListKind,
    value: unknown,
    windowMs: number,
  ): void {
    const now = Date.now();
    for (const [other, kinds] of this.entries) {
      for (const [one, kept] of kinds) {
        if (now - kept.at >= windowMs) {
          kinds.delete(one);
        }
      }
      if (kinds.size === 0) {
        this.entries.delete(other);
      }
    }
    const kinds = this.entries.get(key) ?? new Map<McpListKind, Kept>();
    kinds.set(kind, { value, at: now });
    this.entries.set(key, kinds);
  }

  /** The kept list, or undefined when none was read within the window. */
  fresh(key: string, kind: McpListKind, windowMs: number): unknown {
    const kept = this.entries.get(key)?.get(kind);
    return kept !== undefined && Date.now() - kept.at < windowMs
      ? kept.value
      : undefined;
  }
}
