/**
 * Starts on another machine, which wait for its answer and for code to get
 * there. A sweep begins them and goes on, so none holds up the starts after
 * it; one still under way is not begun a second time.
 */
export class StartsThere {
  private readonly underWay = new Set<string>();

  begin(id: string, start: () => Promise<void>): void {
    if (this.underWay.has(id)) {
      return;
    }
    this.underWay.add(id);
    void start().finally(() => {
      this.underWay.delete(id);
    });
  }
}
