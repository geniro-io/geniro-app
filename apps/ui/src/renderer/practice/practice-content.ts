import type { PracticeStepId } from '../../shared/contracts';

export interface PracticeStepContent {
  id: PracticeStepId;
  title: string;
  sentence: string;
  example: string;
  result: string;
  /** The sample thread a thread step's example and its "Show me" point at, by title. */
  sampleTitle: string | null;
}

export const SAMPLE_THREAD_TITLES = [
  'Fix the login bug',
  'Add a dark mode toggle',
  'Write release notes',
] as const;

export const SAMPLE_PROJECT_NAME = 'Shop website (sample)';

export const SAMPLE_PROJECT_FAILED =
  'The sample project could not be made in the sample folder. Try again, or choose Use another folder.';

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
  {
    id: 'project',
    title: 'Create a project',
    sentence:
      'A project is one code folder with its own board, rules and defaults. New chats and cards in it start with the agent and model you pick.',
    example: '“Shop website” always uses Claude Code with Sonnet.',
    result: 'New cards here now run as your pick, marked “from the project”.',
    sampleTitle: null,
  },
  {
    id: 'config',
    title: 'Save a setup',
    sentence:
      'Save an agent, model and effort you start often, then start a chat from it in one click.',
    example: '“Quick fix”: Haiku, low effort, in Shop website.',
    result: 'Saved. It waits on the New chat screen.',
    sampleTitle: null,
  },
];

export const PRACTICE_SAMPLE_TAG = 'Sample';
