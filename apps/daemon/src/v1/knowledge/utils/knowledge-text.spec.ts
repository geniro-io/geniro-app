import { describe, expect, it } from 'vitest';

import {
  KNOWLEDGE_HANDLE_MAX_CHARS,
  KNOWLEDGE_HANDLE_PATTERN,
} from '../knowledge.types';
import { freeHandle } from './knowledge-text';

describe('freeHandle', () => {
  it('offers a handle the user may save when the taken one is cut right after a dash', () => {
    const taken = `${'a'.repeat(KNOWLEDGE_HANDLE_MAX_CHARS - 3)}-bc`;

    expect(freeHandle(taken, new Set([taken]))).toMatch(
      KNOWLEDGE_HANDLE_PATTERN,
    );
  });
});
