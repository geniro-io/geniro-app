import { defineSettings } from '../settings-catalog';

export const MEMORY_SETTINGS = defineSettings('memory', {
  waitingForReview: {
    label: 'Waiting for review',
    hint: 'What agents saved and reflections found that waits for your approval before any agent sees it.',
    tab: 'waiting',
  },
  sharedMemory: {
    label: 'Shared memory',
    tab: 'settings',
    hint: 'On: agents can save notes and look them up in later chats. Off: agents get no memory tools at all, so they neither read nor write it. Your entries stay on this Mac and you can still edit them here.',
  },
  agentNotes: {
    label: 'Agent notes',
    tab: 'settings',
    hint: 'Saved at once: a note an agent writes is added straight away and agents can find it by searching. Wait for my review: the note is held under Waiting for review, and no agent sees it until you approve it; agents can then only add notes, not change or forget them. The same choice applies to notes made from lessons.',
  },
  nativeMemoryOff: {
    label: "Each CLI's own memory off",
    tab: 'settings',
    hint: 'Some agent programs keep a notebook of their own. On: new chats ignore those and use only this shared memory, so an agent never has two notebooks that disagree. Import the old notes first so you do not lose them; a successful import turns this on for you.',
  },
  cleanUp: {
    label: 'Clean up',
    tab: 'settings',
    hint: 'Review… opens a list with four tabs: entries agents have not used for a while, pairs that repeat or contradict each other, entries you chose to keep, and forgotten ones. Nothing is forgotten until you tick entries and confirm.',
  },
  removeNotUseful: {
    label: 'Remove entries agents mark as not useful',
    tab: 'settings',
    desktopOnly: true,
    hint: 'After a chat, agents say whether each entry they read helped. When an entry has three more not-useful marks than helpful ones, Geniro forgets it by itself, even one you chose to keep. You can restore it from Forgotten for 30 days; after that it is deleted for good.',
  },
  import: {
    label: 'Import',
    tab: 'settings',
    desktopOnly: true,
    hint: "Claude and other CLIs keep their own notes in files on this Mac. Import shows you those notes and lets you pick which ones to copy into this memory. The originals are only read, never changed. A successful import also turns on Each CLI's own memory off.",
  },
  export: {
    label: 'Export',
    tab: 'settings',
    desktopOnly: true,
    hint: 'Saves your entries as one Markdown text file wherever you choose, to keep a copy or move them elsewhere. Entries you forgot are not in it.',
  },
  forgetAll: {
    label: 'Forget all',
    tab: 'settings',
    hint: 'Hides every entry from every agent at once, so memory starts empty. Nothing is deleted: each entry moves to Forgotten and Restore brings it back. You are asked to confirm first.',
  },
  reflections: {
    label: 'Reflections',
    tab: 'lessons',
    hint: "A reflection is a model reading one finished chat to find lessons. Automatically means it happens by itself whenever you archive a chat, and it uses your agent's account, so it costs a little each time. Off stops that. You can still press Reflect now on any chat.",
  },
  memoryModel: {
    label: 'Memory model',
    tab: 'lessons',
    hint: 'Which agent and model do the memory work. Same as the thread uses exactly what that chat ran with, so you need to set nothing. Choose an agent lets you pick a cheaper or different one for all reflections; the list shows only agents installed on this Mac.',
  },
  checkFoundLessons: {
    label: 'Check found lessons with',
    tab: 'lessons',
    hint: 'Turn it on to have a second model double-check each lesson before it is saved. It catches weak or wrong lessons but adds a small cost per lesson. Leave it off if you review lessons yourself anyway.',
  },
  checkedWith: {
    label: 'Checked with',
    tab: 'lessons',
    hint: "The agent and model that do the double-check. A cheaper one costs less but judges less well. Its cost is counted apart from the reflection's.",
  },
  forgetColdEntries: {
    label: 'Forget cold entries automatically',
    tab: 'settings',
    desktopOnly: true,
    hint: 'Entries nobody has read, edited or restored for the chosen number of days are moved to Forgotten once a day, so the memory does not fill up with stale notes. Nothing is deleted, entries you marked Keep are left alone, and every run can be undone from Clean up. Off does nothing on its own.',
  },
});
