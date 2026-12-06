import type { PracticeStepId } from '../../shared/contracts';

export interface PracticeStepContent {
  id: PracticeStepId;
  title: string;
  sentence: string;
  example: string;
  result: string;
  /** The result in a word or two, for the phone bar's one line. */
  doneWord: string;
  /** What the step changes that the user should know before doing it. */
  warning: string | null;
  /** The step's name on the finale's chips. */
  chip: string;
  /** The sample thread a thread step's example and its "Show me" point at, by title. */
  sampleTitle: string | null;
}

export const SAMPLE_THREAD_TITLES = [
  'Fix the login bug',
  'Add a dark mode toggle',
  'Write release notes',
] as const;

export const SAMPLE_PROJECT_NAME = 'Shop website (sample)';

export const SAMPLE_TEAM_NAME = 'Plan, build, review (sample)';

export const SAMPLE_PROJECT_FAILED =
  'The sample project could not be made in the sample folder. Try again, or choose Use another folder.';

export const PRACTICE_STEPS: readonly PracticeStepContent[] = [
  {
    id: 'pin',
    title: 'Pin a thread',
    sentence: 'Keep the thread you come back to at the top.',
    example: 'Pin “Fix the login bug” so it stays first.',
    result: 'Pinned. It stays first in its group.',
    doneWord: 'Pinned',
    warning: null,
    chip: 'Pin a thread',
    sampleTitle: 'Fix the login bug',
  },
  {
    id: 'color',
    title: 'Colour a thread',
    sentence: 'Colour threads to spot them at a glance.',
    example: 'Make the urgent one red.',
    result: 'Coloured. Spot it at a glance in the list.',
    doneWord: 'Coloured',
    warning: null,
    chip: 'Colour a thread',
    sampleTitle: 'Add a dark mode toggle',
  },
  {
    id: 'group',
    title: 'Make a group',
    sentence: 'A group is a folder for threads. Name it and put threads in it.',
    example: 'A “Billing” group for everything about payments.',
    result: 'Grouped. Fold it to hide what you are not working on.',
    doneWord: 'Grouped',
    warning: null,
    chip: 'Make a group',
    sampleTitle: 'Write release notes',
  },
  {
    id: 'project',
    title: 'Create a project',
    sentence:
      'A project is one code folder with its own board, rules and defaults. New chats and cards in it start with the agent and model you pick.',
    example: '“Shop website” always uses Claude Code with Sonnet.',
    result: 'New cards here now run as your pick, marked “from the project”.',
    doneWord: 'Project set up',
    warning: null,
    chip: 'Create a project',
    sampleTitle: null,
  },
  {
    id: 'config',
    title: 'Save a setup',
    sentence:
      'Save an agent, model and effort you start often, then start a chat from it in one click.',
    example: '“Quick fix”: Haiku, low effort, in Shop website.',
    result: 'Saved. It waits on the New chat screen.',
    doneWord: 'Saved',
    warning: null,
    chip: 'Save a setup',
    sampleTitle: null,
  },
  {
    id: 'team',
    title: 'Use a team in the project',
    sentence:
      'A team is several agents with roles. Make it once and use it in any project.',
    example: 'Planner plans, Builder builds, Reviewer checks.',
    result:
      'Shop website now runs as the team. Each member picks its own model.',
    doneWord: 'Team on',
    warning: 'Replaces its agent and model.',
    chip: 'Use a team',
    sampleTitle: null,
  },
  {
    id: 'rule',
    title: 'Add a rule just for this project',
    sentence:
      'Give one project its own rules without changing the team everywhere. Every new run here gets them.',
    example: 'In Shop website, the Reviewer also runs the end-to-end tests.',
    result: 'Saved for Shop website only. The team stays the same elsewhere.',
    doneWord: 'Rule saved',
    warning: null,
    chip: 'Add a rule',
    sampleTitle: null,
  },
];

export const PRACTICE_SAMPLE_TAG = 'Sample';
