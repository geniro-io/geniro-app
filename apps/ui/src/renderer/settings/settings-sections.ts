import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  Bot,
  Brain,
  GitCommitHorizontal,
  HardDrive,
  Mic,
  Puzzle,
  ScanSearch,
  ScrollText,
  Search,
  Server,
  Share2,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Zap,
} from 'lucide-react';

/**
 * Which pane of Settings is on screen. A union rather than an index: other
 * screens link straight to a section by name.
 */
export type SettingsSection =
  | 'agents'
  | 'instructions'
  | 'fast-actions'
  | 'plugins'
  | 'git-commits'
  | 'memory'
  | 'knowledge'
  | 'search'
  | 'remote-access'
  | 'machines'
  | 'sharing'
  | 'general'
  | 'voice'
  | 'system-analysis'
  | 'storage'
  | 'changelog';

export interface SettingsNavGroup {
  readonly title: string;
  readonly sections: readonly SettingsSection[];
}

export const SETTINGS_NAV: readonly SettingsNavGroup[] = [
  {
    title: 'App',
    sections: ['general', 'voice', 'system-analysis', 'storage', 'changelog'],
  },
  {
    title: 'Agents',
    sections: [
      'agents',
      'instructions',
      'fast-actions',
      'plugins',
      'git-commits',
    ],
  },
  { title: 'What agents know', sections: ['memory', 'knowledge', 'search'] },
  { title: 'Access', sections: ['remote-access', 'machines', 'sharing'] },
];

export const SETTINGS_SECTIONS: readonly SettingsSection[] =
  SETTINGS_NAV.flatMap((group) => group.sections);

export const SECTION_LABEL: Record<SettingsSection, string> = {
  agents: 'CLIs',
  instructions: 'Instructions',
  'fast-actions': 'Fast actions',
  plugins: 'Plugins',
  'git-commits': 'Git & commits',
  memory: 'Memory',
  knowledge: 'Knowledge',
  search: 'Search',
  'remote-access': 'Remote access',
  machines: 'Machines',
  sharing: 'Sharing',
  general: 'General',
  voice: 'Voice',
  'system-analysis': 'System analysis',
  storage: 'Storage',
  changelog: 'What’s new',
};

export const SECTION_ICON: Record<SettingsSection, LucideIcon> = {
  agents: Bot,
  instructions: ScrollText,
  'fast-actions': Zap,
  plugins: Puzzle,
  'git-commits': GitCommitHorizontal,
  memory: Brain,
  knowledge: BookOpen,
  search: Search,
  'remote-access': Smartphone,
  machines: Server,
  sharing: Share2,
  general: SlidersHorizontal,
  voice: Mic,
  'system-analysis': ScanSearch,
  storage: HardDrive,
  changelog: Sparkles,
};

/** The section's first line of content, under the page header. */
export const SECTION_LEAD: Record<SettingsSection, string> = {
  agents:
    'The coding agents Geniro runs for you, and how long they stay ready.',
  instructions: 'Words every agent reads before your first message.',
  'fast-actions':
    'Your own buttons under the composer. Each one is a name and a piece of text; pressing it writes that text into the message box.',
  plugins:
    'Panels an agent builds for a chat’s right side. Each runs a command you approved and shows its result.',
  'git-commits':
    'How your team members’ commits are marked, and what Geniro does with pull requests.',
  memory:
    'The notes every agent shares, whatever its CLI — saved by agents as they work, or by you.',
  knowledge:
    'The documents agents read and save, whatever their CLI. How they may save is set below.',
  search:
    'How agents find notes, knowledge documents and chats — by their words and by what they mean.',
  'remote-access':
    'Serve this app to your Wi-Fi so a phone can open the same live chats — a device pairs with a code shown here.',
  machines:
    'Your own machines that run Geniro while this Mac sleeps. Each opens in a window of its own.',
  sharing:
    'Share a page as an encrypted link anyone holding it can open — uploaded through your own gcloud, aws or command, never a Geniro server.',
  general: 'How the app looks and behaves. Changes are saved automatically.',
  voice:
    'Dictate messages, answers and task descriptions. Speech is turned into text on this Mac and never sent anywhere.',
  'system-analysis':
    'An agent reads the troubled threads of a period — flags agents raised, failed tools, unmet goals — and proposes what to fix in Geniro, your agent instructions and memory.',
  storage:
    'What Geniro keeps on this Mac and how much room each part takes. Every delete asks first.',
  changelog:
    'What changed in every Geniro version, newest first. After an update Geniro opens the part you have not seen yet.',
};
