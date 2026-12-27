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
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { ShowAllButton, useShowAll } from '../components/show-all';
import { StatusDot, type StatusTone } from '../components/status-dot';
import { Button } from '../components/ui/button';
import { Row } from '../components/ui/row';
import { Switch } from '../components/ui/switch';
import { useLatestCallback } from '../components/use-latest-callback';
import { useWhenBack } from '../components/use-retried-read';
import { describeDaemonError } from '../daemon-api';
import { GENERAL_SETTINGS } from './catalog/general';
import { settingRow } from './settings-catalog';

const VISIBLE_RECORDS = 5;

const EVENT_ENTRY = {
  question: GENERAL_SETTINGS.notifyQuestion,
  approval: GENERAL_SETTINGS.notifyApproval,
  decision: GENERAL_SETTINGS.notifyDecision,
  finished: GENERAL_SETTINGS.notifyFinished,
  failed: GENERAL_SETTINGS.notifyFailed,
  monitor: GENERAL_SETTINGS.notifyMonitor,
  plugin: GENERAL_SETTINGS.notifyPlugin,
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
          htmlFor={`settings-notify-${event}`}
          description={EVENT_ENTRY[event].description}>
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

/** What is known of the macOS permission, in a word and a sentence. */
export function permissionReading(log: NotificationLogState | null): {
  tone: StatusTone;
  word: string;
  text: string;
} {
  if (log !== null && !log.supported) {
    return {
      tone: 'bad',
      word: 'Not available',
      text: 'This Mac reports no notification service.',
    };
  }
  const verdict = log?.verdict ?? null;
  if (verdict === null) {
    return {
      tone: 'unknown',
      word: 'Not checked yet',
      text: 'macOS answers only when Geniro posts one. Send a test to find out.',
    };
  }
  const at = formatDayAndClock(verdict.at);
  if (verdict.shown) {
    return {
      tone: 'ok',
      word: 'Allowed',
      text: `macOS took the last one at ${at}. A Focus can still hide its banner.`,
    };
  }
  return notAllowed(verdict.error)
    ? {
        tone: 'bad',
        word: 'Not allowed',
        text: `macOS refused one at ${at}. Allow Geniro in macOS settings, then send a test.`,
      }
    : {
        tone: 'bad',
        word: 'Refused by macOS',
        text: `The last one was refused at ${at}: ${verdict.error ?? 'no reason given'}`,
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
  remote,
}: {
  reading: NotificationLogReading;
  /** The main switch above. */
  enabled: boolean;
  remote: boolean;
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
  if (remote) {
    return (
      <SettingsPanelRow
        {...settingRow(GENERAL_SETTINGS.delivery)}
        hint={undefined}
        description="Check it in Geniro on your Mac.">
        {null}
      </SettingsPanelRow>
    );
  }
  const { tone, word, text } = permissionReading(reading.log);
  return (
    <SettingsPanelRow
      {...settingRow(GENERAL_SETTINGS.delivery)}
      description={
        <span
          data-slot="notification-permission"
          aria-live="polite"
          className="flex min-w-0 flex-col gap-[2px]">
          <StatusDot tone={tone} word={word} />
          <span>{noteText ?? text}</span>
        </span>
      }>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        title="Open the macOS Notifications settings for Geniro, where its banners are allowed or silenced."
        onClick={() => void window.geniro.openNotificationSettings()}>
        <ExternalLink aria-hidden="true" />
        macOS settings
      </Button>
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
  approval: 'Approval',
  decision: 'Decision',
  finished: 'Finished',
  failed: 'Failed',
  monitor: 'Monitor',
  plugin: 'Plugin message',
  'share-sign-in': 'Share sign-in',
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
      return 'you were looking at the thread';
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
    <SettingsPanelRow
      {...settingRow(GENERAL_SETTINGS.recentNotifications)}
      layout="block"
      description={GENERAL_SETTINGS.recentNotifications.description}>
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
            <p className="type-description text-muted-foreground">
              None since Geniro started.
            </p>
          ) : (
            <>
              <ul className="m-0 flex list-none flex-col gap-[10px] p-0">
                {recent.shown.map((record) => (
                  <RecordRow key={record.id} record={record} />
                ))}
              </ul>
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
    </SettingsPanelRow>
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
      className="flex min-w-0 flex-col gap-[2px]">
      <Row gap={2} stackOnPhone className="items-baseline max-sm:gap-y-[2px]">
        <span className="min-w-0 flex-1 text-[13px] break-words">
          {record.title}
        </span>
        <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">
          {KIND_WORD[record.kind]} · {formatDayAndClock(record.at)}
        </span>
      </Row>
      <StatusDot tone={tone} word={text} />
      {detail === undefined ? null : (
        <span className="text-[12px] break-words text-muted-foreground">
          {detail}
        </span>
      )}
    </li>
  );
}
