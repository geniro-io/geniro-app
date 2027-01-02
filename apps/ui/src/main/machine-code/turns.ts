/** One action at a time under each name; what another name does is not waited for. */
export class Turns {
  private readonly last = new Map<string, Promise<unknown>>();

  run<T>(name: string, action: () => Promise<T>): Promise<T> {
    const turn = (this.last.get(name) ?? Promise.resolve()).then(action);
    const settled = turn.catch(() => undefined);
    this.last.set(name, settled);
    void settled.then(() => {
      if (this.last.get(name) === settled) {
        this.last.delete(name);
      }
    });
    return turn;
  }
}
