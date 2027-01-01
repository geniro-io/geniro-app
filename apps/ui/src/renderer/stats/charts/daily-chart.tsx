import { useState } from 'react';

import {
  formatTokens,
  formatUsd,
  markEstimate,
} from '../../chats/agent-activity';
import { FigureBlock } from '../../components/figure-block';
import { HelpHint } from '../../components/help-hint';
import { LoadingState } from '../../components/load-state';
import { SegmentedControl } from '../../components/ui/segmented-control';
import type { DayPoint } from '../chart-data';
import {
  type DailyMetricId,
  dailyMetricOf,
  RUNNING_TOTAL_TABLE,
  TOKENS_TABLE,
  tokensTip,
  valueTicks,
} from '../daily-metrics';
import { SERIES, SINGLE_SERIES } from './chart-theme';
import {
  Bar,
  Column,
  DayColumns,
  DayTable,
  LegendKey,
  NothingMeasured,
  Plot,
  PlotWaiting,
  RunningTotal,
  TableButton,
  Tip,
} from './day-plot';

type Mode = 'day' | 'total';

/** The largest value a series reaches, or null when no day measured it. */
export function seriesMax(
  days: readonly DayPoint[],
  valueOf: (day: DayPoint) => number | null,
): number | null {
  let max: number | null = null;
  for (const day of days) {
    const value = valueOf(day);
    if (value !== null && (max === null || value > max)) {
      max = value;
    }
  }
  return max;
}

function mirroredTicks(max: number): number[] {
  const top = valueTicks(max, 'whole', 1)[1] ?? 1;
  return [-top, 0, top];
}

const LINES_HINT =
  "Lines added and removed in the repositories your chats work in, measured after every finished reply against the commit the repository's first measured chat started from. Chats in one repository and branch share one count, whichever folder of it they work in, so work two chats did is counted once, and commits a pull brought in count too. A repository's first measurement counts all its changes so far, on the day it was taken.";

/**
 * The chart block of the figure a tile picked: one column per day in one ink,
 * the hovered one in the primary tone, a tooltip with the day and its figures,
 * and the same data as a table behind the corner button. Spend alone offers
 * Total; the pull requests' chart switches to the lines beside them. A day
 * nobody measured has no column, never a zero one.
 */
export function DailyChartCard({
  days: readDays,
  metric,
  onMetric,
  linesMeasured,
}: {
  /** Null while the first read is on its way. */
  days: readonly DayPoint[] | null;
  metric: DailyMetricId;
  onMetric: (metric: DailyMetricId) => void;
  /** Whether the period measured any lines, which the pull requests' chart can then draw. */
  linesMeasured: boolean;
}): React.JSX.Element {
  const spec = dailyMetricOf(metric);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [pickedMode, setMode] = useState<Mode>('day');
  const mode: Mode = spec.running ? pickedMode : 'day';
  const days = readDays ?? [];
  const mirror = metric === 'lines';
  const max = mirror
    ? seriesMax(days, (day) =>
        day.linesAdded === null && day.linesRemoved === null
          ? null
          : Math.max(day.linesAdded ?? 0, day.linesRemoved ?? 0),
      )
    : seriesMax(days, spec.valueOf);
  const total = mode === 'total';
  const ticks = total
    ? seriesMax(days, spec.valueOf) === null
      ? null
      : valueTicks(days[days.length - 1]?.cumulativeUsd ?? 0, spec.ticks)
    : max === null
      ? null
      : mirror
        ? mirroredTicks(max)
        : valueTicks(max, spec.ticks);
  const caption = total ? 'running total' : spec.hint;
  const linesSwitch =
    linesMeasured && (metric === 'pullRequests' || mirror) ? (
      <SegmentedControl
        ariaLabel="Figure"
        className="max-sm:[&_button]:text-[13px]"
        options={[
          { id: 'pullRequests', label: 'Pull requests' },
          { id: 'lines', label: 'Lines' },
        ]}
        value={mirror ? 'lines' : 'pullRequests'}
        onSelect={onMetric}
      />
    ) : undefined;
  const control = (
    <>
      {spec.running ? (
        <SegmentedControl
          ariaLabel="Chart mode"
          className="max-sm:[&_button]:text-[13px]"
          options={[
            { id: 'day', label: 'Per day' },
            { id: 'total', label: 'Total' },
          ]}
          value={mode}
          onSelect={setMode}
        />
      ) : null}
      <TableButton
        pressed={view === 'table'}
        onToggle={() => setView(view === 'table' ? 'chart' : 'table')}
      />
    </>
  );
  return (
    <FigureBlock
      title={spec.title}
      titleControl={linesSwitch}
      help={
        mirror ? (
          <HelpHint subject="Lines" reach="past">
            <p>Added above the line, removed below it.</p>
            <p>{LINES_HINT}</p>
          </HelpHint>
        ) : undefined
      }
      hint={spec.running || linesSwitch !== undefined ? undefined : spec.hint}
      control={control}
      className="min-h-[258px]">
      {readDays === null ? (
        <PlotWaiting>
          <LoadingState
            className="absolute inset-0"
            slow="Still loading. A long history takes longer.">
            Loading your usage…
          </LoadingState>
        </PlotWaiting>
      ) : view === 'table' && !(total && ticks === null) ? (
        <DayTable
          days={days}
          columns={total ? RUNNING_TOTAL_TABLE : spec.table}
          ariaLabel={`${spec.title} ${total ? 'running total' : 'per day'}`}
        />
      ) : ticks === null ? (
        <NothingMeasured />
      ) : (
        <Plot
          label={`${spec.title} ${caption}`}
          days={days}
          ticks={ticks}
          format={spec.axis}
          mirror={mirror}>
          {total ? (
            <RunningTotal
              values={days.map((day) => day.cumulativeUsd)}
              ticks={ticks}
              color={SINGLE_SERIES.bar}
              label={markEstimate(
                formatUsd(days[days.length - 1]?.cumulativeUsd ?? 0),
                days[days.length - 1]?.cumulativeEstimatedUsd,
              )}
            />
          ) : mirror ? (
            <DayColumns days={days} className="items-stretch">
              {(day, index) => {
                const top = ticks[2] ?? 1;
                const added = ((day.linesAdded ?? 0) / top) * 50;
                const removed = ((day.linesRemoved ?? 0) / top) * 50;
                return (
                  <Column
                    day={day}
                    label={`${day.label}: ${spec.tip(day)}`}
                    tip={
                      <Tip
                        title={day.label}
                        line={spec.tip(day)}
                        index={index}
                        count={days.length}
                        bottom={`calc(${50 + added}% + 8px)`}
                      />
                    }>
                    <div className="flex h-1/2 flex-col justify-end">
                      {day.linesAdded === null ? null : (
                        <Bar
                          height={(added / 50) * 100}
                          color={SINGLE_SERIES.bar}
                          hovered={SINGLE_SERIES.hovered}
                          className="rounded-t-[4px]"
                        />
                      )}
                    </div>
                    <div className="flex h-1/2 flex-col justify-start">
                      {day.linesRemoved === null ? null : (
                        <Bar
                          height={(removed / 50) * 100}
                          color={SINGLE_SERIES.bar}
                          hovered={SINGLE_SERIES.hovered}
                          className="rounded-b-[4px]"
                        />
                      )}
                    </div>
                  </Column>
                );
              }}
            </DayColumns>
          ) : (
            <DayColumns days={days}>
              {(day, index) => {
                const value = spec.valueOf(day);
                const top = ticks[ticks.length - 1] ?? 1;
                const height = value === null ? 0 : (value / top) * 100;
                return (
                  <Column
                    day={day}
                    label={`${day.label}: ${spec.tip(day)}`}
                    tip={
                      <Tip
                        title={day.label}
                        line={spec.tip(day)}
                        index={index}
                        count={days.length}
                        bottom={`calc(${height}% + 8px)`}
                      />
                    }
                    className="justify-end">
                    {value === null ? null : (
                      <Bar
                        height={height}
                        color={SINGLE_SERIES.bar}
                        hovered={SINGLE_SERIES.hovered}
                        className="rounded-t-[4px]"
                      />
                    )}
                  </Column>
                );
              }}
            </DayColumns>
          )}
        </Plot>
      )}
    </FigureBlock>
  );
}

/**
 * Tokens in under tokens out, stacked per day, with the legend the pair needs
 * (a stack of two is unreadable without it) and the table button.
 */
export function TokensChartCard({
  days,
}: {
  days: readonly DayPoint[];
}): React.JSX.Element {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const max = seriesMax(days, (day) => day.totalTokens);
  const ticks = max === null ? null : valueTicks(max, 'auto');
  const top = ticks?.[ticks.length - 1] ?? 1;
  return (
    <FigureBlock
      title="Tokens"
      hint="per day"
      control={
        <>
          <ul
            data-slot="tokens-legend"
            className="mr-[6px] flex items-center gap-[14px] max-sm:mr-0 max-sm:gap-[10px]">
            <LegendKey label="In" color={SERIES.tokensIn} />
            <LegendKey label="Out" color={SERIES.tokensOut} />
          </ul>
          <TableButton
            pressed={view === 'table'}
            onToggle={() => setView(view === 'table' ? 'chart' : 'table')}
          />
        </>
      }>
      {view === 'table' ? (
        <DayTable
          days={days}
          columns={TOKENS_TABLE}
          ariaLabel="Tokens in and out per day"
        />
      ) : ticks === null ? (
        <NothingMeasured />
      ) : (
        <Plot
          label="Tokens in and out per day"
          days={days}
          ticks={ticks}
          format={formatTokens}>
          <DayColumns days={days}>
            {(day, index) => {
              const input = ((day.inputTokens ?? 0) / top) * 100;
              const output = ((day.outputTokens ?? 0) / top) * 100;
              return (
                <Column
                  day={day}
                  label={`${day.label}: ${tokensTip(day)}`}
                  tip={
                    <Tip
                      title={day.label}
                      line={tokensTip(day)}
                      index={index}
                      count={days.length}
                      bottom={`calc(${input + output}% + 8px)`}
                    />
                  }
                  className="justify-end gap-[2px]">
                  {day.outputTokens === null ? null : (
                    <Bar
                      height={output}
                      color={SERIES.tokensOut}
                      className="rounded-t-[4px] group-hover/col:opacity-80 group-focus/col:opacity-80"
                    />
                  )}
                  {day.inputTokens === null ? null : (
                    <Bar
                      height={input}
                      color={SERIES.tokensIn}
                      className="group-hover/col:opacity-80 group-focus/col:opacity-80"
                    />
                  )}
                </Column>
              );
            }}
          </DayColumns>
        </Plot>
      )}
    </FigureBlock>
  );
}
