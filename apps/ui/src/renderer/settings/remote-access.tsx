import { TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { deviceName } from '../../shared/device-name';
import {
  isOldRemoteDevice,
  pairKeyUrl,
  type RemoteAccessState,
} from '../../shared/remote';
import { formatAgo, formatDayAndClock } from '../chats/relative-time';
import { clockOf } from '../clock';
import { ConfirmActionButton } from '../components/confirm-action-button';
import { ConfirmDialog } from '../components/confirm-dialog';
import { CopyButton } from '../components/copy-button';
import { ErrorText } from '../components/error-text';
import { DataState, LoadingState } from '../components/load-state';
import { QrCode } from '../components/qr-code';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import {
  SettingsList,
  SettingsPanel,
  SettingsPanelRow,
} from '../components/settings-panel';
import { ShowAllButton, useShowAll } from '../components/show-all';
import { Button } from '../components/ui/button';
import { Row, RowText } from '../components/ui/row';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Spinner } from '../components/ui/spinner';
import { Switch } from '../components/ui/switch';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError, readableDaemonError } from '../daemon-api';
import { serverName } from '../remote/host-name';
import {
  isGuestDevice,
  isRemoteRuntime,
  readSession,
} from '../remote/remote-session';
import {
  REMOTE_ACCESS_SETTINGS,
  REMOTE_ACCESS_STATE_LINE,
} from './catalog/remote-access';
import { settingRow } from './settings-catalog';
import { useSettingsSave } from './settings-save';

/**
 * How often the page re-reads the gateway while it is on screen.
 *
 * The code rotates, and devices appear, WITHOUT this page doing anything: a
 * phone pairing rotates the code (`Pairing.verify`), a tripped global lockout
 * rotates it, and so does its TTL — and the pairing itself happens on the
 * phone, while this window keeps its focus, so no focus event ever says to
 * look again. A few seconds is the wait between typing the code on the phone
 * and seeing it listed here. The read is a local IPC call answering a small
 * object, so the cadence is cheap.
 */
export const REMOTE_ACCESS_POLL_MS = 5_000;

/**
 * How long after the page was last opened, focused or revealed it keeps
 * polling — which is what bounds the poll.
 *
 * Pairing is something done right after opening this page, so the window
 * covers it with room to spare; a page left open on a focused window for an
 * afternoon does not keep asking. The code's own expiry timer, and the next
 * focus, cover what comes after.
 */
export const REMOTE_ACCESS_POLL_WINDOW_MS = 5 * 60_000;

/**
 * How long past the code's stated expiry the page re-reads.
 *
 * Past it, not at it: main rotates on a READ once `now - issuedAt >= TTL`, so
 * a timer landing a millisecond early would be answered with the expiring
 * code and the same expiry — which re-arms nothing, leaving the page showing a
 * code that stopped working moments later.
 */
const EXPIRY_REREAD_MARGIN_MS = 1_000;
/** How long a paired device waits for the Mac's answer before it counts as lost. */
export const REMOTE_ACCESS_ANSWER_MS = 4_000;
/** Turning it off from a paired device got no answer: it may or may not have reached the Mac. */
const OFF_UNCONFIRMED =
  'Your Mac isn’t answering, so phone access may still be on. Geniro checks again when it answers.';
const ON_AFTER_ALL = 'Your Mac answers again: phone access is on.';
const LINK_ON_MAC = 'Get a link in Geniro on your Mac.';
const DEVICES_SHOWN = 5;
/** Large enough that the key the code carries makes no module smaller than a bare address did. */
const PAIR_QR_SIZE = 168;
const NO_DEVICES: RemoteAccessState['devices'] = [];

type TunnelPress = 'open' | 'close';

/** `call`, or a refusal once the Mac has kept a paired device waiting. */
function answered<T>(call: Promise<T>): Promise<T> {
  return Promise.race([
    call,
    new Promise<never>((_resolve, reject) => {
      setTimeout(
        () => reject(new Error(OFF_UNCONFIRMED)),
        REMOTE_ACCESS_ANSWER_MS,
      );
    }),
  ]);
}

/** The six digits as the screen shows them: "482 913". */
function formatPairingCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** An address without its scheme, as one types it. */
function bareAddress(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** The code to scan at `url`. On the Mac it signs the phone in; a paired device is never sent the key. */
function PairQr({
  url,
  pairingKey,
  label,
}: {
  url: string;
  pairingKey: string | null;
  label: string;
}): React.JSX.Element {
  return (
    <span className="flex shrink-0 justify-center">
      <QrCode
        value={pairingKey === null ? url : pairKeyUrl(url, pairingKey)}
        size={PAIR_QR_SIZE}
        label={label}
      />
    </span>
  );
}

/**
 * The Mac's card for pairing one more device: the code to scan, or the address
 * to open and the number to type, and under them the link outside the Wi-Fi.
 * One code at a time: a camera pointed at two could read the other one.
 */
function PairCard({
  state,
  regenerating,
  onRegenerate,
  children,
}: {
  state: RemoteAccessState;
  regenerating: boolean;
  onRegenerate: () => void;
  /** The rows of the link outside the Wi-Fi. */
  children: React.ReactNode;
}): React.JSX.Element {
  const link = state.tunnel.status === 'open' ? state.tunnel.url : null;
  const [wifiInsteadOf, setWifiInsteadOf] = useState<string | null>(null);
  const viaLink = link !== null && link !== wifiInsteadOf;
  const home = state.hostUrl ?? state.addressUrl;
  const url = viaLink ? link : home;
  const other = viaLink
    ? home
    : state.hostUrl !== null
      ? state.addressUrl
      : null;
  return (
    <SettingsGroup
      title={REMOTE_ACCESS_SETTINGS.pairingCode.label}
      settingId={REMOTE_ACCESS_SETTINGS.pairingCode.id}
      actions={
        link === null ? null : (
          <SegmentedControl
            ariaLabel="Where the phone is"
            options={[
              { id: 'link', label: 'Anywhere' },
              { id: 'wifi', label: 'This Wi-Fi' },
            ]}
            value={viaLink ? 'link' : 'wifi'}
            onSelect={(by) => setWifiInsteadOf(by === 'wifi' ? link : null)}
          />
        )
      }>
      <SettingsPanel>
        <div className="flex items-center gap-[20px] px-[14px] py-[16px] @max-[480px]:flex-col @max-[480px]:items-stretch">
          {url === null ? null : (
            <PairQr
              url={url}
              pairingKey={state.pairingKey}
              label={
                viaLink
                  ? 'Scan to open the link on your phone'
                  : 'Scan to open Geniro on your phone'
              }
            />
          )}
          <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-[14px] p-0">
            <li className="flex min-w-0 flex-col gap-[2px] text-[13px] leading-[20px]">
              <span className="font-medium">
                Point the phone’s camera at the code
              </span>
              <span className="text-[12.5px] text-muted-foreground">
                It signs in the one phone that scans it. No number needed.
              </span>
            </li>
            <li className="flex min-w-0 flex-col gap-[2px] text-[13px] leading-[20px]">
              {url === null ? (
                <span className="text-muted-foreground">
                  Looking for this Mac’s address…
                </span>
              ) : (
                <>
                  <span className="text-muted-foreground">Or open</span>
                  <Row>
                    <span className="type-mono min-w-0 font-medium break-all">
                      {bareAddress(url)}
                    </span>
                    <CopyButton text={url} label="Copy the address" />
                  </Row>
                  {other === null ? null : (
                    <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-[4px] text-[12.5px] text-muted-foreground max-sm:text-[13px]">
                      {viaLink
                        ? 'On the same Wi-Fi? Open'
                        : 'The address does not open? Try'}
                      <span className="flex min-w-0 items-center gap-[4px]">
                        <span className="type-mono break-all max-sm:text-[13px]">
                          {bareAddress(other)}
                        </span>
                        <CopyButton
                          text={other}
                          label="Copy the other address"
                        />
                      </span>
                    </p>
                  )}
                </>
              )}
            </li>
            <li className="flex min-w-0 flex-col gap-[2px] text-[13px] leading-[20px]">
              <span className="text-muted-foreground">
                and type this number there
              </span>
              <Row>
                {state.pairingCode === null ? (
                  <span className="text-muted-foreground">No number yet</span>
                ) : (
                  <span className="font-mono text-[24px] leading-[30px] font-semibold tracking-[0.1em] whitespace-nowrap">
                    {formatPairingCode(state.pairingCode)}
                  </span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-sm:h-touch"
                  title="Replace the code and the number with new ones now."
                  busy={regenerating}
                  onClick={onRegenerate}>
                  New number
                </Button>
              </Row>
              {state.pairingCodeExpiresAt === null ? null : (
                <span className="text-[12.5px] text-muted-foreground">
                  Changes at {clockOf(new Date(state.pairingCodeExpiresAt))}
                </span>
              )}
            </li>
          </ul>
        </div>
        {children}
      </SettingsPanel>
    </SettingsGroup>
  );
}

/** A paired device never sees the number, so it says where the number is and can only replace it. The owner's window of a server is sent it. */
function PairElsewhere({
  state,
  regenerating,
  regenerated,
  onRegenerate,
  children,
}: {
  state: RemoteAccessState;
  regenerating: boolean;
  regenerated: boolean;
  onRegenerate: () => void;
  /** The rows of the link outside the Wi-Fi. */
  children: React.ReactNode;
}): React.JSX.Element {
  const server = serverName();
  const url = state.hostUrl ?? state.addressUrl;
  return (
    <SettingsPanel>
      <SettingsPanelRow
        label="Pair another device"
        settingId={REMOTE_ACCESS_SETTINGS.pairingCode.id}
        description={
          server === null || state.pairingCode === null ? (
            <span data-slot="pairing-code-elsewhere">
              {server !== null
                ? `Run geniro pair on ${server} to see its number.`
                : regenerated
                  ? 'The new number is on your Mac’s screen.'
                  : 'Its number is in Geniro on your Mac.'}
            </span>
          ) : (
            <span className="flex flex-col gap-[2px]">
              <span className="font-mono text-[24px] leading-[30px] font-semibold tracking-[0.1em] whitespace-nowrap text-foreground">
                {formatPairingCode(state.pairingCode)}
              </span>
              Type this number on the new device.
            </span>
          )
        }>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="Replace the number on your Mac with a new one now."
          busy={regenerating}
          onClick={onRegenerate}>
          New number
        </Button>
      </SettingsPanelRow>
      {server !== null || url === null ? null : (
        <RemoteLinkRow label="Its address" url={url} />
      )}
      {server === null &&
      state.hostUrl !== null &&
      state.addressUrl !== null ? (
        <RemoteLinkRow label="If that does not open" url={state.addressUrl} />
      ) : null}
      {children}
    </SettingsPanel>
  );
}

/** One address with its copy button. */
function RemoteLinkRow({
  label,
  url,
  action,
}: {
  label: string;
  url: string;
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <Row
      gap={2}
      className="min-h-[54px] px-[14px] py-[8px] max-sm:min-h-[60px]">
      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <span className="text-[13px] leading-[1.4] font-medium max-sm:text-[15px]">
          {label}
        </span>
        <span className="type-mono break-all text-muted-foreground max-sm:text-[13px]">
          {bareAddress(url)}
        </span>
      </div>
      <CopyButton text={url} label={`Copy: ${label}`} />
      {action}
    </Row>
  );
}

function TunnelWarning({
  slot,
  children,
}: {
  slot: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <p
      data-slot={slot}
      className="m-0 flex items-start gap-[6px] text-[12.5px] text-attention max-sm:text-[13px]">
      <TriangleAlert
        aria-hidden="true"
        className="mt-[2px] size-3.5 shrink-0"
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </p>
  );
}

/**
 * The public address, and the one press that opens or closes it: a PRESS and
 * never a switch geniro flips for itself — see `main/remote/tunnel.ts`. The
 * Mac draws the open link's code and address in the card above this row.
 */
function TunnelRows({
  tunnel,
  remote,
  onOpen,
  onClose,
  pending,
}: {
  tunnel: RemoteAccessState['tunnel'];
  /** A paired device: the Mac refuses it both presses, so it gets neither. */
  remote: boolean;
  onOpen: () => void;
  onClose: () => void;
  pending: TunnelPress | null;
}): React.JSX.Element {
  const open = tunnel.status === 'open';
  const failure = tunnel.status === 'error' ? tunnel.error : null;
  const closing = pending === 'close';
  const connecting =
    !open && (tunnel.status === 'starting' || pending === 'open');
  const pressButton = (
    <Button
      type="button"
      variant={open || connecting ? 'ghost' : 'secondary'}
      size="sm"
      className="shrink-0 max-sm:h-touch"
      busy={closing}
      title={
        connecting
          ? 'Stop connecting and make no link.'
          : open
            ? 'Close the link. It stops working at once.'
            : 'Get a link that opens this Mac’s Geniro from any network.'
      }
      onClick={open || connecting ? onClose : onOpen}>
      {connecting ? <Spinner className="size-3.5 text-current" /> : null}
      {connecting
        ? 'Cancel'
        : open
          ? 'Close the link'
          : failure === null
            ? 'Get a link'
            : 'Try again'}
    </Button>
  );
  return (
    <>
      <SettingsPanelRow
        {...settingRow(REMOTE_ACCESS_SETTINGS.internetAddress)}
        description={
          connecting ? (
            <span
              data-slot="tunnel-detail"
              className="block max-sm:min-h-[2lh]">
              {tunnel.detail ?? 'Getting a link…'}
            </span>
          ) : open ? (
            `Open through ${tunnel.provider ?? 'a tunnel'}${remote ? '. Close it in Geniro on your Mac.' : ', until you close it.'}`
          ) : remote ? (
            LINK_ON_MAC
          ) : (
            'Anyone with the link still needs the number.'
          )
        }>
        {remote ? (
          connecting ? (
            <Spinner className="size-3.5 text-muted-foreground" />
          ) : null
        ) : (
          pressButton
        )}
      </SettingsPanelRow>
      {failure === null ? null : (
        <SettingsPanelRow layout="block">
          <ErrorText className="m-0 text-[12.5px] leading-[1.45] wrap-anywhere whitespace-pre-line max-sm:text-[13px]">
            {failure}
          </ErrorText>
        </SettingsPanelRow>
      )}
      {tunnel.status === 'starting' && tunnel.error !== null ? (
        <SettingsPanelRow layout="block">
          <TunnelWarning slot="tunnel-backup-failed">
            {tunnel.error}
          </TunnelWarning>
        </SettingsPanelRow>
      ) : null}
      {open && (tunnel.detail !== null || tunnel.unchecked) ? (
        <SettingsPanelRow layout="block">
          {tunnel.detail === null ? null : (
            <p
              data-slot="tunnel-note"
              className="m-0 text-[12.5px] leading-[1.45] text-muted-foreground max-sm:text-[13px]">
              {tunnel.detail}
            </p>
          )}
          {tunnel.unchecked ? (
            <TunnelWarning slot="tunnel-unchecked">
              This Mac could not check the link. If it does not open on your
              phone, close it and get a new one.
            </TunnelWarning>
          ) : null}
        </SettingsPanelRow>
      ) : null}
      {remote && open && tunnel.url ? (
        <div className="flex items-center gap-[20px] px-[14px] py-[14px] @max-[480px]:flex-col @max-[480px]:items-stretch">
          <PairQr
            url={tunnel.url}
            pairingKey={null}
            label="Scan to open the link on your phone"
          />
          <div className="flex min-w-0 flex-1 items-center gap-[8px]">
            <span className="type-mono min-w-0 flex-1 font-medium break-all">
              {bareAddress(tunnel.url)}
            </span>
            <CopyButton text={tunnel.url} label="Copy the link" />
          </div>
        </div>
      ) : null}
    </>
  );
}

/** One device that has paired, with a way to take its access away. */
function DeviceRow({
  device,
  here,
  onRevoke,
  revoking,
  revocable,
}: {
  device: RemoteAccessState['devices'][number];
  /** The page is open on this very device. */
  here: boolean;
  onRevoke: (deviceId: string) => void;
  revoking: boolean;
  /** False for the owner's own window as a paired phone sees it: the server refuses that press. */
  revocable: boolean;
}): React.JSX.Element {
  const name = deviceName(device.label);
  return (
    <li
      data-slot="remote-device-row"
      className="flex min-h-[54px] items-center gap-[12px] px-[14px] py-[8px] max-sm:min-h-[60px]">
      <div
        className="flex min-w-0 flex-1 flex-col gap-[2px]"
        title={device.label}>
        <RowText className="block text-[13px] font-medium max-sm:text-[15px]">
          {name}
        </RowText>
        <RowText className="block text-[12.5px] text-muted-foreground max-sm:text-[13px]">
          {here ? 'This device' : `Used ${formatAgo(device.lastSeenAt)}`}
          {` · ${device.owner === true ? 'owner, over SSH since' : 'paired'} ${formatDayAndClock(device.pairedAt)}`}
        </RowText>
      </div>
      {revocable ? (
        <ConfirmActionButton
          variant="secondary"
          className="shrink-0 max-sm:h-touch"
          aria-label={`Remove ${name}`}
          title={`Take Geniro away from ${name}. It has to pair again to come back.`}
          disabled={revoking}
          subject={device.id}
          question={`Remove ${here ? 'this device' : name}?`}
          description="It loses Geniro at once. To come back it has to pair again."
          confirmLabel="Remove"
          busyLabel="Removing…"
          onConfirm={() => onRevoke(device.id)}>
          Remove
        </ConfirmActionButton>
      ) : null}
    </li>
  );
}

/** Removes every device nobody has used for a week, after showing which. */
function RemoveOldDevices({
  devices,
  onRemove,
}: {
  devices: RemoteAccessState['devices'];
  onRemove: (deviceIds: string[]) => Promise<void>;
}): React.JSX.Element {
  const count = devices.length;
  return (
    <ConfirmActionButton
      variant="ghost"
      title="Remove the devices nobody has used for a week."
      subject={devices.map(({ id }) => id).join()}
      question={`Remove ${count} old ${count === 1 ? 'device' : 'devices'}?`}
      description={
        <>
          <p className="m-0">
            Not used for 7 days or more. To come back, a device has to pair
            again.
          </p>
          <ul
            data-slot="old-devices"
            className="scroll-y-visible m-0 mt-[10px] flex max-h-[220px] list-none flex-col gap-[6px] overflow-y-auto p-0 pr-[12px]">
            {devices.map((device) => (
              <li key={device.id} className="flex items-baseline gap-[12px]">
                <RowText className="flex-1 text-foreground">
                  {deviceName(device.label)}
                </RowText>
                <span className="shrink-0 tabular-nums">
                  {`used ${formatAgo(device.lastSeenAt)}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      }
      confirmLabel="Remove"
      busyLabel="Removing…"
      onConfirm={() => onRemove(devices.map(({ id }) => id))}>
      Remove old…
    </ConfirmActionButton>
  );
}

/**
 * Settings → Phone access — the one screen that shows and controls the LAN
 * gateway (`main/remote/`, see `.claude/rules/network-constraints.md`).
 *
 * It reads its whole picture from ONE call, {@link RemoteAccessState}, and
 * every mutating action (the switch, New code, Revoke) re-reads it rather
 * than patching local state — the state is small, it is shared with a paired
 * PHONE reading the identical shape over the gateway's own bridge, and a
 * hand-folded patch here is a second copy of logic the daemon-analogous main
 * process already has to get right once.
 *
 * It re-reads on its own, too — on focus, on the code's expiry, and on a
 * bounded poll while visible — because the code and the device list change
 * without any press here, and main has no push channel for them. It was
 * fetched only at mount and after this page's own actions, so a phone that
 * paired left the page showing a code that no longer worked and a device list
 * without the phone in it.
 */
export function RemoteAccess({
  remote = isRemoteRuntime(),
  onTurnedOff,
}: {
  /**
   * This page is open on a PAIRED device rather than on the Mac. The gateway
   * never sends such a device the code (`redactRemoteAccessForRemote` in
   * `main/ipc.ts`), so a stolen phone cannot pair more devices — and the page
   * has to say where the code is instead of reading "No code yet".
   */
  remote?: boolean;
  /** Turned off from this paired device, which hears nothing from the Mac after it. */
  onTurnedOff?: () => void;
} = {}): React.JSX.Element {
  const save = useSettingsSave();
  const server = serverName();
  const [state, setState] = useState<RemoteAccessState | null>(null);
  /** Why a press on this page was refused; the next press takes it back. */
  const [error, setError] = useState<string | null>(null);
  /** Why the last read failed; the next answer from the Mac takes it back. */
  const [readError, setReadError] = useState<string | null>(null);
  const shownError = error ?? readError;
  const [regenerating, setRegenerating] = useState(false);
  // A press on a paired device rotates a code that device will never see, so
  // the reply looks exactly like the state before it. Without a line saying it
  // worked, New code reads as a button that does nothing — which is how it
  // was reported.
  const [regeneratedHere, setRegeneratedHere] = useState(false);
  const [revokingIds, setRevokingIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  // The switch flips at once, before the round trip answers — a toggle that
  // waited for `updateSettings` to resolve before moving would read as an
  // unresponsive control on a slow launch.
  const [togglePending, setTogglePending] = useState(false);
  const [askingOff, setAskingOff] = useState(false);
  /** This device turned the access off, which cut it off from the Mac. */
  const [cutOff, setCutOff] = useState(false);
  /** This device asked to turn it off and never heard whether that was done. */
  const [unconfirmed, setUnconfirmed] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    // Re-armed in the effect BODY, not only cleared in the cleanup. React's
    // StrictMode runs mount → cleanup → mount, so a cleanup-only version
    // leaves this false for the rest of the component's life and every later
    // `setState` is skipped — the panel then shows the switch off and
    // disabled no matter what the gateway is actually doing, which is what
    // driving the real app found.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /**
   * Bumped by every press on this page. A READ issued before the latest press
   * is dropped when it lands, so a poll already in flight cannot put back what
   * the press just changed — the optimistic switch flicking back, or the old
   * code over the regenerated one. Reads issued AFTER the press still land,
   * and so does the press's own answer: the gateway computes each reply when
   * it answers, so a later arrival is never an older picture.
   */
  const pressEpochRef = useRef(0);
  const beginPress = (): void => {
    pressEpochRef.current += 1;
    setError(null);
    setReadError(null);
  };

  const refresh = useLatestCallback((): void => {
    const epoch = pressEpochRef.current;
    void window.geniro
      .getRemoteAccess()
      .then((next) => {
        if (mountedRef.current && epoch === pressEpochRef.current) {
          setState(next);
          setReadError(null);
          if (next.enabled) {
            setCutOff(false);
          }
          if (unconfirmed) {
            setUnconfirmed(false);
            setError(next.enabled ? ON_AFTER_ALL : null);
          }
        }
      })
      .catch((err: unknown) => {
        if (cutOff || unconfirmed) {
          return;
        }
        // Said rather than swallowed: with nothing read, the switch sits
        // disabled and the page would give no reason why.
        if (mountedRef.current && epoch === pressEpochRef.current) {
          setReadError(describeDaemonError(err));
        }
      });
  }, []);

  useEffect(refresh, [refresh]);

  // Keep the page current while somebody is looking at it — see
  // `REMOTE_ACCESS_POLL_MS` for what changes behind its back. A focus or a
  // reveal re-reads at once and restarts the bounded window; a hidden window
  // stops the poll outright rather than ticking to no purpose. A tunnel that
  // is connecting is read until it settles, however long that takes, and the
  // window starts over then: pairing follows it.
  const tunnelConnecting = state?.tunnel.status === 'starting';
  const readFailed = readError !== null;
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    let until = 0;
    const visible = (): boolean => document.visibilityState === 'visible';
    const stop = (): void => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = (): void => {
      until = Date.now() + REMOTE_ACCESS_POLL_WINDOW_MS;
      if (timer !== null) {
        return;
      }
      timer = setInterval(() => {
        if (
          !visible() ||
          (Date.now() >= until &&
            !unconfirmed &&
            !readFailed &&
            !tunnelConnecting)
        ) {
          stop();
          return;
        }
        refresh();
      }, REMOTE_ACCESS_POLL_MS);
    };
    const onLook = (): void => {
      if (!visible()) {
        stop();
        return;
      }
      refresh();
      start();
    };
    if (visible()) {
      start();
    }
    window.addEventListener('focus', onLook);
    window.addEventListener('online', onLook);
    document.addEventListener('visibilitychange', onLook);
    return () => {
      stop();
      window.removeEventListener('focus', onLook);
      window.removeEventListener('online', onLook);
      document.removeEventListener('visibilitychange', onLook);
    };
  }, [refresh, tunnelConnecting, unconfirmed, readFailed]);

  // The code's own clock, which outlives the poll's window: re-read just past
  // the stated expiry, when main has minted the next one. Re-armed whenever
  // the expiry moves, which is every time the code does.
  const codeExpiresAt = state?.pairingCodeExpiresAt ?? null;
  useEffect(() => {
    if (codeExpiresAt === null) {
      return;
    }
    const due = Date.parse(codeExpiresAt);
    const timer = setTimeout(
      refresh,
      Math.max(0, due - Date.now() + EXPIRY_REREAD_MARGIN_MS),
    );
    return () => clearTimeout(timer);
  }, [codeExpiresAt, refresh]);

  /**
   * Off from a paired device is off only once the Mac says so: it answers
   * before it closes the connection. A lost answer is asked about once more,
   * and stays unconfirmed while the Mac is silent.
   */
  const writeOffFromDevice = async (): Promise<void> => {
    try {
      await answered(
        window.geniro.updateSettings({ remoteAccessEnabled: false }),
      );
    } catch (err) {
      const now = await answered(window.geniro.getRemoteAccess()).catch(
        () => null,
      );
      if (now === null) {
        setUnconfirmed(true);
        throw new Error(OFF_UNCONFIRMED, { cause: err });
      }
      if (now.enabled) {
        throw err;
      }
    }
  };

  const turn = useLatestCallback(
    (next: boolean): void => {
      beginPress();
      setTogglePending(true);
      setUnconfirmed(false);
      const offFromDevice = remote && !next;
      // Optimistic, on the same reasoning every other switch in this screen's
      // parent follows — the write is a settings patch keyed by ONE field, so
      // a refusal is a genuine surprise rather than the common case.
      if (!offFromDevice) {
        setState((prev) => (prev ? { ...prev, enabled: next } : prev));
      }
      void save
        .track(
          ['remoteAccessEnabled'],
          () =>
            offFromDevice
              ? writeOffFromDevice()
              : window.geniro.updateSettings({ remoteAccessEnabled: next }),
          () => turn(next),
        )
        .then(() => {
          // The GATEWAY takes a moment to bind or tear down its listener, so
          // the freshly-fetched state is what says whether it is actually
          // LISTENING — `enabled` alone would read "on" the instant before a
          // bind failure sets `unavailableReason`.
          if (offFromDevice) {
            onTurnedOff?.();
          }
          if (!mountedRef.current) {
            return;
          }
          if (offFromDevice) {
            pressEpochRef.current += 1;
            setState((prev) => (prev ? { ...prev, enabled: false } : prev));
            setError(null);
            setCutOff(true);
            return;
          }
          refresh();
        })
        .catch((err: unknown) => {
          if (!mountedRef.current) {
            return;
          }
          pressEpochRef.current += 1;
          setState((prev) => (prev ? { ...prev, enabled: !next } : prev));
          setError(describeDaemonError(err));
        })
        .finally(() => {
          if (mountedRef.current) {
            setTogglePending(false);
          }
        });
    },
    [refresh, save],
  );

  const onRegenerate = useLatestCallback((): void => {
    beginPress();
    setRegenerating(true);
    setRegeneratedHere(false);
    void window.geniro
      .regenerateRemotePairingCode()
      .then((next) => {
        if (mountedRef.current) {
          setState(next);
          setRegeneratedHere(true);
        }
      })
      .catch((err: unknown) => {
        if (mountedRef.current) {
          setError(describeDaemonError(err));
        }
      })
      .finally(() => {
        if (mountedRef.current) {
          setRegenerating(false);
        }
      });
  }, []);

  // ONE state for both presses: opening and closing are the same control, and
  // a Cancel replaces the open press it ends.
  const [tunnelPending, setTunnelPending] = useState<TunnelPress | null>(null);
  const runTunnel = useLatestCallback(
    (press: TunnelPress, call: () => Promise<RemoteAccessState>): void => {
      beginPress();
      setTunnelPending(press);
      void call()
        .then((next) => {
          if (mountedRef.current) {
            setState(next);
          }
        })
        .catch((err: unknown) => {
          if (mountedRef.current) {
            setError(describeDaemonError(err));
          }
        })
        .finally(() => {
          if (mountedRef.current) {
            setTunnelPending(null);
          }
        });
    },
    [],
  );

  const onRevoke = useLatestCallback((deviceId: string): void => {
    beginPress();
    setRevokingIds((held) => new Set(held).add(deviceId));
    void window.geniro
      .revokeRemoteDevice(deviceId)
      .then((next) => {
        if (mountedRef.current) {
          setState(next);
        }
      })
      .catch((err: unknown) => {
        if (mountedRef.current) {
          setError(describeDaemonError(err));
        }
      })
      .finally(() => {
        if (mountedRef.current) {
          setRevokingIds((held) => {
            const next = new Set(held);
            next.delete(deviceId);
            return next;
          });
        }
      });
  }, []);

  const onRemoveOld = async (deviceIds: string[]): Promise<void> => {
    beginPress();
    const next = await window.geniro.removeOldRemoteDevices(deviceIds);
    if (mountedRef.current) {
      setState(next);
    }
  };
  const oldDevices = isGuestDevice()
    ? NO_DEVICES
    : (state?.devices ?? NO_DEVICES).filter((device) =>
        isOldRemoteDevice(device),
      );

  const {
    shown: shownDevices,
    expanded: devicesExpanded,
    setExpanded: setDevicesExpanded,
  } = useShowAll(state?.devices ?? NO_DEVICES, DEVICES_SHOWN);

  const [ownId, setOwnId] = useState<string | null>(null);
  useEffect(() => {
    if (!remote) {
      return undefined;
    }
    let live = true;
    void readSession().then(({ deviceId }) => {
      if (live) {
        setOwnId(deviceId);
      }
    });
    return () => {
      live = false;
    };
  }, [remote]);

  const tunnelRows = ({ tunnel }: RemoteAccessState): React.JSX.Element => (
    <TunnelRows
      remote={remote}
      tunnel={tunnel}
      pending={tunnelPending}
      onOpen={() => runTunnel('open', () => window.geniro.startRemoteTunnel())}
      onClose={() => runTunnel('close', () => window.geniro.stopRemoteTunnel())}
    />
  );

  const devices =
    state === null ? null : (
      <SettingsGroup
        title={REMOTE_ACCESS_SETTINGS.devices.label}
        settingId={REMOTE_ACCESS_SETTINGS.devices.id}
        count={
          state.devices.length > DEVICES_SHOWN ? state.devices.length : null
        }
        actions={
          oldDevices.length === 0 ? null : (
            <RemoveOldDevices devices={oldDevices} onRemove={onRemoveOld} />
          )
        }>
        {state.devices.length === 0 ? (
          <SettingsPanel>
            <SettingsPanelRow layout="block">
              <p className="m-0 text-[13px] text-muted-foreground">
                No device has paired yet.
              </p>
            </SettingsPanelRow>
          </SettingsPanel>
        ) : (
          <>
            <SettingsList>
              {shownDevices.map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  here={device.id === ownId}
                  onRevoke={onRevoke}
                  revoking={revokingIds.has(device.id)}
                  revocable={device.owner !== true || !isGuestDevice()}
                />
              ))}
            </SettingsList>
            <ShowAllButton
              total={state.devices.length}
              limit={DEVICES_SHOWN}
              expanded={devicesExpanded}
              onToggle={() => setDevicesExpanded(!devicesExpanded)}
              noun="devices"
            />
          </>
        )}
      </SettingsGroup>
    );

  return (
    <SettingsGroups>
      <ConfirmDialog
        open={askingOff}
        title="Turn off phone access?"
        confirmLabel="Turn off"
        busyLabel="Turning off…"
        onCancel={() => setAskingOff(false)}
        onConfirm={() => {
          setAskingOff(false);
          turn(false);
        }}>
        This device and every other paired one lose Geniro at once. You can turn
        it on again only in Geniro on your Mac.
      </ConfirmDialog>
      {state === null ? (
        <DataState
          what="phone access"
          data={state}
          error={shownError}
          loading={
            <LoadingState className="h-auto">
              Loading phone access…
            </LoadingState>
          }
          onRetry={() => {
            setReadError(null);
            refresh();
          }}>
          {() => null}
        </DataState>
      ) : (
        <>
          {server === null ? null : (
            <SettingsPanel>
              <SettingsPanelRow layout="block">
                <p className="m-0 text-[13px] text-muted-foreground">
                  {`Geniro on ${server} listens on the machine itself only. A Mac reaches it over SSH, and a phone through your own proxy, after pairing.`}
                </p>
                {shownError === null ? null : (
                  <ErrorText>{readableDaemonError(shownError)}</ErrorText>
                )}
              </SettingsPanelRow>
            </SettingsPanel>
          )}
          <SettingsPanel className={server === null ? undefined : 'hidden'}>
            <SettingsPanelRow
              {...settingRow(REMOTE_ACCESS_SETTINGS.remoteAccess)}
              htmlFor="settings-remote-access"
              error={
                shownError === null ? undefined : (
                  <span role="alert" data-slot="remote-access-error">
                    {readableDaemonError(shownError)}
                  </span>
                )
              }
              description={
                state.enabled
                  ? remote
                    ? REMOTE_ACCESS_STATE_LINE.onHere
                    : REMOTE_ACCESS_STATE_LINE.on
                  : cutOff
                    ? REMOTE_ACCESS_STATE_LINE.offFromPhone
                    : REMOTE_ACCESS_STATE_LINE.off
              }>
              <Switch
                id="settings-remote-access"
                checked={state?.enabled ?? false}
                disabled={state === null || togglePending || cutOff}
                onCheckedChange={(next) =>
                  remote && !next ? setAskingOff(true) : turn(next)
                }
              />
            </SettingsPanelRow>
            {/* Exactly the state `enabled`/`listening` are two fields for: the
            switch is on and the port never bound. */}
            {state?.enabled && !state.listening && state.unavailableReason ? (
              <SettingsPanelRow layout="block">
                <ErrorText>{state.unavailableReason}</ErrorText>
              </SettingsPanelRow>
            ) : null}
          </SettingsPanel>

          {state?.enabled && state.listening ? (
            <>
              {remote ? (
                <PairElsewhere
                  state={state}
                  regenerating={regenerating}
                  regenerated={regeneratedHere}
                  onRegenerate={onRegenerate}>
                  {server === null ? tunnelRows(state) : null}
                </PairElsewhere>
              ) : (
                <PairCard
                  state={state}
                  regenerating={regenerating}
                  onRegenerate={onRegenerate}>
                  {tunnelRows(state)}
                </PairCard>
              )}
              {devices}
            </>
          ) : null}
        </>
      )}
    </SettingsGroups>
  );
}
