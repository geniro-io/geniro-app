import { describe, expect, it } from 'vitest';

import {
  KNOWLEDGE_BEFORE_SAVING,
  KNOWLEDGE_MOVING,
  KNOWLEDGE_READING_FIRST,
  KNOWLEDGE_SEARCHING,
  PLACEMENT,
} from '../../agents/utils/instruction-policy';
import type { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { ownStore } from '../../machines/__tests__/own-store';
import {
  CALL,
  ordinaryChat,
  ownPlacesOnly,
  projectChat,
} from './__tests__/knowledge-tool-fixtures';
import { EXECUTE_INDEX_BUDGET_CHARS } from './execute/execute.instructions';
import { knowledgeReadInstructions } from './knowledge-read/knowledge-read.instructions';
import { knowledgeItemInstructions } from './knowledge-save/knowledge-save.instructions';
import { KnowledgeSaveTool } from './knowledge-save/knowledge-save.tool';
import { knowledgeSearchInstructions } from './knowledge-search/knowledge-search.instructions';

const knowledge = ownStore({
  enabled: true,
  agentsMayWrite: true,
}) as unknown as KnowledgeService;

describe('the knowledge tools tell the area and the duplicate rules from one source', () => {
  it('builds each description from the shared policy, so a direct call and a script read the same words', () => {
    const save = new KnowledgeSaveTool(knowledge, ownPlacesOnly(), {
      carryOut: () => Promise.reject(new Error('unused')),
    }).list(CALL)[0]?.description;
    expect(save).toContain(KNOWLEDGE_BEFORE_SAVING);
    expect(save).toContain(PLACEMENT.knowledge);
    expect(save).toContain(KNOWLEDGE_MOVING);
    expect(knowledgeSearchInstructions()).toContain(KNOWLEDGE_SEARCHING);
    expect(knowledgeReadInstructions()).toContain(KNOWLEDGE_READING_FIRST);
  });

  it("keeps knowledge_save's longest description inside what a CLI passes on", () => {
    for (const gates of [ownPlacesOnly(), ordinaryChat(), projectChat()]) {
      const description =
        new KnowledgeSaveTool(knowledge, gates, {
          carryOut: () => Promise.reject(new Error('unused')),
        }).list(CALL)[0]?.description ?? '';
      expect(
        description.length + knowledgeItemInstructions().length,
      ).toBeLessThan(EXECUTE_INDEX_BUDGET_CHARS);
    }
  });
});
