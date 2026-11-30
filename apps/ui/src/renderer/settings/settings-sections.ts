import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  Bot,
  Brain,
  HardDrive,
  Puzzle,
  ScanSearch,
  ScrollText,
  Search,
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
  | 'memory'
  | 'knowledge'
  | 'search'
  | 'remote-access'
  | 'sharing'
  | 'general'
  | 'system-analysis'
  | 'storage'
  | 'changelog';

export interface SettingsNavGroup {
  readonly title: string;
  readonly sections: readonly SettingsSection[];
}

export const SETTINGS_NAV: readonly SettingsNavGroup[] = [
  {
    title: 'Agents',
    sections: ['agents', 'instructions', 'fast-actions', 'plugins'],
  },
  { title: 'What agents know', sections: ['memory', 'knowledge', 'search'] },
  { title: 'Access', sections: ['remote-access', 'sharing'] },
  {
    title: 'App',
    sections: ['general', 'system-analysis', 'storage', 'changelog'],
  },
];

export const SETTINGS_SECTIONS: readonly SettingsSection[] =
  SETTINGS_NAV.flatMap((group) => group.sections);

export const SECTION_LABEL: Record<SettingsSection, string> = {
  agents: 'Agents',
  instructions: 'Instructions',
  'fast-actions': 'Fast actions',
  plugins: 'Plugins',
  memory: 'Memory',
  knowledge: 'Knowledge',
  search: 'Search',
  'remote-access': 'Remote access',
  sharing: 'Sharing',
  general: 'General',
  'system-analysis': 'System analysis',
  storage: 'Storage',
  changelog: 'What’s new',
};

export const SECTION_ICON: Record<SettingsSection, LucideIcon> = {
  agents: Bot,
  instructions: ScrollText,
  'fast-actions': Zap,
  plugins: Puzzle,
  memory: Brain,
  knowledge: BookOpen,
  search: Search,
  'remote-access': Smartphone,
  sharing: Share2,
  general: SlidersHorizontal,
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
  memory:
    'The notes every agent shares, whatever its CLI — saved by agents as they work, or by you.',
  knowledge:
    'The documents agents read and save, whatever their CLI. How they may save is set below.',
  search:
    'How agents find notes, knowledge documents and chats — by their words and by what they mean.',
  'remote-access':
    'Serve this app to your Wi-Fi so a phone can open the same live chats — a device pairs with a code shown here.',
  sharing:
    'Share a page as an encrypted link anyone holding it can open — uploaded through your own gcloud, aws or command, never a Geniro server.',
  general: 'How the app looks and behaves. Changes are saved automatically.',
  'system-analysis':
    'An agent reads the troubled threads of a period — flags agents raised, failed tools, unmet goals — and proposes what to fix in Geniro, your agent instructions and memory.',
  storage:
    'What Geniro keeps on this Mac and how much room each part takes. Every delete asks first.',
  changelog:
    'What changed in every Geniro version, newest first. After an update Geniro opens the part you have not seen yet.',
};

export type MemoryTab = 'entries' | 'waiting' | 'lessons' | 'settings';

export const MEMORY_TAB_LABEL: Record<MemoryTab, string> = {
  entries: 'Entries',
  waiting: 'Waiting for review',
  lessons: 'Lessons',
  settings: 'Settings',
};
