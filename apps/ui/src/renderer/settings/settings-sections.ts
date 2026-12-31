import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  Blocks,
  BookOpen,
  Bot,
  Brain,
  ChartColumn,
  GitCommitHorizontal,
  HardDrive,
  KeyRound,
  Mic,
  Puzzle,
  ScanSearch,
  ScrollText,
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
  | 'remote-access'
  | 'machines'
  | 'access-keys'
  | 'sharing'
  | 'integrations'
  | 'general'
  | 'notifications'
  | 'usage'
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
    sections: [
      'general',
      'notifications',
      'voice',
      'usage',
      'storage',
      'system-analysis',
      'changelog',
    ],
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
  { title: 'What agents know', sections: ['memory', 'knowledge'] },
  {
    title: 'Access',
    sections: [
      'remote-access',
      'machines',
      'access-keys',
      'integrations',
      'sharing',
    ],
  },
];

export const SETTINGS_SECTIONS: readonly SettingsSection[] =
  SETTINGS_NAV.flatMap((group) => group.sections);

export const SECTION_LABEL: Record<SettingsSection, string> = {
  agents: 'Agent apps',
  instructions: 'Instructions',
  'fast-actions': 'Saved prompts',
  plugins: 'Plugins',
  'git-commits': 'Git and commits',
  memory: 'Memory',
  knowledge: 'Knowledge and search',
  'remote-access': 'Phone access',
  machines: 'Machines',
  'access-keys': 'Access keys',
  sharing: 'Sharing',
  integrations: 'Integrations',
  general: 'General',
  notifications: 'Notifications',
  usage: 'Usage',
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
  'remote-access': Smartphone,
  machines: Server,
  'access-keys': KeyRound,
  sharing: Share2,
  integrations: Blocks,
  general: SlidersHorizontal,
  notifications: Bell,
  usage: ChartColumn,
  voice: Mic,
  'system-analysis': ScanSearch,
  storage: HardDrive,
  changelog: Sparkles,
};

/** Set up on the Mac alone: a paired device lists none of them and draws one line in their place. */
export const MAC_ONLY_SECTIONS: readonly SettingsSection[] = [
  'voice',
  'storage',
  'sharing',
];

/** The phone's Back entry of a page a section opens inside itself. */
export const SETTINGS_PAGE_BACK_OWNER = 'settings-page';
