// V8's line alone could be text the daemon printed; the header Node writes next to it could not.
const RAN_OUT =
  /\nFATAL ERROR: (?:[^\n]{1,200} )?Allocation failed - (?:JavaScript heap|process) out of memory\r?\n----- Native stack trace -----\r?\n/;
const TAIL_CHARS = 500;

/** Hears from the daemon's stderr whether V8 ran out of memory, and keeps none of its words. */
export class MemoryFailureListener {
  ranOut = false;
  private tail = '\n';

  hear(chunk: string): void {
    if (this.ranOut) {
      return;
    }
    const heard = this.tail + chunk;
    this.ranOut = RAN_OUT.test(heard);
    this.tail = this.ranOut ? '' : heard.slice(-TAIL_CHARS);
  }
}
