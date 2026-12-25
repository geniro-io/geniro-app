import { readRunRecords, writeRunRecords } from './command-center/run-records';

const ENTRIES_KEPT = 30;

/**
 * A Map kept on this device under `key`, so what was typed and not yet taken by
 * the daemon is there again after a reload or a quit; the newest entries stay.
 */
export class KeptMap<V> extends Map<string, V> {
  constructor(
    private readonly key: string,
    isValue: (value: unknown) => value is V,
  ) {
    super();
    for (const [name, value] of Object.entries(readRunRecords(key, isValue))) {
      super.set(name, value);
    }
  }

  override set(name: string, value: V): this {
    super.set(name, value);
    this.write();
    return this;
  }

  override delete(name: string): boolean {
    const had = super.delete(name);
    if (had) {
      this.write();
    }
    return had;
  }

  override clear(): void {
    super.clear();
    this.write();
  }

  private write(): void {
    writeRunRecords(
      this.key,
      Object.fromEntries([...this].slice(-ENTRIES_KEPT)),
    );
  }
}
