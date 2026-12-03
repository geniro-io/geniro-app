import type {
  KnowledgeAgentWrites,
  MemorySettings,
} from '../../shared/contracts';

/** Settings → Memory → Agent notes, as its segmented control words them. */
export const MEMORY_AGENT_WRITES: readonly {
  id: MemorySettings['agentWrites'];
  label: string;
}[] = [
  { id: 'active', label: 'Saved at once' },
  { id: 'pending', label: 'Wait for my review' },
];

/** Settings → Knowledge → agents' writes, as its segmented control words them. */
export const KNOWLEDGE_AGENT_WRITES: readonly {
  id: KnowledgeAgentWrites;
  label: string;
}[] = [
  { id: 'direct', label: 'Saved at once' },
  { id: 'review', label: 'Wait for my review' },
  { id: 'off', label: 'Agents only read' },
];

/** Settings → Memory → Lessons, when reflections run, as its select words them. */
export const REFLECTION_MODES = [
  { value: 'off', label: 'Off' },
  { value: 'auto', label: 'Automatically when a thread is archived' },
];
