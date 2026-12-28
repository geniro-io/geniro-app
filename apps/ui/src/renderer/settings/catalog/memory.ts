import { defineSettings } from '../settings-catalog';

export const MEMORY_SETTINGS = defineSettings('memory', {
  waitingForReview: {
    label: 'Waiting for you',
    words: 'waiting for review approve lessons notes',
  },
  sharedMemory: {
    label: 'Remember things between chats',
    words: 'shared memory agents keep notes',
    why: 'On: agents can save notes and look them up in later chats. Off: agents get no memory tools at all, so they neither read nor write it. Your notes stay on this Mac and you can still edit them in Settings.',
  },
  agentNotes: {
    label: 'New notes from agents',
    description: 'Ask me first holds each note until you approve it.',
    words: 'agent notes saved at once wait for my review ask me first',
    why: 'Saved at once: a note an agent writes is added straight away and agents can find it by searching. Ask me first: the note waits for you, and no agent sees it until you approve it; agents can then only add notes, not change or forget them. The same choice applies to notes made from lessons.',
  },
  learn: {
    label: 'Learn from finished chats',
    words: 'reflections lessons cost',
  },
  nativeMemoryOff: {
    label: 'Turn off the agent apps’ own memory',
    description: 'New chats use only these notes, never two notebooks.',
    words: "each CLI's own memory off native memory",
    why: 'Some agent apps keep a notebook of their own. On: new chats ignore those and use only this shared memory, so an agent never has two notebooks that disagree. Import the old notes first so you do not lose them; a successful import turns this on for you.',
  },
  reflections: {
    label: 'When',
    within: 'Learn from finished chats',
    description: 'Up to three lessons from what went wrong in a chat.',
    words: 'reflections automatically when a thread is archived lessons',
    why: "A model reads one finished chat to find lessons. When I archive a chat means it happens by itself each time you archive one, and it uses your agent's account, so it costs a little each time. Off stops that. You can still save lessons from any chat yourself.",
  },
  memoryModel: {
    label: 'Who reads them',
    within: 'Learn from finished chats',
    words: 'memory model same as the thread agent effort thinking lessons',
  },
  checkFoundLessons: {
    label: 'Second check',
    within: 'Learn from finished chats',
    description: 'Another model checks each lesson before it is saved.',
    words: 'check found lessons with model effort thinking',
  },
  lessonsCost: {
    label: 'Cost',
    within: 'Learn from finished chats',
    words: 'spend lessons today this month',
  },
  lessonsHistory: {
    label: 'Past lessons',
    within: 'Learn from finished chats',
    words: 'history lessons history undo saved to memory',
  },
  cleanUp: {
    label: 'Notes nobody uses',
    words:
      'rarely used entries clean up least used conflicts duplicates kept forgotten review',
  },
  forgetColdEntries: {
    label: 'Forget them automatically',
    words: 'forget cold entries automatically after days clean up',
    desktopOnly: true,
  },
  removeNotUseful: {
    label: 'Drop notes agents call not useful',
    description:
      'Once three more chats say so than found it helpful. Restore it for 30 days.',
    words: 'remove entries agents mark as not useful clean up',
    desktopOnly: true,
  },
  lastCleanUp: {
    label: 'Last clean-up',
    words: 'last cleanup undo forgotten',
  },
  notes: {
    label: 'Notes',
    words:
      'entries new entry new note search memory in every chat search only forgotten type scope who can read it',
  },
  import: {
    label: 'Import notes',
    description: 'Bring in what each agent app kept in its own memory.',
    words: 'import from claude cli notes',
    desktopOnly: true,
    why: "Claude and other agent apps keep their own notes in files on this Mac. Import shows you those notes and lets you pick which ones to copy into this memory. The originals are only read, never changed. A successful import also turns off the agent apps' own memory.",
  },
  export: {
    label: 'Export notes',
    words: 'export markdown file copy',
    desktopOnly: true,
  },
  forgetAll: {
    label: 'Forget all notes',
    words: 'forget all reset delete every entry',
  },
});
