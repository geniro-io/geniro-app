import type { PracticeStepId } from '../../shared/contracts';
import { PROJECT_MEANING } from '../projects/project-meaning';

export interface PracticeStepContent {
  id: PracticeStepId;
  title: string;
  /** The title on its one line in the list of steps. */
  rowTitle: string;
  sentence: string;
  example: string;
  result: string;
  /** The result on the step's own line while its reward plays; the whole result is its tooltip. */
  resultLine: string;
  /** What the step changes that the user should know before doing it. */
  warning: string | null;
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

/** Step 4's card once the sample project exists but names no model yet. */
export const PROJECT_NEEDS_MODEL =
  'Project made. Now pick a model in Runs with.';

/** The card of steps 5 to 7 while there is no sample project to do them in. */
export const STEP_NEEDS_SAMPLE_PROJECT =
  'This step works in the sample project. Create it first.';

export const SAMPLE_PROJECT_FAILED =
  'The sample project could not be made in the sample folder. Try again, or choose Use another folder.';

export const PRACTICE_STEPS: readonly PracticeStepContent[] = [
  {
    id: 'pin',
    title: 'Pin a thread',
    rowTitle: 'Pin a thread',
    sentence: 'Keep the thread you come back to at the top.',
    example: 'Pin “Fix the login bug” so it stays first.',
    result: 'Pinned. It stays first in its group.',
    resultLine: 'Pinned · it stays first',
    warning: null,
    sampleTitle: 'Fix the login bug',
  },
  {
    id: 'color',
    title: 'Colour a thread',
    rowTitle: 'Colour a thread',
    sentence: 'Colour threads to spot them at a glance.',
    example: 'Make the urgent one red.',
    result: 'Coloured. Spot it at a glance in the list.',
    resultLine: 'Coloured · easy to spot',
    warning: null,
    sampleTitle: 'Add a dark mode toggle',
  },
  {
    id: 'group',
    title: 'Make a group',
    rowTitle: 'Make a group',
    sentence: 'A group is a folder for threads. Name it and put threads in it.',
    example: 'A “Billing” group for everything about payments.',
    result: 'Grouped. Fold it to hide what you are not working on.',
    resultLine: 'Grouped · fold it to hide',
    warning: null,
    sampleTitle: 'Write release notes',
  },
  {
    id: 'project',
    title: 'Create a project',
    rowTitle: 'Create a project',
    sentence: `${PROJECT_MEANING} New chats and cards in it start with the agent and model you pick.`,
    example: '“Shop website” always uses Claude with Sonnet.',
    result: 'New cards here now run as your pick, marked “from the project”.',
    resultLine: 'New cards run as your pick',
    warning: 'Keep the sample folder: steps 5 to 7 need this project.',
    sampleTitle: null,
  },
  {
    id: 'config',
    title: 'Save a setup',
    rowTitle: 'Save a setup',
    sentence:
      'Save an agent, model and effort you start often, then start a chat from it in one click.',
    example: '“Quick fix”: Haiku, low effort, in Shop website.',
    result: 'Saved. It waits on the New chat screen.',
    resultLine: 'Saved · on the New chat screen',
    warning: null,
    sampleTitle: null,
  },
  {
    id: 'team',
    title: 'Use a team in the project',
    rowTitle: 'Use a team in the project',
    sentence:
      'A team is several agents with roles. Make it once and use it in any project.',
    example: 'Planner plans, Builder builds, Reviewer checks.',
    result:
      'Shop website now runs as the team. Each member picks its own model.',
    resultLine: 'Runs as the team now',
    warning: 'Replaces the project’s agent and model.',
    sampleTitle: null,
  },
  {
    id: 'rule',
    title: 'Add a rule just for this project',
    rowTitle: 'Add a project-only rule',
    sentence:
      'Give one project its own rules. The team stays the same elsewhere.',
    example: 'The Reviewer also runs the end-to-end tests here.',
    result: 'Saved for Shop website only. The team stays the same elsewhere.',
    resultLine: 'Saved for this project only',
    warning: null,
    sampleTitle: null,
  },
];

export const PRACTICE_SAMPLE_TAG = 'Sample';

/** How long the whole practice takes, at about a minute a step. */
export const PRACTICE_TIME = `About ${PRACTICE_STEPS.length} minutes.`;
