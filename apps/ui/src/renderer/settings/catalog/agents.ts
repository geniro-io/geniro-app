import { defineSettings } from '../settings-catalog';

export const AGENTS_SETTINGS = defineSettings('agents', {
  keepIdleAgent: {
    label: 'Keep an idle agent running for',
    description: 'How long a finished chat keeps its agent warm.',
    hint: "How long an agent's process, with its MCP servers, stays open after its last message. Within this time the next message starts at once and keeps its prompt cache; after it the process closes, and dev servers and similar processes its agents left running stop with it, so the next message starts them again, cold. Longer keeps chats quick but holds their memory longer; shorter frees it sooner.",
  },
  keptRunningAtOnce: {
    label: 'Agents kept running at once',
    hint: 'Each chat, and each agent of a team, keeps its process open between messages so the next one starts at once. When a new one needs room past this number, an agent that was only called by another closes first, then the one idle the longest, and the next message there starts cold, about 10–15 s slower. A chat used recently, or an agent still working, is never closed for room: Geniro goes over the number instead. More keeps more chats quick and takes more memory.',
    desktopOnly: true,
  },
  geniroTools: {
    label: 'Geniro tools',
    description:
      'Code mode gives agents one script tool that calls every Geniro tool; Classic tools lists each tool by name.',
    hint: "Code mode gives agents one script tool that calls every Geniro tool; Classic tools lists each tool by name. Applies from each chat's next turn.",
  },
  codeModeFiles: {
    label: 'Scripts read files',
    description: "A script can read, list and search the chat's files.",
    hint: "Code mode only. A script reads, lists and searches files in the chat's folders in one step, instead of one tool call per file. Off, agents read files with their own tools. Applies from each chat's next turn.",
  },
  codeModeShell: {
    label: 'Scripts run commands',
    description:
      "A script can run shell commands, within the chat's approval mode.",
    hint: "Code mode only. A script runs one-shot shell commands in the chat's folder, held to the chat's approval mode, the agent's own permission rules and Claude's Bash hooks. In Auto, a command your deny rules name is refused, and one your ask rules name or a hook asks about still asks. A command Geniro cannot read in full also asks while you have deny rules for commands, or ask rules for commands beside a deny rule of any kind. Off, agents run commands with their own shell tool. Applies from each chat's next turn.",
  },
  codeModeEdits: {
    label: 'Scripts edit files',
    description:
      "A script can edit and create files, asked like the agent's own edits.",
    hint: "Code mode only. A script changes and creates files in the chat's folders, held to the chat's approval mode, the agent's own permission rules and Claude's hooks, as the agent's own edit tools are. Off, agents edit files with their own tools. Applies from each chat's next turn.",
  },
  preventSleep: {
    label: 'Keep the Mac awake while agents work',
    description: 'No idle sleep mid-task; a closed lid still sleeps.',
    hint: 'While an agent works the Mac does not go to idle sleep; while it only waits for you, it may. A command an agent left running counts as work for an hour after its last turn. The display still turns off, and closing the lid still sleeps the Mac. Off, the Mac sleeps on its usual schedule and a working agent stops until it wakes.',
  },
});
