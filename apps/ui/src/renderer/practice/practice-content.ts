import type { PracticeStepId } from '../../shared/contracts';

export interface PracticeStepContent {
  id: PracticeStepId;
  title: string;
  sentence: string;
  example: string;
  result: string;
  /** The sample thread the step's example and its "Show me" point at, by title. */
  sampleTitle: string;
}

export const SAMPLE_THREAD_TITLES = [
  'Fix the login bug',
  'Add a dark mode toggle',
  'Write release notes',
] as const;

export const PRACTICE_STEPS: readonly PracticeStepContent[] = [
  {
    id: 'pin',
    title: 'Pin a thread',
    sentence: 'Keep the thread you come back to at the top.',
    example: 'Pin “Fix the login bug” so it stays first.',
    result: 'Pinned. It stays first in its group.',
    sampleTitle: 'Fix the login bug',
  },
  {
    id: 'color',
    title: 'Colour a thread',
    sentence: 'Colour threads to spot them at a glance.',
    example: 'Make the urgent one red.',
    result: 'Coloured. Spot it at a glance in the list.',
    sampleTitle: 'Add a dark mode toggle',
  },
  {
    id: 'group',
    title: 'Make a group',
    sentence: 'A group is a folder for threads. Name it and put threads in it.',
    example: 'A “Billing” group for everything about payments.',
    result: 'Grouped. Fold it to hide what you are not working on.',
    sampleTitle: 'Write release notes',
  },
];

export const PRACTICE_SAMPLE_TAG = 'Sample';
