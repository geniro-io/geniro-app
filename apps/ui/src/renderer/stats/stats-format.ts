import { formatDayTime } from '../chats/relative-time';

/**
 * What the page shows where a figure was never measured.
 *
 * Not "0", and not a blank cell. cursor-agent reports no cost unless its
 * currency is USD, and no cache, thinking or timing figures at all — rendering
 * any of those as zero would state that the work was free, and rendering
 * nothing would look like a rendering bug.
 */
export const NOT_MEASURED = '—';

/** The hover sentence that goes with {@link NOT_MEASURED}. */
export const NOT_MEASURED_TITLE =
  'No agent in this period reported this figure — it was not measured, which is not the same as zero.';

export const NOT_MEASURED_TURN_TITLE =
  'This turn did not report this figure — it was not measured, which is not the same as zero.';

/** The short axis label: `Aug 10`. */
const DAY_LABEL_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
};

/** The hover form: `Monday, 10 August 2026`. */
const DAY_TITLE_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
};

/**
 * Render a `YYYY-MM-DD` bucket key, in the machine's own timezone.
 *
 * Built from PARTS rather than `new Date('2026-08-10')`, which JavaScript reads
 * as UTC midnight and then renders in local time — shifting the label to the
 * previous day for everyone west of Greenwich, so the axis would disagree with
 * the bucket the daemon filed the turns under.
 */
function formatDay(date: string, options: Intl.DateTimeFormatOptions): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) {
    return date;
  }
  return new Date(year, month - 1, day).toLocaleDateString(undefined, options);
}

/** `2026-08-10` → `Aug 10`. */
export function formatDayLabel(date: string): string {
  return formatDay(date, DAY_LABEL_OPTIONS);
}

/** `2026-08-10` → `Monday, 10 August 2026` — the hover form of a column. */
export function formatDayTitle(date: string): string {
  return formatDay(date, DAY_TITLE_OPTIONS);
}

/**
 * The calendar day an ISO instant falls on, in the machine's own timezone.
 *
 * TWIN PARSER: `localDateKey` in `apps/daemon/src/v1/stats/utils/usage-fold.ts`.
 * The two must agree on which day a moment falls on, and there is no shared
 * type spanning them — a change here MUST be mirrored there. This exists
 * rather than `iso.slice(0, 10)`: that slice reads the UTC day, while every
 * bucket on the page is a LOCAL one. The two disagree for anyone off UTC, and
 * the span under the title was reading the wrong end of the disagreement —
 * measured here (UTC+5) on the Today period, whose start is a local midnight
 * and therefore the PREVIOUS UTC day: the header said "August 20 – August 21"
 * over a chart holding one column labelled Aug 21.
 */
function localDayKey(iso: string): string {
  const at = new Date(iso);
  const month = `${at.getMonth() + 1}`.padStart(2, '0');
  const day = `${at.getDate()}`.padStart(2, '0');
  return `${at.getFullYear()}-${month}-${day}`;
}

/**
 * The period's span under the page title, as one day or as two.
 *
 * Takes the daemon's ISO bounds rather than day keys, because reading a day out
 * of an instant is the part that has to be got right once — see
 * {@link localDayKey}. With the CALLER slicing them, the comparison and the two
 * renderings each had their own copy of that mistake.
 *
 * A one-day span is stated ONCE: printed as a range it dashed a date to itself,
 * which is a range that is not one and invites reading its halves as two
 * different days. Reachable on every period, not only Today — the daemon clamps
 * a request to what its ledger holds, so a first-day install answers "90 days"
 * with one.
 */
export function dayRangeTitle(fromIso: string, toIso: string): string {
  const from = localDayKey(fromIso);
  const to = localDayKey(toIso);
  return from === to
    ? formatDayTitle(from)
    : `${formatDayTitle(from)} – ${formatDayTitle(to)}`;
}

/** An instant as a day with its year: `Aug 10, 2026`. */
export function formatDayStamp(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** An instant as a day and a time on the Mac's clock: `Aug 10, 3:05 PM` or `Aug 10, 15:05`. */
export function formatMoment(iso: string): string {
  return formatDayTime(new Date(iso));
}

/**
 * A plain count, grouped: `4`, `1,882`.
 *
 * The turn count is the one figure on this page that was `String(n)`, so beside
 * a grouped `$21,547.80` it read as an unformatted number rather than as a
 * deliberate one. Grouped in the same notation as the money, for the reason
 * `formatUsd` records: the digits are the app's, not the locale's.
 */
/**
 * The dates a period covers, for the page header: "Nov 23 – 29" within one
 * month, "Oct 31 – Nov 29" across two, one day alone ("Nov 29"), and "since
 * Aug 4" for all time. Local days, like `dayRangeTitle`; the year appears
 * only when the two ends are in different years.
 */
export function formatPeriodDates(
  fromIso: string,
  toIso: string,
  sinceStart: boolean,
): string {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  const sameYear = from.getFullYear() === to.getFullYear();
  const full = (at: Date): string =>
    at.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  if (sinceStart) {
    return `since ${full(from)}`;
  }
  if (localDayKey(fromIso) === localDayKey(toIso)) {
    return full(to);
  }
  if (sameYear && from.getMonth() === to.getMonth()) {
    return `${full(from)} – ${to.getDate()}`;
  }
  return `${full(from)} – ${full(to)}`;
}

/** A `YYYY-MM-DD` day as the instant it begins here, for what takes instants. */
export function dayStart(day: string): string {
  return `${day}T00:00:00`;
}

/** A per-day rate: one decimal, none when it is whole ("3.6", "2"). */
export function formatRate(value: number): string {
  return String(Number(value.toFixed(1)));
}

const COUNT = new Intl.NumberFormat('en-US');

export function formatCount(value: number): string {
  return COUNT.format(value);
}

/**
 * A rate, as a percentage, never rounded UP to a whole it did not reach:
 * 99.9996 prints as `99.9%`, and only a genuine 100 prints as `100%`.
 */
export function formatPercent(rate: number): string {
  const rounded = Math.round(rate);
  if (rounded === 100 && rate < 100) {
    return '99.9%';
  }
  if (rounded === 0 && rate > 0) {
    return '<1%';
  }
  return `${rounded}%`;
}

/**
 * A turn count with its noun agreeing: `1 turn`, `2 turns`, `0 turns`.
 *
 * Shared rather than restated at each site because the page renders the same
 * count in two places — the per-day hover sentence and a breakdown legend — and
 * only the first of them agreed, so a one-turn slice read "1 turns".
 */
export function formatTurns(turns: number): string {
  return `${turns} turn${turns === 1 ? '' : 's'}`;
}

/**
 * Money at axis size: `$0`, `$500`, `$1.5k`, `$12k`.
 *
 * The full `formatUsd` is right for a figure someone is reading, and wrong for
 * a tick: five ticks of `$1500.00` is a column of noise wider than the plot it
 * labels. Tooltips keep the exact value, so nothing is lost by rounding here.
 */
export function formatUsdAxis(value: number): string {
  const abs = Math.abs(value);
  // Under $10 the chart steps in fractions of a dollar ($0.75, $1.50), and rounding
  // those printed `$1` on two ticks of one axis. Cents there are the step, not noise.
  if (abs < 10 && !Number.isInteger(value)) {
    return `$${value.toFixed(2)}`;
  }
  if (abs < 1_000) {
    // No decimals: an axis step is a round number by construction, and `$12.50`
    // beside `$25.00` invites the reader to look for a precision the tick does
    // not have.
    return `$${Math.round(value)}`;
  }
  const thousands = value / 1_000;
  // One decimal below 10k (`$1.5k` is a useful distinction), none above, where
  // it would be false precision on a tick.
  return `$${abs < 10_000 ? Number(thousands.toFixed(1)) : Math.round(thousands)}k`;
}

/**
 * A count at axis size: `0`, `450`, `1.5k`, `12k`.
 *
 * {@link formatUsdAxis} for a count — the same rounding, for the same reason: a
 * tick is a round number by construction, and a count of `12,400` beside a plot
 * of counts is the noise the money axis was rounded to avoid.
 */
export function formatCountAxis(value: number): string {
  const abs = Math.abs(value);
  if (abs < 1_000) {
    return `${Math.round(value)}`;
  }
  const thousands = value / 1_000;
  return `${abs < 10_000 ? Number(thousands.toFixed(1)) : Math.round(thousands)}k`;
}

/**
 * A line count with its direction: `+1,234` added, `−56` removed.
 *
 * The sign is part of the reading. A bare "56" beside a column of additions is a
 * claim about additions it does not make.
 */
export function formatLineCount(
  value: number,
  direction: 'added' | 'removed',
): string {
  // A zero carries no direction: "−0 removed" reads as a malformed figure, not as a
  // measured nothing.
  if (value === 0) {
    return formatCount(0);
  }
  return `${direction === 'added' ? '+' : '−'}${formatCount(value)}`;
}

const DAY_MS = 86_400_000;

/** Working time as a person would say it: `45s`, `12m`, `3h 12m`, `77d 5h`. */
export function formatDuration(ms: number): string {
  if (ms >= DAY_MS) {
    const totalHours = Math.round(ms / 3_600_000);
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    return hours === 0 ? `${days}d` : `${days}d ${hours}h`;
  }
  // Tested against the RAW value, not the rounded minute count: 45s rounds to
  // one minute, so a `totalMinutes < 1` guard would report three quarters of a
  // minute as "1m" and the seconds branch would be unreachable.
  if (ms < 60_000) {
    return `${Math.round(ms / 1_000)}s`;
  }
  const totalMinutes = Math.round(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours === 0 ? `${minutes}m` : `${hours}h ${minutes}m`;
}

/** A tick of a duration axis, alone in its unit as `durationAxisTicks` steps: `0`, `30m`, `20h`, `2d`. */
export function formatDurationAxis(ms: number): string {
  if (ms === 0) {
    return '0';
  }
  return ms % DAY_MS === 0
    ? `${ms / DAY_MS}d`
    : ms % 3_600_000 === 0
      ? `${ms / 3_600_000}h`
      : formatDuration(ms);
}

/** Steps a duration axis may take, in its unit: each a figure a reader counts in. */
const DURATION_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480];

/**
 * Axis ticks for a duration axis whose highest value is `max` ms, each a whole number of
 * the unit `formatDuration` prints at that size — seconds under a minute, minutes under an
 * hour, hours above — so no two ticks print the same label and none prints a rounded one.
 * At most five ticks from zero. Undefined when there is nothing to scale.
 */
export function durationAxisTicks(max: number): number[] | undefined {
  if (!(max > 0)) {
    return undefined;
  }
  const unit =
    max < 60_000
      ? 1_000
      : max < 3_600_000
        ? 60_000
        : max < DAY_MS
          ? 3_600_000
          : DAY_MS;
  const span = max / unit;
  const step =
    DURATION_STEPS.find((candidate) => Math.ceil(span / candidate) <= 4) ??
    Math.ceil(span / 4);
  const count = Math.max(1, Math.ceil(span / step));
  return Array.from({ length: count + 1 }, (_, index) => index * step * unit);
}

/**
 * The prompt tokens a turn sent: cache reads, cache writes and uncached input.
 * Null when the read or the input was not reported, or nothing was sent. A write
 * nobody reported counts as none.
 */
function promptTokens(
  cacheReadTokens: number | null,
  cacheCreationTokens: number | null,
  inputTokens: number | null,
): number | null {
  if (cacheReadTokens === null || inputTokens === null) {
    return null;
  }
  const prompt = cacheReadTokens + (cacheCreationTokens ?? 0) + inputTokens;
  return prompt === 0 ? null : prompt;
}

/**
 * The share of prompt tokens read from cache, as a percentage — or null when
 * the cache read or the uncached input was not reported. A cache write is
 * prompt the cache did not serve, so it stays in the denominator.
 */
export function cacheHitRate(
  cacheReadTokens: number | null,
  cacheCreationTokens: number | null,
  inputTokens: number | null,
): number | null {
  const prompt = promptTokens(
    cacheReadTokens,
    cacheCreationTokens,
    inputTokens,
  );
  return cacheReadTokens === null || prompt === null
    ? null
    : (cacheReadTokens / prompt) * 100;
}

/**
 * The share of prompt tokens written to cache, as a percentage — or null when
 * any of the three figures was not reported.
 */
export function cacheWriteShare(
  cacheReadTokens: number | null,
  cacheCreationTokens: number | null,
  inputTokens: number | null,
): number | null {
  const prompt = promptTokens(
    cacheReadTokens,
    cacheCreationTokens,
    inputTokens,
  );
  return cacheCreationTokens === null || prompt === null
    ? null
    : (cacheCreationTokens / prompt) * 100;
}

/** What the cache hit rate counts, for the hover of every surface that shows it. */
export const CACHE_HIT_RATE_TITLE =
  'Share of prompt tokens read from cache, out of cache reads, cache writes and uncached input';

/** A time a call or a turn measured in milliseconds; nothing measured reads as a dash. */
export function formatMeasuredDuration(ms: number | null): string {
  if (ms === null) {
    return NOT_MEASURED;
  }
  return ms < 1_000 ? `${formatCount(Math.round(ms))} ms` : formatDuration(ms);
}
