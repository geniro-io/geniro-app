import { defineSettings } from '../settings-catalog';

export const KNOWLEDGE_SETTINGS = defineSettings('knowledge', {
  agentKnowledge: {
    label: 'Agent knowledge',
    description: 'Agents read your guides and checklists before they work.',
    hint: 'On: every agent, whichever program runs it, gets tools to search and read your documents, and a short list of them in its instructions. Off: agents do not know the documents exist; they stay here for you to read and edit. Turn it off if you want agents to work only from what you tell them in the chat.',
  },
  agentWrites: {
    label: 'Agent writes',
    hint: 'Decides what happens when an agent wants to save or change a document. Wait for my review: nothing changes until you approve it, so you see each proposal first. Saved at once: the document is written immediately and agents can find it by searching, but new chats do not list it until you turn on List it in every new chat on the document. Agents only read: agents cannot save or change documents at all. This setting only matters while Agent knowledge is on.',
  },
});
