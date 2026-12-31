import { defineSettings } from '../settings-catalog';

export const KNOWLEDGE_SETTINGS = defineSettings('knowledge', {
  agentKnowledge: {
    label: 'Agents can read your documents',
    words: 'agent knowledge guides checklists',
    why: 'On: every agent, whichever CLI runs it, gets tools to search and read your documents, and a short list of them in its instructions. Off: agents do not know the documents exist; they stay here for you to read and edit. Turn it off if you want agents to work only from what you tell them in the chat.',
  },
  agentWrites: {
    label: 'What agents write',
    words:
      'agent writes documents saved at once wait for my review ask me first agents only read',
  },
  documents: {
    label: 'Your documents',
    words: 'open knowledge documents',
  },
});
