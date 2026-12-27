import { pointerGet } from '../../agents/utils/a2ui/a2ui-apply';
import { withoutHiddenText } from '../../agents/utils/hidden-text';
import {
  PLUGIN_SUMMARY_BARS_MAX,
  PLUGIN_SUMMARY_STATES,
  PLUGIN_SUMMARY_TEXT_MAX,
  PLUGIN_SUMMARY_VALUE_MAX,
  type PluginSummaryFile,
  type PluginSummaryReading,
} from '../plugins.types';

function plain(value: unknown, max: number): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  const clean = withoutHiddenText(
    String(value).replace(/\s+/g, ' '),
    false,
  ).trim();
  const characters = [...clean];
  return clean === ''
    ? null
    : characters.length > max
      ? `${characters.slice(0, max - 1).join('')}…`
      : clean;
}

const barHeight = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

function barsOf(value: unknown): PluginSummaryReading['bars'] {
  if (!Array.isArray(value)) {
    return null;
  }
  return value
    .slice(-PLUGIN_SUMMARY_BARS_MAX)
    .map((bar: unknown) =>
      Array.isArray(bar)
        ? { good: barHeight(bar[0]), bad: barHeight(bar[1]) }
        : { good: barHeight(bar), bad: 0 },
    );
}

/** The short reading of a plugin's data that Geniro draws itself, outside the plugin's own block. */
export function readPluginSummary(
  summary: PluginSummaryFile,
  data: unknown,
): PluginSummaryReading {
  const missing: string[] = [];
  const read = <T>(
    pointer: string | undefined,
    as: (value: unknown) => T | null,
  ): T | null => {
    if (pointer === undefined || data === null || data === undefined) {
      return null;
    }
    const value = as(pointerGet(data, pointer));
    if (value === null) {
      missing.push(pointer || '/');
    }
    return value;
  };
  const reading = {
    label: summary.label ?? null,
    value: read(summary.value, (value) =>
      plain(value, PLUGIN_SUMMARY_VALUE_MAX),
    ),
    state: read(
      summary.state,
      (value) => PLUGIN_SUMMARY_STATES.find((known) => known === value) ?? null,
    ),
    bars: read(summary.bars, barsOf),
    text: read(summary.text, (value) => plain(value, PLUGIN_SUMMARY_TEXT_MAX)),
  };
  return {
    ...reading,
    problem:
      missing.length === 0
        ? null
        : `The data has nothing to show at ${missing.join(', ')}`,
  };
}
