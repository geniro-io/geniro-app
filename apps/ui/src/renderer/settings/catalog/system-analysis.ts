import { defineSettings } from '../settings-catalog';

export const SYSTEM_ANALYSIS_SETTINGS = defineSettings('system-analysis', {
  lookBack: {
    label: 'Look back at my chats',
    words: 'Run an analysis Start analysis system analysis report',
  },
  period: {
    label: 'Period',
    within: 'Look back at my chats',
    words: 'last day last 7 days the chats whose last activity falls in it',
  },
  mostThreads: {
    label: 'How many chats',
    within: 'Look back at my chats',
    words:
      'Most threads Threads Show threads list of chats in this period, the most troubled are read first',
  },
  agent: {
    label: 'Who reads them',
    within: 'Look back at my chats',
    words:
      'Agent model effort thinking list price cost CLI who writes the report',
  },
  pastAnalyses: {
    label: 'Past analyses',
    words: 'history of reports ideas tasks',
  },
  numbers: {
    label: 'Numbers',
    words: 'figures statistics',
  },
  tools: {
    label: 'Tools agents use',
    words:
      'Tools and capabilities Counted since Never called Counters tool usage skills commands MCP connections',
  },
  scripts: {
    label: 'Scripts and replies',
    words: 'Scripts and turns script turns code mode Agent and model',
  },
  toolLog: {
    label: 'Keep the detailed log',
    description: 'Older calls are deleted for good.',
    words:
      'Detailed tool log retention one row per call, used by team stats and thread failures',
    desktopOnly: true,
  },
});
