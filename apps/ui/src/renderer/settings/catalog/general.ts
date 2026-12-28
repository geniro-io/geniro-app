import { primaryKeys } from '../../../shared/shortcuts';
import { defineSettings } from '../settings-catalog';

export const GENERAL_SETTINGS = defineSettings('general', {
  theme: {
    label: 'Theme',
    description: 'Light, dark, or follow macOS.',
    hint: 'Pick a colour theme for the whole app. System follows the light or dark appearance of macOS and switches with it, for example at sunset.',
  },
  keyboardShortcuts: {
    label: 'All shortcuts',
    hint: `Geniro uses the same keys as Claude Code: ${primaryKeys('new-thread')} opens a new thread, ${primaryKeys('close-thread')} closes the open one, ${primaryKeys('next-thread')} and ${primaryKeys('previous-thread')} move between threads, ${primaryKeys('toggle-sidebar')} shows or hides the chat list, ${primaryKeys('terminal')} opens the terminal. Show all lists every one; ${primaryKeys('shortcuts')} opens the same list from anywhere.`,
  },
  runOnboarding: {
    label: 'Run onboarding again',
    description:
      'Walk through setup from the first step. Your settings stay as they are.',
    hint: 'Opens the setup you saw on first launch, from its first step: bringing your work in, the tour, agents, profiles, settings and where to start. Every step shows what is set now, and nothing changes unless you change it there. Close setup takes you back at any step.',
  },
  practice: {
    label: 'Practice with sample items',
    description:
      'Seven short steps on sample items: threads, a project, a team and its rules.',
    hint: 'Makes three sample threads in a folder of their own and opens a practice beside Chats. Each step ticks when you really do it: pin, colour and group a thread, make a project, save a setup, use a team in the project and give it a rule of its own. Nothing of yours changes. At the end, or here, Remove sample items deletes only what the practice made.',
    desktopOnly: true,
  },
  notifications: {
    label: 'Show system notifications',
    description: 'A banner when an agent asks you something or finishes.',
    hint: 'On, macOS shows a banner when an agent asks you a question or finishes its turn; clicking the banner opens that chat. You get none for the chat you are looking at, or for a turn you stopped yourself. Which events count is set under Notify me about; other notices, such as a missed scheduled run or a finished download, follow this switch alone. Off, Geniro posts nothing and you see news only when you look at the app.',
  },
  notifyQuestion: {
    label: 'Questions',
    description: 'An agent asks you something and waits.',
    hint: 'A banner when an agent stops on a question card, or a team waits for you to continue it after a crash. Off, the thread still waits for you in the list and the Inbox.',
  },
  notifyApproval: {
    label: 'Approvals',
    description: 'An agent needs your permission to go on.',
    hint: 'A banner when an agent stops for a yes or no: a command, an edit or a new site. Off, the card still waits in the thread and the Inbox.',
  },
  notifyDecision: {
    label: 'Decisions',
    description: 'A thread leaves you something to decide.',
    hint: 'A banner when an agent notifies you itself, or ends its turn with something only you can decide, check or do. Off, a finish that needs you posts nothing, even with Finished threads on.',
  },
  notifyFinished: {
    label: 'Finished threads',
    description: 'A turn ends and nothing waits on you.',
    hint: 'A banner when an agent ends its turn and asks nothing of you. A turn you stopped yourself never posts one.',
  },
  notifyFailed: {
    label: 'Failed threads',
    description: 'A turn ends with an error.',
    hint: 'A banner with the reason when a turn fails.',
  },
  notifyMonitor: {
    label: 'Monitor reports',
    description: 'An agent answers what its running monitor printed.',
    hint: 'A monitor is a background command that wakes the agent with what it prints. On, every such answer posts a banner while the command still runs, which can be many. Off, you hear once the command has ended and the agent finishes.',
  },
  notifyPlugin: {
    label: 'Plugin messages',
    description: 'A plugin writes to you in the manager’s chat.',
    hint: 'A banner when a plugin you approved leaves a message in the manager’s chat, with its name and how many items it holds, never their words. Clicking it opens that chat. Off, the message still waits there.',
  },
  dockBadge: {
    label: 'Show a count on the Dock icon',
    description: 'How many cards wait in your Inbox.',
    hint: "The number on Geniro's Dock icon is the Inbox's own count: questions, approvals, decisions, failed and finished threads, and reviews. It goes away once nothing waits. macOS draws it only while Geniro is allowed to notify.",
    desktopOnly: true,
  },
  recentNotifications: {
    label: 'Recent notifications',
    description: 'The last 20 since Geniro started: sent or not, and why.',
    hint: 'Every notification Geniro had to post, newest first. Sent means macOS took it; a Focus or the banner style in macOS settings can still keep it off the screen. Not sent names the switch, or that you were looking at the thread. The Mac posts every one of them; a paired phone shows this same list.',
  },
  resourceAlerts: {
    label: 'Warn about memory and disk use',
    description:
      'A warning before a runaway command or a full disk slows the Mac.',
    hint: "Geniro watches how much memory each chat's processes (the agent, its tools, servers it started) take, how fast that grows, and how much memory and disk the Mac has left. Past a limit it shows a strip at the top of the window and posts a notification naming the chat, so you can stop it before the Mac slows down. Off, Geniro stops reading these figures at all.",
    desktopOnly: true,
  },
  delivery: {
    label: 'macOS permission',
    hint: "macOS does not tell Geniro whether notifications are allowed, only whether it took one. This row shows that last answer. Send a test posts one banner right now; the first time, macOS may ask for permission instead of showing it.\n\nIf nothing appears, macOS settings opens the place where Geniro's notifications are allowed or silenced.",
    desktopOnly: true,
  },
  collapseToolSteps: {
    label: 'Keep intermediate steps collapsed',
    hint: "While an agent works it runs many small steps: reading files, running commands, editing code. On, those steps start folded so you see the agent's words first; one press opens any group. Off, every step is shown open. Nothing is hidden or lost either way.",
  },
  historyPageSize: {
    label: 'Items loaded at a time',
    hint: 'A long chat is not loaded all at once. This is how many items open with the chat, and how many more arrive each time you scroll to the top. Bigger shows more history right away but opens long chats more slowly. Counts and badges always cover the whole chat, whatever you pick.',
  },
  suggestedReplies: {
    label: 'Suggested replies',
    description: 'A grey draft of your next message once an agent finishes.',
    hint: 'When an agent finishes and the message field is empty, a model guesses what you would write next and shows it there in grey. Tab or → puts it in the field, on a phone the Use button does; Esc hides it. Nothing is ever sent by itself. Often there is no guess worth showing, and the field stays as it is. Only the thread you are looking at is read.',
  },
  suggestedRepliesWriter: {
    label: 'Written by',
    hint: "Which model writes the suggestions. Geniro never picks one for you: until you do, none are written. The model gets the words of the conversation, both yours and the agent's, without commands, their output or files, and each guess is paid for by the account it runs on. One model for every thread sends the words of every agent's threads to that one model.",
  },
  archivedChats: {
    label: 'Archived chats',
    description: 'Delete archived chats for good after a while, or keep them.',
    hint: 'Archived chats are kept until you delete them. Pick a period here and Geniro deletes each archived chat for good once it has been archived that long — its conversation, files and history. Keep for ever never deletes anything on its own. The clock starts when you archived the chat, not when you last used it.',
  },
  checkForUpdates: {
    label: 'Check for updates automatically',
    description:
      'Tells you when a new version exists; never installs by itself.',
    hint: 'On, Geniro asks its public release page whether a newer version exists when it starts and every few minutes after, and tells you when one does. It never installs or restarts by itself: you press Update now, then Restart now. Off, it checks only when you press Check now.',
  },
  updateChannel: {
    label: 'Update channel',
    description:
      'Stable gets tested releases; Beta gets every change as soon as it is merged.',
    hint: 'Stable offers only stable releases, a few times a month, each with its own release note. Beta also offers a beta after every change that is merged, so you see new features first and may meet rough edges. Switching back from Beta never installs an older version: Geniro stays on the beta it has and moves to the next stable release that includes it.',
    desktopOnly: true,
  },
  updateStatus: {
    label: 'Status',
    hint: "Where Geniro's own update stands: up to date, a new version available, downloading, or ready to restart. Check now asks right away; Update now downloads and installs the new version; Restart now closes Geniro, with every running agent, and opens the new version.",
  },
  remoteWork: {
    label: 'Remote work (experimental)',
    description: 'Run Geniro on machines of your own and open them from here.',
    hint: 'On, Settings gets a Machines page: add a Linux machine that runs Geniro as a service, and open its chats in a window of their own. This Mac then keeps an SSH connection to each machine you added, with your own ssh command and keys. Off, nothing of it shows and nothing connects; the machines you added stay in the list for when you turn it on again.',
    desktopOnly: true,
  },
  daemonInspect: {
    label: 'Attach a debugger to the daemon',
    hint: "For developers. Geniro's background service — the part that runs agents and stores chats — is started so Chrome DevTools can attach to it and step through its code. Switching it restarts that service. While it is on, any program on this Mac could run code inside Geniro, so leave it off unless you are debugging Geniro itself.",
    desktopOnly: true,
  },
});
