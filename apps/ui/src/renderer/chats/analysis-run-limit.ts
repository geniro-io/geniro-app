import type { SelectGroup } from '../components/ui/select';

/** The limits an analysis may read, the choices its setup and Settings offer. */
export const ANALYSIS_RUN_LIMITS = [10, 30, 50, 100, 200] as const;

export function analysisRunLimitLabel(
  limit: number,
  noun: 'runs' | 'threads',
): string {
  return `Up to ${limit} ${noun}`;
}

export function analysisRunLimitGroups(
  noun: 'runs' | 'threads',
): SelectGroup[] {
  return [
    {
      items: ANALYSIS_RUN_LIMITS.map((limit) => ({
        value: String(limit),
        label: analysisRunLimitLabel(limit, noun),
      })),
    },
  ];
}
