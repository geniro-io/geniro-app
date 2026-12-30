import { OWNER_META } from '../../shared/machines';
import {
  type PairingRefusal,
  REMOTE_CSRF_HEADER,
  REMOTE_ROUTE_PAIR,
  REMOTE_ROUTE_PAIR_DEVICE,
  REMOTE_ROUTE_SESSION,
  type RemoteDevice,
  type RemotePairedState,
  type RemoteSessionState,
} from '../../shared/remote';
import { setTwelveHourClock } from '../clock';
// Under a name of its own: the build adds an import called hostText to this file.
import { hostText as namingHost } from './host-name';

/**
 * Is this browser allowed in?
 *
 * Two calls against the LAN gateway's own routes (`shared/remote.ts` — the
 * gateway is Electron main's second listener, not the daemon, which stays
 * loopback-only). Neither is part of the daemon's generated client: they
 * answer a question the daemon has no opinion on, and a phone asks them
 * before it has any bearer token to authenticate a daemon call with at all.
 */

const UNPAIRED_SESSION: RemoteSessionState = { paired: false, deviceId: null };

/**
 * Whether a PRELOAD put a bridge on `window`, decided once when this module is
 * evaluated and never asked again.
 *
 * Reading `window.geniro` live would be wrong, because the shim's whole job is
 * to define it: `installRemoteBridge()` runs as `startRenderer()`'s first statement,
 * so by the time anything renders the property exists in a browser too and a
 * live check answers "not remote" everywhere. The pairing screen would then
 * never show — the phone would load the app and every bridge call would 401
 * with nothing on screen saying why.
 *
 * Module scope is early enough by construction: this module is part of the
 * static import graph, so it is fully evaluated before ANY top-level statement
 * of the module that imports it. A real preload has run long before that; so
 * has Storybook's stub, which installs before its first import for this same
 * ordering reason.
 */
const HAS_PRELOAD_BRIDGE =
  typeof window !== 'undefined' && window.geniro !== undefined;

/**
 * True when this bundle is running in a plain browser rather than Electron —
 * the ONE predicate the rest of the app asks, so the two runtimes are never
 * told apart by a `window.geniro === undefined` check repeated at call sites,
 * each of which would be subject to the ordering trap above.
 */
export function isRemoteRuntime(): boolean {
  return !HAS_PRELOAD_BRIDGE;
}

const OWNER_SESSION =
  typeof document !== 'undefined' &&
  document.querySelector(`meta[name="${OWNER_META}"]`) !== null;

/**
 * A device paired with a code, held to what a paired phone may do. The window
 * a machine's owner opened over SSH is remote too, but no guest: only what
 * needs this computer's own dialogs or screen is closed to it.
 */
export function isGuestDevice(): boolean {
  return isRemoteRuntime() && !OWNER_SESSION;
}

/**
 * Is this browser already paired?
 *
 * A non-2xx reply and a network failure both answer "not paired" rather than
 * throwing, which suits a caller that only wants this device's id. What
 * decides between the app and the pairing screen is {@link readPairing}.
 */
export async function readSession(): Promise<RemoteSessionState> {
  try {
    const response = await fetch(REMOTE_ROUTE_SESSION, {
      credentials: 'same-origin',
    });
    if (!response.ok) {
      return UNPAIRED_SESSION;
    }
    return (await response.json()) as RemoteSessionState;
  } catch {
    return UNPAIRED_SESSION;
  }
}

const MAC_ANSWER_TIMEOUT_MS = 4_000;

/** Where this page's pairing stands; `unknown` when the gateway gave no clear answer. */
export type PairingAnswer = 'paired' | 'unpaired' | 'unknown';

/**
 * Like {@link readSession}, but only a clear answer counts: a refusal (401 or
 * 403) or `paired: false` is `unpaired`, while no answer, a late one, a 5xx or
 * an unreadable body is `unknown`, so a flaky network never signs a phone out.
 */
export async function readPairing(): Promise<PairingAnswer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MAC_ANSWER_TIMEOUT_MS);
  try {
    const response = await fetch(REMOTE_ROUTE_SESSION, {
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return 'unpaired';
    }
    if (!response.ok) {
      return 'unknown';
    }
    const session = (await response.json()) as Partial<RemoteSessionState>;
    if (session.paired === true) {
      return 'paired';
    }
    return session.paired === false ? 'unpaired' : 'unknown';
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

export async function macAnswers(): Promise<boolean> {
  try {
    await fetch(REMOTE_ROUTE_SESSION, {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(MAC_ANSWER_TIMEOUT_MS),
    });
    return true;
  } catch {
    return false;
  }
}

const PAIRING_TRANSPORT_FAILURE_MESSAGE =
  'Your Mac isn’t answering. Is it on the same Wi-Fi?';

/** What proves the person stands at the Mac: the digits they typed, or the key of the QR code they scanned. */
export type PairingProof = { code: string } | { key: string };

/** Long enough for a slow mobile network through a public link; past it the screen says so and can be used again. */
const PAIRING_ANSWER_TIMEOUT_MS = 15_000;

function postToGateway(route: string, body: unknown): Promise<Response> {
  return fetch(route, {
    method: 'POST',
    signal: AbortSignal.timeout(PAIRING_ANSWER_TIMEOUT_MS),
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      [REMOTE_CSRF_HEADER]: '1',
    },
    body: JSON.stringify(body),
  });
}

/**
 * Try a pairing code, or a scanned key. A success names the paired devices
 * this one may turn out to be, and the Mac's time zone to show them in.
 *
 * A wrong code and a lockout are both told apart only by the SERVER's own
 * wording (`PairingRefusal.message`) — this function never writes that prose
 * itself, since only the gateway knows which refusal this is and how many
 * attempts are left. A transport failure (no reply at all, or one with no
 * readable body) is the one case with no server sentence to relay, so it
 * gets the single generic message above.
 */
export async function submitPairing(
  proof: PairingProof,
): Promise<
  | { ok: true; similar: RemoteDevice[]; timeZone?: string }
  | ({ ok: false } & PairingRefusal)
> {
  try {
    const response = await postToGateway(REMOTE_ROUTE_PAIR, proof);
    if (response.ok) {
      const state = (await response
        .json()
        .catch(() => null)) as Partial<RemotePairedState> | null;
      if (state?.twelveHourClock !== undefined) {
        setTwelveHourClock(state.twelveHourClock);
      }
      return {
        ok: true,
        similar: state?.similar ?? [],
        timeZone: state?.timeZone,
      };
    }
    const body = (await response
      .json()
      .catch(() => null)) as Partial<PairingRefusal> | null;
    return {
      ok: false,
      message: namingHost(body?.message ?? PAIRING_TRANSPORT_FAILURE_MESSAGE),
      retryAfterMs: body?.retryAfterMs,
    };
  } catch {
    return { ok: false, message: PAIRING_TRANSPORT_FAILURE_MESSAGE };
  }
}

/**
 * Say which listed device this one is, or null for a new one. `final` tells a
 * refusal, after which nothing can be picked, from a Mac that did not answer or
 * could not save the answer: there the same pick can be tried again.
 */
export async function answerSameDevice(
  deviceId: string | null,
): Promise<{ ok: true } | { ok: false; final: boolean; message: string }> {
  try {
    const response = await postToGateway(REMOTE_ROUTE_PAIR_DEVICE, {
      deviceId,
    });
    if (response.ok) {
      return { ok: true };
    }
    const body = (await response
      .json()
      .catch(() => null)) as Partial<PairingRefusal> | null;
    return {
      ok: false,
      final: response.status < 500,
      message: namingHost(body?.message ?? 'Your Mac did not take the answer.'),
    };
  } catch {
    return {
      ok: false,
      final: false,
      message: PAIRING_TRANSPORT_FAILURE_MESSAGE,
    };
  }
}
