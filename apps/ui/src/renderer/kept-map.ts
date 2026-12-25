import {
  readRunRecords,
  withRunRecord,
  writeRunRecords,
} from './command-center/run-records';

const ENTRIES_KEPT = 30;

/**
 * A Map kept on this device under `key`: what was typed and not taken by the
 * daemon is there again after a reload or a quit. Each write changes its own
 * entry alone, so two tabs do not drop each other's.
 */
export class KeptMap<V> extends Map<string, V> {
  constructor(
    private readonly key: string,
    private readonly isValue: (value: unknown) => value is V,
  ) {
    super();
    for (const [name, value] of Object.entries(readRunRecords(key, isValue))) {
      super.set(name, value);
    }
  }

  override set(name: string, value: V): this {
    writeRunRecords(
      this.key,
      withRunRecord(
        readRunRecords(this.key, this.isValue),
        name,
        value,
        ENTRIES_KEPT,
      ),
    );
    return super.set(name, value);
  }

  override delete(name: string): boolean {
    if (!super.delete(name)) {
      return false;
    }
    const { [name]: _dropped, ...rest } = readRunRecords(
      this.key,
      this.isValue,
    );
    writeRunRecords(this.key, rest);
    return true;
  }
}
