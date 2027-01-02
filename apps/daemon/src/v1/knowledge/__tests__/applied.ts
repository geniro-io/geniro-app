import { type KnowledgeSaveOutcome } from '../knowledge.types';

export const applied = (outcome: KnowledgeSaveOutcome) => {
  if (outcome.kind !== 'applied') {
    throw new Error(`expected applied, got ${JSON.stringify(outcome)}`);
  }
  return outcome.document;
};
