import { ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationEventSwitches,
  type NotificationPermissionState,
} from '../../shared/contracts';
import { formatDayAndClock } from '../chats/relative-time';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import type { StatusTone } from '../components/status-dot';
import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { useWhenBack } from '../components/use-retried-read';
import { describeDaemonError } from '../daemon-api';
import { NOTIFICATIONS_SETTINGS } from './catalog/notifications';
import { settingRow } from './settings-catalog';

const EVENT_ENTRY = {
  question: NOTIFICATIONS_SETTINGS.notifyQuestion,
  approval: NOTIFICATIONS_SETTINGS.notifyApproval,
  decision: NOTIFICATIONS_SETTINGS.notifyDecision,
  finished: NOTIFICATIONS_SETTINGS.notifyFinished,
  failed: NOTIFICATIONS_SETTINGS.notifyFailed,
  monitor: NOTIFICATIONS_SETTINGS.notifyMonitor,
  plugin: NOTIFICATIONS_SETTINGS.notifyPlugin,
} as const satisfies Record<NotificationEvent, unknown>;

/** One switch per event; all of them wait while notifications are off. */
export function NotificationEventRows({
  events,
  enabled,
  onChange,
}: {
  events: NotificationEventSwitches;
  /** The main switch above. */
  enabled: boolean;
  onChange: (event: NotificationEvent, on: boolean) => void;
}): React.JSX.Element {
  return (
    <SettingsPanel>
      {NOTIFICATION_EVENTS.map((event) => (
        <SettingsPanelRow
          key={event}
          {...settingRow(EVENT_ENTRY[event])}
          htmlFor={`settings-notify-${event}`}>
          <Switch
            id={`settings-notify-${event}`}
            checked={events[event]}
            disabled={!enabled}
            onCheckedChange={(on) => onChange(event, on)}
          />
        </SettingsPanelRow>
      ))}
    </SettingsPanel>
  );
}

export interface NotificationPermissionReading {
  state: NotificationPermissionState | null;
}

/** What macOS last answered, read again each time it moves; nothing while `enabled` is false. */
export function useNotificationPermission(
  enabled: boolean,
): NotificationPermissionReading {
  const [state, setState] = useState<NotificationPermissionState | null>(null);
  const newest = useRef(0);
  const unread = useRef(false);
  const read = useLatestCallback((): void => {
    const asked = ++newest.current;
    unread.current = true;
    window.geniro.getNotificationPermission().then(
      (next) => {
        if (asked === newest.current) {
          unread.current = false;
          setState(next);
        }
      },
      (err: unknown) => {
        console.error('failed to read the notification permission', err);
      },
    );
  }, []);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    read();
    return window.geniro.onNotificationPermission(read);
  }, [read, enabled]);
  useWhenBack(() => unread.current, read);
  return { state };
}

/** macOS's code for "this app may not notify", whatever language its sentence is in. */
const NOT_ALLOWED = /UNErrorDomain\D*1\b/;

function notAllowed(error: string | null): boolean {
  return error !== null && NOT_ALLOWED.test(error);
}

/** What is known of the macOS permission, in one line. */
export function permissionReading(state: NotificationPermissionState | null): {
  tone: StatusTone;
  text: string;
} {
  if (state !== null && !state.supported) {
    return {
      tone: 'bad',
      text: 'Not available: this Mac reports no notification service.',
    };
  }
  const verdict = state?.verdict ?? null;
  if (verdict === null) {
    return {
      tone: 'unknown',
      text: 'Not checked yet. Send a test to find out.',
    };
  }
  const at = formatDayAndClock(verdict.at);
  if (verdict.shown) {
    return {
      tone: 'ok',
      text: `Allowed at ${at}. A Focus can still hide the banner.`,
    };
  }
  return notAllowed(verdict.error)
    ? {
        tone: 'bad',
        text: `Not allowed at ${at}. Allow Geniro in macOS settings, then send a test.`,
      }
    : {
        tone: 'bad',
        text: `Refused by macOS at ${at}: ${verdict.error ?? 'no reason given'}`,
      };
}

/**
 * Whether macOS lets Geniro notify, with a test and the way to its settings.
 * Electron cannot read that permission, so the row says what macOS answered to
 * the last notification and when.
 */
export function NotificationPermissionRow({
  reading,
  enabled,
}: {
  reading: NotificationPermissionReading;
  /** The main switch above. */
  enabled: boolean;
}): React.JSX.Element {
  const [testing, setTesting] = useState(false);
  const answeredAt = reading.state?.verdict?.at ?? null;
  /** Why the last test never reached macOS, or that macOS stayed silent about it: true until the switch or macOS's answer changes. */
  const [note, setNote] = useState<{
    text: string;
    enabled: boolean;
    answeredAt: string | null;
  } | null>(null);
  const noteText =
    note !== null && note.enabled === enabled && note.answeredAt === answeredAt
      ? note.text
      : null;
  const sendTest = useLatestCallback((): void => {
    setTesting(true);
    setNote(null);
    window.geniro
      .testNotification()
      .then(
        ({ posted, shown, reason }) =>
          setNote(
            posted && shown !== null
              ? null
              : {
                  text: `${posted ? 'Sent' : 'Not sent'}: ${reason ?? 'no reason given'}.`,
                  enabled,
                  answeredAt,
                },
          ),
        (err: unknown) =>
          setNote({ text: describeDaemonError(err), enabled, answeredAt }),
      )
      .finally(() => setTesting(false));
  }, []);
  const { tone, text } = permissionReading(reading.state);
  return (
    <SettingsPanelRow
      {...settingRow(NOTIFICATIONS_SETTINGS.delivery)}
      description={
        <span
          data-slot="notification-permission"
          data-tone={tone}
          aria-live="polite"
          className={cn(
            tone === 'bad' && noteText === null && 'text-destructive',
          )}>
          {noteText ?? text}
        </span>
      }>
      {tone === 'bad' ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          title="Open the macOS Notifications settings for Geniro, where its banners are allowed or silenced."
          onClick={() => void window.geniro.openNotificationSettings()}>
          <ExternalLink aria-hidden="true" />
          macOS settings
        </Button>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        busy={testing}
        title="Post one notification now to check that macOS shows Geniro's banners."
        onClick={sendTest}>
        Send a test
      </Button>
    </SettingsPanelRow>
  );
}
