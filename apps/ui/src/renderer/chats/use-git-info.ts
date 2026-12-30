import { useEffect, useMemo, useRef, useState } from 'react';

import type { GitInfo } from '../../shared/contracts';
import type { BannerTone } from '../components/error-banner';
import { useLatestCallback } from '../components/use-latest-callback';
import { reportRendererIssue } from '../debug/report-ui-errors';
import { type FolderHost, THIS_COMPUTER } from '../folder-host';
import { RemoteChannelDeniedError } from '../remote/install-remote-bridge';
import { sameJson } from '../same-json';
import { failureCause, stripFailureOf } from '../strip-failure';

const NOT_A_REPO: GitInfo = {
  isRepo: false,
  branch: null,
  branches: [],
  dirty: false,
  worktrees: [],
  worktreeOf: null,
};

/**
 * The strip for a git action whose call itself failed: amber where the Mac
 * keeps the action to itself, red where something broke.
 */
function failedNotice(err: unknown, action: string): GitNotice {
  return {
    message: stripFailureOf(err, { action }).message,
    tone: failureCause(err).kind === 'refused' ? 'warning' : 'error',
    offerPull: false,
    carryTo: null,
    useFolder: null,
  };
}

/** What the composer's strip should say about git, and how loudly. */
export interface GitNotice {
  message: string;
  tone: BannerTone;
  /**
   * Offer the pull. True only for the uncommitted-work refusal: that is the one
   * state where bringing the branch up to date is both possible and the thing
   * the user was reaching for. A pull button beside "Not a git repository"
   * would be a control that cannot work.
   */
  offerPull: boolean;
  /**
   * The branch a dirty refusal was FOR, offered as "bring my changes along" —
   * the one move that actually reaches it without losing the work. Null for
   * every other notice.
   */
  carryTo: string | null;
  /**
   * The worktree that already holds the branch, when THAT is why the switch was
   * refused — so the strip can offer that folder instead of describing a dead
   * end. Null for every other notice.
   *
   * The offer is the caller's to act on, not this hook's: the folder a run uses
   * is composer state, and a hook over one directory cannot move it.
   */
  useFolder: string | null;
}

/**
 * Git state of `dir` for the composer's branch chip, the guarded switch, and
 * the two ways out of a dirty refusal that keep uncommitted work: pull the
 * current branch, or switch and bring the work along.
 *
 * The chip is absent for a plain folder, so the hook reports `isRepo: false`
 * for a null dir and until `dir`'s own first read answers — a chip that appeared
 * and then vanished would be worse than one that arrives a beat late.
 *
 * Every answer belongs to the folder it was asked about: one that lands after
 * the user moved to another folder says nothing there, neither its branch nor
 * its offers, which would act on the folder now on screen.
 *
 * A switch re-reads the state afterwards on EITHER outcome: on success the
 * branch changed, and on refusal the dirty flag the chip shows is exactly what
 * the user needs to see to understand the refusal. The branch also moves
 * without this app, so it is read again when `shown` turns true and when the
 * user comes back to the window. `host` holds the folder of a chat that works
 * on another machine; the switch and its ways out are for a folder here.
 */
export function useGitInfo(
  dir: string | null,
  shown = true,
  host: FolderHost = THIS_COMPUTER,
): {
  info: GitInfo;
  notice: GitNotice | null;
  switching: boolean;
  pulling: boolean;
  carrying: boolean;
  /** Each of the three answers whether it did what it was pressed for. */
  switchTo: (branch: string) => Promise<boolean>;
  pull: () => Promise<boolean>;
  /** Switch to the refused branch, taking the uncommitted work along. */
  carry: () => Promise<boolean>;
  /** Re-read `dir`; a `target` the user has already left is not read. */
  refresh: (target?: string) => Promise<void>;
  clearError: () => void;
} {
  const [answer, setAnswer] = useState<{ dir: string; info: GitInfo } | null>(
    null,
  );
  const info = answer !== null && answer.dir === dir ? answer.info : NOT_A_REPO;
  const [notice, setNotice] = useState<GitNotice | null>(null);
  const [switching, setSwitching] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [carrying, setCarrying] = useState(false);
  /**
   * The branch a refused switch was FOR, so {@link carry} can reach it and
   * {@link pull} can keep offering it. A ref because both need the value set by
   * the switch that preceded them, and — per the past bug in this file — state
   * just written by one callback is not visible to another read from closure.
   */
  const pendingSwitchTarget = useRef<string | null>(null);
  const dirRef = useRef(dir);
  dirRef.current = dir;
  const reads = useRef(0);
  const readDir = useRef<string | null>(null);

  const refresh = useLatestCallback(async (target?: string): Promise<void> => {
    const at = target ?? dirRef.current;
    if (at === null || at !== dirRef.current) {
      return;
    }
    const mine = ++reads.current;
    try {
      const next = await host.getGitInfo(at);
      if (mine === reads.current && at === dirRef.current) {
        setAnswer((held) =>
          held?.dir === at && sameJson(held.info, next)
            ? held
            : { dir: at, info: next },
        );
      }
    } catch (err) {
      if (err instanceof RemoteChannelDeniedError) {
        return;
      }
      reportRendererIssue("could not read the folder's branch", {
        error: String(err),
      });
    }
  }, []);

  useEffect(() => {
    pendingSwitchTarget.current = null;
    setNotice(null);
  }, [dir]);

  useEffect(() => {
    if (shown || readDir.current !== dir) {
      readDir.current = dir;
      void refresh();
    }
    if (!shown) {
      return;
    }
    const onReturn = (): void => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [dir, shown, host, refresh]);

  const switchTo = useLatestCallback(
    async (branch: string): Promise<boolean> => {
      if (dir === null) {
        return false;
      }
      setSwitching(true);
      setNotice(null);
      try {
        const result = await window.geniro.switchBranch(dir, branch);
        if (dirRef.current !== dir) {
          return result.ok;
        }
        // `?? null` rather than a bare read: this crosses the IPC boundary, so
        // an older main process — one running while the renderer reloads onto
        // new code — answers without the field, and `undefined !== null` would
        // turn every refusal into an offer to open the folder `undefined`.
        const useFolder = result.worktree ?? null;
        if (result.error !== null) {
          // A refusal over uncommitted work is the guard working, not a
          // failure — main tells the two apart so this does not have to guess
          // from the sentence. So is a branch another worktree holds: a guard
          // with a way out. And a switch that went through with something to
          // say about it did not fail either.
          setNotice({
            message: result.error,
            tone:
              result.ok || result.dirty || useFolder !== null
                ? 'warning'
                : 'error',
            offerPull: result.dirty,
            carryTo: result.dirty ? branch : null,
            useFolder,
          });
        }
        // Only a dirty refusal is one the strip's offers can act on —
        // remember the branch it was FOR so "bring changes along" reaches
        // this exact branch.
        pendingSwitchTarget.current = result.dirty ? branch : null;
        return result.ok;
      } catch (err) {
        if (dirRef.current === dir) {
          setNotice(failedNotice(err, `switch to ${branch}`));
        }
        return false;
      } finally {
        await refresh(dir);
        setSwitching(false);
      }
    },
    [dir],
  );

  /**
   * Fast-forward the CURRENT branch, keeping the work.
   *
   * It never retries the refused switch: the pull puts the work back on this
   * branch, so the tree is exactly as dirty afterwards and the guard would
   * refuse again with the very sentence already on the strip — which is how
   * this button once looked like it did nothing at all. The strip instead says
   * what the pull did, and keeps the offer that does reach the picked branch.
   */
  const pull = useLatestCallback(async (): Promise<boolean> => {
    if (dir === null) {
      return false;
    }
    setPulling(true);
    try {
      const result = await window.geniro.pullBranch(dir);
      if (dirRef.current !== dir) {
        return result.ok;
      }
      const carryTo = pendingSwitchTarget.current;
      if (!result.ok) {
        // A failed pull REPLACES the strip with git's own reason, as an error
        // — a refused pull is a genuine dead end for this button, and
        // offering it again would be a control that has just been shown not
        // to work. Bringing the work along is a different move, still open.
        setNotice({
          message: result.error ?? 'git pull failed',
          tone: 'error',
          offerPull: false,
          carryTo,
          useFolder: null,
        });
      } else if (carryTo === null) {
        setNotice(null);
      } else {
        setNotice({
          message: `Pulled ${result.branch ?? 'this branch'} up to date and kept your changes — still not on ${carryTo}`,
          tone: 'warning',
          offerPull: false,
          carryTo,
          useFolder: null,
        });
      }
      return result.ok;
    } catch (err) {
      if (dirRef.current === dir) {
        setNotice(failedNotice(err, 'pull this branch'));
      }
      return false;
    } finally {
      await refresh(dir);
      setPulling(false);
    }
  }, [dir]);

  const carry = useLatestCallback(async (): Promise<boolean> => {
    const target = pendingSwitchTarget.current;
    if (dir === null || target === null) {
      return false;
    }
    setCarrying(true);
    try {
      const result = await window.geniro.carryChangesToBranch(dir, target);
      if (dirRef.current !== dir) {
        return result.ok;
      }
      pendingSwitchTarget.current = null;
      setNotice(
        result.error === null
          ? null
          : {
              message: result.error,
              tone: result.ok ? 'warning' : 'error',
              offerPull: false,
              carryTo: null,
              useFolder: null,
            },
      );
      return result.ok;
    } catch (err) {
      if (dirRef.current === dir) {
        setNotice(failedNotice(err, `switch to ${target}`));
      }
      return false;
    } finally {
      await refresh(dir);
      setCarrying(false);
    }
  }, [dir]);

  const clearError = useLatestCallback(() => {
    // A dismissed notice must not leave a stale target for a later pull to
    // retry against — the user dismissed the guard, not just the sentence.
    pendingSwitchTarget.current = null;
    setNotice(null);
  }, []);

  return useMemo(
    () => ({
      info,
      notice,
      switching,
      pulling,
      carrying,
      switchTo,
      pull,
      carry,
      refresh,
      clearError,
    }),
    [
      info,
      notice,
      switching,
      pulling,
      carrying,
      switchTo,
      pull,
      carry,
      refresh,
      clearError,
    ],
  );
}
