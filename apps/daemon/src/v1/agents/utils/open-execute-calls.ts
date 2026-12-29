interface OpenExecuteCall {
  id: string;
  code: string | null;
  claimed: boolean;
}

/** A script that ran before its CLI announced the call it came in. */
interface WaitingScript {
  key: string;
  code: string;
  settle: (id: string | null) => void;
}

/**
 * The `execute` calls a caller's CLI has open, each with the code it was sent,
 * so a script that reaches geniro is tied to ITS call. Several can be open at
 * once (claude in its own code mode sends them from one REPL script in the same
 * millisecond), and the newest open call is then another script's.
 */
export class OpenExecuteCalls {
  private readonly byKey = new Map<string, OpenExecuteCall[]>();
  private readonly waiting = new Set<WaitingScript>();

  open(key: string, id: string, input: unknown): void {
    const code =
      typeof input === 'object' &&
      input !== null &&
      typeof (input as { code?: unknown }).code === 'string'
        ? (input as { code: string }).code
        : null;
    this.byKey.set(key, [
      ...(this.byKey.get(key) ?? []),
      { id, code, claimed: false },
    ]);
    for (const script of [...this.waiting]) {
      const claimed = script.key === key ? this.claim(key, script.code) : null;
      if (claimed !== null) {
        script.settle(claimed);
      }
    }
  }

  /** The call {@link claim} finds, now or as it opens within `ms`; null once that passed. */
  claimWithin(key: string, code: string, ms: number): Promise<string | null> {
    const now = this.claim(key, code);
    if (now !== null || ms === 0) {
      return Promise.resolve(now);
    }
    return new Promise((resolve) => {
      const script: WaitingScript = {
        key,
        code,
        settle: (id) => {
          clearTimeout(timer);
          this.waiting.delete(script);
          resolve(id);
        },
      };
      const timer = setTimeout(() => script.settle(null), ms);
      this.waiting.add(script);
    });
  }

  close(key: string, id: string): void {
    const open = this.byKey.get(key);
    if (open !== undefined) {
      this.byKey.set(
        key,
        open.filter((call) => call.id !== id),
      );
    }
  }

  forget(matches: (key: string) => boolean): void {
    for (const key of [...this.byKey.keys()]) {
      if (matches(key)) {
        this.byKey.delete(key);
      }
    }
    for (const script of [...this.waiting]) {
      if (matches(script.key)) {
        script.settle(null);
      }
    }
  }

  /**
   * The oldest unclaimed open call sent this very code, claimed for good; with
   * none, the one unclaimed call when its code is unknown. Null rather than a
   * guess: a script's rows filed under another script's card read as wrong
   * counts on both.
   */
  claim(key: string, code: string): string | null {
    const unclaimed = (this.byKey.get(key) ?? []).filter(
      (call) => !call.claimed,
    );
    const picked =
      unclaimed.find((call) => call.code === code) ??
      (unclaimed.length === 1 && unclaimed[0]!.code === null
        ? unclaimed[0]
        : undefined);
    if (picked === undefined) {
      return null;
    }
    picked.claimed = true;
    return picked.id;
  }
}
