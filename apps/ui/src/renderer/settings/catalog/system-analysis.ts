import { defineSettings } from '../settings-catalog';

export const SYSTEM_ANALYSIS_SETTINGS = defineSettings('system-analysis', {
  period: {
    label: 'Period',
    hint: 'The threads whose last activity falls in this period are read.',
  },
  mostThreads: {
    label: 'Most threads',
    hint: "How many of the user's threads with signals the analysis reads, highest score first; geniro's own threads are read beside them, up to 10.",
  },
  threads: {
    label: 'Threads',
    hint: 'Threads with a signal in the period. Start needs at least one.',
  },
  agent: {
    label: 'Agent',
    hint: 'The CLI that reads the threads and writes the report, with the model and its settings picked beside it.',
  },
  listPrice: {
    label: 'List price',
    hint: 'What the picked model costs per million tokens, from the published price list.',
  },
  toolsCountedSince: {
    label: 'Counted since',
    hint: 'Counters only add up; tools start with what the call log already holds.',
  },
  toolsNeverCalled: {
    label: 'Never called',
    hint: 'Geniro tools and capabilities with no call since counting began.',
  },
  toolLog: {
    label: 'Detailed tool log',
    hint: 'One row per call, used by team stats and thread failures. Rows older than this are deleted for good, so the tool tables on the Stats page and in team stats cover only this period.',
    desktopOnly: true,
  },
  toolCounters: {
    label: 'Counters',
    hint: 'What the table and the analysis read.',
  },
});
