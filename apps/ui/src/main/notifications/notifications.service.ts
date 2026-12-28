import {
  NOTIFICATION_EVENTS,
  type NotificationActivation,
  type NotificationLogState,
  type NotificationRecord,
  type NotificationWithheldReason,
  type RunNotification,
  type Settings,
} from '../../shared/contracts';
import {
  SEARCH_MODEL_FAILED_TITLE,
  SEARCH_MODEL_FAILURE_SENTENCES,
  type SearchModelFailureReason,
} from '../../shared/search-model';
import type { BrowserDownload } from '../browser/browser-sessions';
import { type PresentedWindow, raiseWindow } from '../headless';
import { appNotificationLog, type NotificationLog } from './notification-log';
import { electronNotifier, type Notifier, type PostedBanner } from './notifier';

/**
 * The app's system notifications — one module owning the whole concern in this
 * process: whether a banner is posted at all, what it says, and what happens
 * when the user clicks it.
 *
 * The split across the two processes is deliberate and is the contract:
 *
 * - The **renderer** decides WHEN (`renderer/notifications/`) — it is the only
 *   side that holds the run statuses and knows which chat is on screen.
 * - This decides WHETHER, and does the posting. The setting is read at the
 *   moment of the post, so a flipped switch takes effect on the very next
 *   question instead of whenever a screen last cached its settings. Keeping the
 *   gate in the one place that can post a banner is what makes that true by
 *   construction rather than by every caller remembering.
 *
 * Nothing outside this directory imports a notification API; `ipc.ts` owns one
 * instance and hands it the sender's window, and `index.ts` one for the
 * in-app browser's downloads.
 */

/**
 * How long a test banner waits for the platform to say what became of it, and
 * how often it checks.
 *
 * Bounded because a silent platform is a real outcome and not an error to hang
 * on: macOS answers within a frame or two when it answers at all.
 */
const OUTCOME_WAIT_MS = 2_000;
export const DOWNLOAD_NOTICE_MS = 1_000;
const OUTCOME_POLL_MS = 50;

/** Where a clicked banner leads: a window to raise and a renderer to tell. */
export interface NotificationTarget {
  /** Null when the sender has no window — the banner still reports. */
  window: PresentedWindow | null;
  /** Tell the renderer where the user clicked through to. */
  onActivate(activation: NotificationActivation): void;
}

const SEARCH_MODEL_ACTIVATION: NotificationActivation = {
  kind: 'settings',
  section: 'knowledge',
};

type NotificationSwitches = Pick<
  Settings,
  'notificationsEnabled' | 'notificationEvents'
>;

/** One banner a caller wants on screen. */
interface Banner {
  kind: NotificationRecord['kind'];
  runId: string | null;
  title: string;
  body: string;
  watched?: true;
}

/** A banner that went out: it can be taken back, and the log told so. */
interface SentBanner {
  banner: PostedBanner;
  recordId: number;
}

function eventSwitchedOff(
  kind: Banner['kind'],
  { notificationEvents }: NotificationSwitches,
): boolean {
  const event = NOTIFICATION_EVENTS.find((each) => each === kind);
  return event !== undefined && !notificationEvents[event];
}

export class NotificationService {
  /**
   * What the platform said about the last banner this app posted, or null
   * before it has posted one.
   *
   * Kept because the answer arrives too late to return: `show()` is fire and
   * forget, and macOS reports `show`/`failed` afterwards. It is what lets a
   * user asking "why do I get no notifications?" be told something specific —
   * see {@link testPost}.
   */
  private lastOutcome: { shown: boolean; error: string | null } | null = null;

  /**
   * The RETRACTABLE banner standing for each run — see {@link retract}. One per
   * run: the renderer withdraws a run's banner as soon as the run goes back to
   * work, so a second one is only ever posted after the first is gone.
   */
  private readonly retractable = new Map<string, SentBanner>();

  constructor(
    private readonly readSettings: () => NotificationSwitches,
    private readonly notifier: Notifier = electronNotifier,
    private readonly log: NotificationLog = appNotificationLog,
  ) {}

  /** What Settings → General → Notifications says about the recent ones. */
  readLog(): NotificationLogState {
    return { supported: this.notifier.isSupported(), ...this.log.read() };
  }

  /**
   * Post one notification, unless the user has them, or its event, switched
   * off, or was looking at the very thread it is about.
   *
   * Returns whether a banner was actually posted — which is what the specs pin
   * and what nobody else needs: a suppressed notification is a setting being
   * honoured, not a failure, and there is nothing a caller could do about one
   * the platform refused.
   */
  post(notification: RunNotification, target: NotificationTarget): boolean {
    const activation: NotificationActivation =
      notification.kind === 'plugin'
        ? { kind: 'manager' }
        : notification.scheduleId === undefined
          ? { kind: 'run', runId: notification.runId }
          : { kind: 'schedule', scheduleId: notification.scheduleId };
    return (
      this.show(
        {
          kind: notification.kind,
          runId: notification.runId === '' ? null : notification.runId,
          title: notification.title,
          body: notification.body,
          watched: notification.watched,
        },
        () => this.activate(activation, target),
        notification.retractable ? notification.runId : null,
      ) !== null
    );
  }

  announceDownload(download: BrowserDownload, onReveal: () => void): void {
    const show = (title: string): SentBanner | null =>
      this.show(
        { kind: 'download', runId: null, title, body: download.name },
        onReveal,
        null,
      );
    let running: SentBanner | null = null;
    const slow = setTimeout(() => {
      running = show('Downloading');
    }, DOWNLOAD_NOTICE_MS);
    void download.done.then((state) => {
      clearTimeout(slow);
      if (running !== null) {
        running.banner.close();
        this.log.withdrawn(running.recordId);
      }
      if (state !== 'cancelled') {
        show(state === 'completed' ? 'Downloaded' : 'Download failed');
      }
    });
  }

  /**
   * The banner for a download that failed while Settings → Knowledge and search was not on
   * screen. A click opens that page, not a chat. Gated by the same switch as
   * every other banner.
   */
  postSearchModelFailure(
    reason: SearchModelFailureReason,
    target: NotificationTarget,
  ): boolean {
    return (
      this.show(
        {
          kind: 'search-model',
          runId: null,
          title: SEARCH_MODEL_FAILED_TITLE,
          body: SEARCH_MODEL_FAILURE_SENTENCES[reason],
        },
        () => this.activate(SEARCH_MODEL_ACTIVATION, target),
        null,
      ) !== null
    );
  }

  private withheldReason(asked: Banner): NotificationWithheldReason | null {
    const settings = this.readSettings();
    if (!settings.notificationsEnabled) {
      return 'off';
    }
    if (eventSwitchedOff(asked.kind, settings)) {
      return 'event-off';
    }
    if (asked.watched === true) {
      return 'watching';
    }
    return this.notifier.isSupported() ? null : 'unsupported';
  }

  /** The one path every banner takes: the switches, the platform gate, the post, the log and the withdrawable bookkeeping. */
  private show(
    asked: Banner,
    onClick: () => void,
    retractKey: string | null,
  ): SentBanner | null {
    const { kind, runId, title, body } = asked;
    const reason = this.withheldReason(asked);
    const recordId = this.log.add({
      kind,
      runId,
      title,
      outcome: reason === null ? 'posted' : 'withheld',
      reason,
    });
    if (reason !== null) {
      return null;
    }
    try {
      const banner = this.notifier.post(
        { title, body },
        () => {
          // A clicked banner has left the screen: nothing is left to withdraw.
          if (
            retractKey !== null &&
            this.retractable.get(retractKey)?.recordId === recordId
          ) {
            this.retractable.delete(retractKey);
          }
          onClick();
        },
        (outcome) => {
          this.lastOutcome = outcome;
          this.log.answered(recordId, outcome);
          if (!outcome.shown) {
            // The one failure mode this app could not previously see. Logged
            // AND kept: the log is gone in a packaged Finder launch, and the
            // kept value is what a "send a test notification" control reports
            // back to the user.
            console.error(
              `[ui] the system refused a notification: ${outcome.error ?? 'no reason given'}`,
            );
          }
        },
      );
      const sent = { banner, recordId };
      if (retractKey !== null) {
        this.retractable.set(retractKey, sent);
      }
      return sent;
    } catch (err) {
      this.log.answered(recordId, {
        shown: false,
        error: err instanceof Error ? err.message : String(err),
      });
      // The renderer awaits the IPC call behind this; a throw would surface as
      // a failed request in the middle of a chat, over a banner.
      console.error('[ui] notification failed:', err);
      return null;
    }
  }

  /**
   * Withdraw the retractable banner standing for a run — the renderer's call
   * once a turn that ended with a command still running turns out to have been
   * a wait (the run went back to work). A no-op when there is none: never
   * posted, already clicked, already withdrawn, or posted as final.
   */
  retract(runId: string): void {
    const sent = this.retractable.get(runId);
    if (sent === undefined) {
      return;
    }
    this.retractable.delete(runId);
    this.log.withdrawn(sent.recordId);
    try {
      sent.banner.close();
    } catch (err) {
      // Same reason as `post`: the renderer awaits the IPC call behind this.
      console.error('[ui] withdrawing a notification failed:', err);
    }
  }

  /**
   * Post a banner the USER asked for, and answer what became of it.
   *
   * It exists because every other path here is fire-and-forget by design, which
   * leaves "I get no notifications" undiagnosable from inside the app: the
   * setting can be on, the code can run, and macOS can still present nothing —
   * an app it has never been authorised for, or one silenced in System
   * Settings, fails exactly as quietly as one that worked.
   *
   * It is also the honest way to REQUEST that authorisation. macOS asks the
   * first time an app posts, and consumes that notification to do it, so the
   * first real banner a user should have seen is always spent on the prompt.
   * Spending a deliberate test on it instead means the prompt arrives while
   * they are looking at the switch they just turned on.
   *
   * Waits for the platform's verdict rather than returning at once — with a cap,
   * because a platform that reports neither outcome must not hang the caller.
   */
  async testPost(target: NotificationTarget): Promise<{
    posted: boolean;
    shown: boolean | null;
    reason: string | null;
  }> {
    const test: Banner = {
      kind: 'test',
      runId: null,
      title: 'Geniro',
      body: 'Notifications are working — this is what a finished turn looks like.',
    };
    const withheld = this.withheldReason(test);
    this.lastOutcome = null;
    const posted = this.show(
      test,
      // An empty run id is refused by the activation path's own lookup: the click only raises the window.
      () => this.activate({ kind: 'run', runId: '' }, target),
      null,
    );
    if (posted === null) {
      return {
        posted: false,
        shown: null,
        reason:
          withheld === 'off'
            ? 'notifications are switched off in these settings'
            : withheld === 'unsupported'
              ? 'this machine reports no notification service'
              : 'the banner was refused',
      };
    }
    const verdict = await this.awaitOutcome();
    return {
      posted: true,
      shown: verdict?.shown ?? null,
      reason:
        verdict === null
          ? // Neither event fired. Not called a failure: the banner may well be
            // sitting in Notification Centre, and the one thing that would be
            // wrong here is telling the user it failed when it did not.
            'the system did not report back — check Notification Centre, and System Settings › Notifications › Geniro'
          : verdict.shown
            ? null
            : (verdict.error ??
              'the system refused it — check System Settings › Notifications › Geniro'),
    };
  }

  /** The platform's verdict on the banner just posted, or null if it is mute. */
  private awaitOutcome(): Promise<{
    shown: boolean;
    error: string | null;
  } | null> {
    return new Promise((resolve) => {
      const started = Date.now();
      const poll = setInterval(() => {
        if (this.lastOutcome !== null) {
          clearInterval(poll);
          resolve(this.lastOutcome);
        } else if (Date.now() - started > OUTCOME_WAIT_MS) {
          clearInterval(poll);
          resolve(null);
        }
      }, OUTCOME_POLL_MS);
    });
  }

  /**
   * Bring the app forward and hand the renderer the run to open.
   *
   * Raising the window is done HERE rather than left to the renderer for the
   * obvious reason: a renderer in a hidden window cannot show itself, and a
   * click is most likely to arrive precisely when the window is behind
   * something else or minimized.
   */
  private activate(
    activation: NotificationActivation,
    target: NotificationTarget,
  ): void {
    if (target.window) {
      raiseWindow(target.window);
    }
    // Outside the window guard on purpose: whether the run can still be
    // delivered is the callback's own question, and it is the only side that
    // can answer it. Folding it in here would make a raise-the-window failure
    // silently swallow the run as well.
    target.onActivate(activation);
  }
}
