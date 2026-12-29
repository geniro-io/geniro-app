import { describe, expect, it } from 'vitest';

import {
  KNOWLEDGE_HANDLE_MAX_CHARS,
  KNOWLEDGE_HANDLE_PATTERN,
} from '../knowledge.types';
import { freeHandle, handleFromTitle } from './knowledge-text';

describe('handleFromTitle', () => {
  it('cuts a long name between characters, so a later move never refuses it', () => {
    const title = `a${'𠮷'.repeat(KNOWLEDGE_HANDLE_MAX_CHARS)}`;
    const handle = handleFromTitle(title);

    expect(handle).toMatch(KNOWLEDGE_HANDLE_PATTERN);
    expect([...handle]).toHaveLength(KNOWLEDGE_HANDLE_MAX_CHARS);
    expect(freeHandle(handle, new Set([handle]))).toMatch(
      KNOWLEDGE_HANDLE_PATTERN,
    );
  });
});

describe('freeHandle', () => {
  it('offers a handle the user may save when the taken one is cut right after a dash', () => {
    const taken = `${'a'.repeat(KNOWLEDGE_HANDLE_MAX_CHARS - 3)}-bc`;

    expect(freeHandle(taken, new Set([taken]))).toMatch(
      KNOWLEDGE_HANDLE_PATTERN,
    );
  });
});
