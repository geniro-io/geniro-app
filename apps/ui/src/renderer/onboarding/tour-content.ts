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
      'Pick the agent, model and folder. Watch its thinking, its task list and the diff it writes; review the changes and comment on any line. With a model chosen for suggested replies, your likely next message waits in grey in the field.',
    example:
      '“Add a dark mode toggle” — the agent finds the page, edits it, runs the tests and shows the diff.',
    where: [{ view: 'chats' }],
    animated: true,
  },
  {
    id: 'agents',
    icon: Bot,
    title: 'Your agents',
    oneLiner: '{agents}, through their own CLIs.',
    description:
      'Install and sign in from the app. Keep several accounts as profiles, and give one agent a pool of setups that takes over when one hits its limit.',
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
      'A lead takes your message and calls the others as the work needs them. Teams are YAML files you can edit, export and share.',
    example:
      'Planner plans, Builder builds, Reviewer checks — one message from you.',
    where: [{ view: 'agents', within: 'Teams' }],
    animated: true,
  },
  {
    id: 'dynamic',
    icon: Sparkles,
    title: 'Team on the fly',
    oneLiner: 'Ask any chat for a team.',
    description:
      'The chat proposes a team for the job; press Start and the same chat becomes that team. Nothing is saved to your library.',
    example:
      '“Have a team ship the billing fix” → a plan with three agents → Start.',
    where: [{ text: 'Any chat' }],
    animated: true,
  },
  {
    id: 'command',
    icon: RadioTower,
    title: 'Manager and Needs you',
    oneLiner: 'One manager for all your threads.',
    description:
      'Talk to the manager at the top of your chats in plain words; it starts, steers and archives threads. Needs you above it stacks what waits on you, one card at a time.',
    example:
      '“Ask billing and docs to rebase on main” — one sentence, two threads.',
    where: [{ view: 'chats' }],
    animated: true,
  },
  {
    id: 'board',
    icon: navItem('tasks').icon,
    title: 'Task board',
    oneLiner: 'A queue of tasks your agents work through.',
    description: `${PROJECT_MEANING} A card runs a chat or a team, by default on a branch and in a worktree of its own. Autopilot takes the next card; a merged pull request closes it.`,
    example: 'Twelve bug cards, Autopilot on, and you go make coffee.',
    where: [{ view: 'tasks' }],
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
    where: [{ view: 'knowledge' }, { view: 'settings', within: 'Memory' }],
    animated: true,
  },
  {
    id: 'improve',
    icon: Lightbulb,
    title: 'Lessons and analysis',
    oneLiner: 'Geniro gets better with use.',
    description:
      'Archiving a thread files lessons from what went wrong. An analysis reads a team’s runs and proposes fixes you apply with one press.',
    example:
      '“Reviewer re-reads unchanged files” → apply the fix → cheaper runs.',
    where: [{ text: 'Thread menu' }, { text: 'Team page' }],
    animated: true,
  },
  {
    id: 'more',
    icon: Plus,
    title: 'And more',
    oneLiner: 'Browser, pages, usage and your phone.',
    description:
      'Open web pages beside a chat; agents publish live pages and rich cards; Usage shows spend, tokens and CPU per thread; pair your phone to follow chats from the couch.',
    example:
      'A report your agent made opens next to the chat, and you check it from your phone.',
    where: [
      { view: 'chats' },
      { view: 'settings', within: 'Usage' },
      { view: 'settings', within: 'Phone access' },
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
