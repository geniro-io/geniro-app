import {
  Bot,
  Brain,
  Lightbulb,
  type LucideIcon,
  Plus,
  RadioTower,
  Sparkles,
} from 'lucide-react';

import { type AppView, navItem } from '../components/nav-rail';
import { PROJECT_MEANING } from '../projects/project-meaning';

export type TourFeatureId =
  | 'chats'
  | 'agents'
  | 'teams'
  | 'dynamic'
  | 'command'
  | 'board'
  | 'memory'
  | 'improve'
  | 'more';

/** Where a feature lives: a rail view or a place inside one, or a place the rail does not name. */
type Place = { view: AppView; within?: string } | { text: string };

export interface TourFeature {
  id: TourFeatureId;
  icon: LucideIcon;
  title: string;
  /** One line beside the title; `{agents}` stands for the agents' names. */
  oneLiner: string;
  description: string;
  example: string;
  where: readonly Place[];
  /** "And more" has no scene of its own to play. */
  animated: boolean;
}

function placeName(place: Place): string {
  if ('text' in place) {
    return place.text;
  }
  const { label } = navItem(place.view);
  return place.within === undefined ? label : `${label} → ${place.within}`;
}

/** The feature's "Where:" line, in the rail's own words. */
export function whereLine(feature: TourFeature): string {
  return feature.where.map(placeName).join(' · ');
}

export const TOUR_FEATURES: readonly [TourFeature, ...TourFeature[]] = [
  {
    id: 'chats',
    icon: navItem('chats').icon,
    title: 'Chats',
    oneLiner: 'Give one agent a task and watch it work.',
    description:
      'Pick the agent app, the model and the folder. Watch it think and tick off its task list, then read the diff and comment on any line. With a model chosen for suggested replies, your likely next message waits in grey in the field.',
    example:
      '“Add a dark mode toggle” — the agent finds the page, edits it, runs the tests and shows the diff.',
    where: [{ view: 'chats' }],
    animated: true,
  },
  {
    id: 'agents',
    icon: Bot,
    title: 'Agent apps',
    oneLiner: '{agents}, each on your own account.',
    description:
      'Install an agent app and sign in without a terminal. Keep a work and a personal account side by side, and let an agent move to the next one when the first reaches its limit.',
    example:
      'Your work account runs out at 3 pm — the personal one picks up the same task.',
    where: [{ view: 'settings', within: 'Agent apps' }],
    animated: true,
  },
  {
    id: 'teams',
    icon: navItem('teams').icon,
    title: 'Teams',
    oneLiner: 'Several agents, each with a role.',
    description:
      'A lead takes your message and calls the others as the work needs them. Describe the job and get a team for it, or start from an example. A team is a file of its own, so you can export and share it.',
    example:
      'Planner plans, Builder builds, Reviewer checks — one message from you.',
    where: [{ view: 'agents', within: 'Teams' }],
    animated: true,
  },
  {
    id: 'dynamic',
    icon: Sparkles,
    title: 'Agents on the fly',
    oneLiner: 'Any chat can call in other agents.',
    description:
      'Ask a chat to split a big job, or let it suggest that. Unless the chat works without asking, one card shows who would do what and Start begins them all. Their results come back to the same chat, and nothing is saved to your library.',
    example: '“Split the billing fix between three agents” → one card → Start.',
    where: [{ text: 'Any chat' }],
    animated: true,
  },
  {
    id: 'command',
    icon: RadioTower,
    title: 'Manager and Needs you',
    oneLiner: 'One manager for all your chats.',
    description:
      'Talk to the Manager at the top of your chats in plain words; it starts, steers and archives chats. Needs you under it stacks what waits on you, one card at a time.',
    example:
      '“Ask billing and docs to rebase on main” — one sentence, two chats.',
    where: [{ view: 'chats' }],
    animated: true,
  },
  {
    id: 'board',
    icon: navItem('tasks').icon,
    title: 'Task board',
    oneLiner: 'A queue of tasks your agents work through.',
    description: `${PROJECT_MEANING} A task runs a chat or a team, by default on a branch and in a separate copy of its own. Autopilot takes the next one; a merged pull request closes it. Scheduled, under Tasks, starts work at the time you set.`,
    example: 'Twelve bugs, Autopilot on, and you go make coffee.',
    where: [{ view: 'tasks' }, { view: 'tasks', within: 'Scheduled' }],
    animated: true,
  },
  {
    id: 'memory',
    icon: Brain,
    title: 'Memory and knowledge',
    oneLiner: 'What agents learn stays.',
    description:
      'Shared memory keeps notes every agent can find later; Knowledge holds the guides and checklists agents read before they work.',
    example: 'Tuesday’s “use pnpm” is still known on Friday.',
    where: [
      { view: 'agents', within: 'Knowledge' },
      { view: 'settings', within: 'Memory' },
    ],
    animated: true,
  },
  {
    id: 'improve',
    icon: Lightbulb,
    title: 'Lessons and analysis',
    oneLiner: 'Geniro gets better with use.',
    description:
      'Archiving a chat keeps the lessons from what went wrong. An analysis reads a team’s runs and proposes fixes you apply with one press.',
    example:
      '“Reviewer re-reads unchanged files” → apply the fix → cheaper runs.',
    where: [
      { text: 'The menu of a chat' },
      { view: 'agents', within: 'Teams' },
    ],
    animated: true,
  },
  {
    id: 'more',
    icon: Plus,
    title: 'And more',
    oneLiner: 'Browser, pages, connections, usage and your phone.',
    description:
      'Open web pages beside a chat; agents publish live pages and rich cards; Connections lets agents work in your other tools; Usage shows spend and tokens; pair your phone to follow chats from the couch.',
    example:
      'A report your agent made opens next to the chat, and you check it from your phone.',
    where: [
      { view: 'agents', within: 'Connections' },
      { view: 'settings', within: 'Usage and Phone access' },
    ],
    animated: false,
  },
];

/** "A, B and C" from a list of names. */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) {
    return names[0] ?? '';
  }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
