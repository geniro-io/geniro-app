import { ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationEventSwitches,
  type NotificationLogState,
  type NotificationRecord,
} from '../../shared/contracts';
import { formatDayAndClock } from '../chats/relative-time';
import { DataState, LoadingState } from '../components/load-state';
import { SettingsGroup } from '../components/settings-group';
import {
  SettingsList,
  SettingsPanel,
  SettingsPanelRow,
} from '../components/settings-panel';
import { ShowAllButton, useShowAll } from '../components/show-all';
import type { StatusTone } from '../components/status-dot';
import { Button } from '../components/ui/button';
import { Switch } from '../components/ui/switch';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { useWhenBack } from '../components/use-retried-read';
import { describeDaemonError } from '../daemon-api';
import { NOTIFICATIONS_SETTINGS } from './catalog/notifications';
import { settingRow } from './settings-catalog';

const VISIBLE_RECORDS = 5;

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

export interface NotificationLogReading {
  log: NotificationLogState | null;
  error: string | null;
  retry: () => void;
}

/** The Mac's notification log, read again each time it moves. */
export function useNotificationLog(): NotificationLogReading {
  const [log, setLog] = useState<NotificationLogState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const newest = useRef(0);
  const unread = useRef(false);
  const read = useLatestCallback((): void => {
    const asked = ++newest.current;
    unread.current = true;
    setError(null);
    window.geniro.getNotificationLog().then(
      (next) => {
        if (asked === newest.current) {
          unread.current = false;
          setLog(next);
        }
      },
      (err: unknown) => {
        if (asked === newest.current) {
          setError(describeDaemonError(err));
        }
      },
    );
  }, []);
  useEffect(() => {
    read();
    return window.geniro.onNotificationLog(read);
  }, [read]);
  useWhenBack(() => unread.current, read);
  return { log, error, retry: read };
}

/** macOS's code for "this app may not notify", whatever language its sentence is in. */
const NOT_ALLOWED = /UNErrorDomain\D*1\b/;

function notAllowed(error: string | null): boolean {
  return error !== null && NOT_ALLOWED.test(error);
}

/** What is known of the macOS permission, in one line. */
export function permissionReading(log: NotificationLogState | null): {
  tone: StatusTone;
  text: string;
} {
  if (log !== null && !log.supported) {
    return {
      tone: 'bad',
      text: 'Not available: this Mac reports no notification service.',
    };
  }
  const verdict = log?.verdict ?? null;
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
  reading: NotificationLogReading;
  /** The main switch above. */
  enabled: boolean;
}): React.JSX.Element {
  const [testing, setTesting] = useState(false);
  const answeredAt = reading.log?.verdict?.at ?? null;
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
  const { tone, text } = permissionReading(reading.log);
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

const KIND_WORD: Record<NotificationRecord['kind'], string> = {
  question: 'Question',
  approval: 'Permission',
  decision: 'Decision',
  finished: 'Finished',
  failed: 'Failed',
  monitor: 'Watching',
  plugin: 'Plugin message',
  'share-sign-in': 'Sharing sign-in',
  'resource-alert': 'Memory and disk',
  lessons: 'Lessons',
  'scheduled-missed': 'Schedule',
  'scheduled-paused': 'Schedule',
  'search-model': 'Search model',
  download: 'Download',
  test: 'Test',
};

/** What became of one notification, in a word and, when it needs one, a reason. */
export function recordReading(record: NotificationRecord): {
  tone: StatusTone;
  text: string;
  /** macOS's own words. */
  detail?: string;
} {
  switch (record.outcome) {
    case 'shown':
      return { tone: 'ok', text: 'Sent' };
    case 'posted':
      return { tone: 'unknown', text: 'Sent, no answer from macOS' };
    case 'withdrawn':
      return { tone: 'unknown', text: 'Sent, then taken back' };
    case 'refused':
      return notAllowed(record.error)
        ? {
            tone: 'bad',
            text: 'Not sent: macOS does not allow Geniro to notify',
          }
        : {
            tone: 'bad',
            text: 'Refused by macOS',
            detail: record.error ?? 'No reason given.',
          };
    case 'withheld':
      return { tone: 'unknown', text: `Not sent: ${withheldWords(record)}` };
  }
}

function withheldWords({ kind, reason }: NotificationRecord): string {
  switch (reason) {
    case 'event-off':
      return `${KIND_WORD[kind]} notifications are off`;
    case 'watching':
      return 'you had the chat open';
    case 'unsupported':
      return 'this Mac has no notification service';
    default:
      return 'notifications are off';
  }
}

/** The last notifications with what became of each, newest first. */
export function RecentNotifications({
  reading: { log, error, retry },
}: {
  reading: NotificationLogReading;
}): React.JSX.Element {
  const recent = useShowAll(log?.records ?? [], VISIBLE_RECORDS);
  return (
    <SettingsGroup
      title={NOTIFICATIONS_SETTINGS.recentNotifications.label}
      settingId={NOTIFICATIONS_SETTINGS.recentNotifications.id}>
      <DataState
        what="the recent notifications"
        data={log}
        error={error}
        loading={
          <LoadingState className="h-auto justify-start p-0">
            Loading…
          </LoadingState>
        }
        onRetry={retry}>
        {({ records }) =>
          records.length === 0 ? (
            <SettingsPanel>
              <SettingsPanelRow layout="block">
                <p className="text-[13px] text-muted-foreground">
                  None since Geniro started.
                </p>
              </SettingsPanelRow>
            </SettingsPanel>
          ) : (
            <>
              <SettingsList>
                {recent.shown.map((record) => (
                  <RecordRow key={record.id} record={record} />
                ))}
              </SettingsList>
              <ShowAllButton
                total={records.length}
                limit={VISIBLE_RECORDS}
                expanded={recent.expanded}
                onToggle={() => recent.setExpanded(!recent.expanded)}
                noun="notifications"
              />
            </>
          )
        }
      </DataState>
    </SettingsGroup>
  );
}

function RecordRow({
  record,
}: {
  record: NotificationRecord;
}): React.JSX.Element {
  const { tone, text, detail } = recordReading(record);
  return (
    <li
      data-slot="notification-record"
      data-outcome={record.outcome}
      className="flex min-h-row min-w-0 flex-col justify-center gap-[2px] px-[14px] py-[10px]">
      <span className="text-[13px] leading-[1.4] font-medium break-words max-sm:text-[15px]">
        {record.title}
      </span>
      <span className="text-[12.5px] leading-[1.45] break-words text-muted-foreground max-sm:text-[13px]">
        {KIND_WORD[record.kind]} · {formatDayAndClock(record.at)} ·{' '}
        <span className={cn(tone === 'bad' && 'text-destructive')}>{text}</span>
        {detail === undefined ? null : `: ${detail}`}
      </span>
    </li>
  );
}
