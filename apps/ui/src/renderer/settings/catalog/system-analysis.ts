import { defineSettings } from '../settings-catalog';

export const SYSTEM_ANALYSIS_SETTINGS = defineSettings('system-analysis', {
  period: {
    label: 'Period',
    hint: 'The threads whose last activity falls in this period are read.',
  },
  threads: {
    label: 'Threads',
    hint: 'Threads with a signal in the period. Start needs at least one.',
  },
  agent: {
    label: 'Agent',
    hint: 'The CLI that reads the threads and writes the report, with the model and its settings picked beside it.',
    desktopOnly: true,
  },
  listPrice: {
    label: 'List price',
    hint: 'What the picked model costs per million tokens, from the published price list.',
    desktopOnly: true,
  },
});
