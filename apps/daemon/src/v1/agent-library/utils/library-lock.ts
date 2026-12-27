/** One change of the agent and team files at a time: both are read, checked and written as one library. */
class LibraryLock {
  private last: Promise<unknown> = Promise.resolve();

  run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.last.catch(() => undefined).then(work);
    this.last = next.catch(() => undefined);
    return next;
  }
}

export const libraryLock = new LibraryLock();
