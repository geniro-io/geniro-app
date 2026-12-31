import { defineSettings } from '../settings-catalog';

export const AGENTS_SETTINGS = defineSettings('agents', {
  apps: {
    label: 'Installed agent apps',
    words:
      'cli clis install reinstall update version check again re-check sign in sign out',
  },
  accounts: {
    label: 'Accounts of an agent app',
    words:
      'configuration configurations profile default setup config directory folder colour add account mcp servers to bring along',
  },
  programLocation: {
    label: 'Program location',
    words: 'binary path auto-detect on path browse more settings',
  },
  preventSleep: {
    label: 'Keep the Mac awake',
    description: 'A closed lid still sleeps.',
    words: 'keep the mac awake while agents work prevent sleep',
    why: 'While an agent works the Mac does not go to idle sleep; while it only waits for you, it may. A command an agent left running counts as work for an hour after its last reply. The display still turns off, and closing the lid still sleeps the Mac. Off, the Mac sleeps on its usual schedule and a working agent stops until it wakes.',
  },
  keepIdleAgent: {
    label: 'Keep an idle agent ready for',
    description: 'After that it closes, and the next message starts it again.',
    words: 'keep an idle agent running for minutes warm kept running',
    why: "How long an agent's process, with its connections, stays open after its last message. Within this time the next message starts at once and keeps its prompt cache; after it the process closes, and dev servers and similar processes its agents left running stop with it, so the next message starts them again, cold. Longer keeps chats quick but holds their memory longer; shorter frees it sooner.",
  },
  keptRunningAtOnce: {
    label: 'Agents on standby',
    words: 'agents kept running at once use automatic memory',
    desktopOnly: true,
  },
  agentsAtOnce: {
    label: 'Agents at the same time',
    description: 'How many called agents work at once in one chat.',
    help: 'When an agent calls more teammates than this, the rest wait and start as others finish. The agent you write to is not counted, nor one that waits for an answer. The number applies to every team and to chats already at work; nobody is stopped when you lower it.\n\nAgents on standby, set on the Mac, is another number: finished agents kept open in all chats together, so that they answer at once.',
    words: 'limit parallel concurrent agents at once no limit team',
  },
  geniroTools: {
    label: 'Use Geniro’s tools',
    description: 'Scripts do several things in one step.',
    words: 'geniro tools code mode classic tools scripts one by one',
  },
  codeModeFiles: {
    label: 'Read files',
    words: 'scripts read files',
  },
  codeModeEdits: {
    label: 'Edit files',
    words: 'scripts edit files',
  },
  codeModeShell: {
    label: 'Run commands',
    words: 'scripts run commands shell bash',
  },
});

/** The "?" of the group of script rights: what a script may do and what holds it. */
export const SCRIPT_RIGHTS_HELP = [
  "With scripts, an agent does several things in Geniro in one step: it writes a short script that calls Geniro's tools. One by one, it calls each tool by name. A change applies from each chat's next message.",
  "Reading covers the chat's folders. Edits and commands are asked for the way the agent's own are: they follow the chat's permissions, the agent app's own rules and Claude's hooks. With permissions set to don't ask, a command your deny rules name is still refused, and one your ask rules name still asks. A command Geniro cannot read in full also asks while you have deny rules for commands, or ask rules for commands beside a deny rule of any kind.",
  'With one of them off, agents do that with their own tools.',
];
