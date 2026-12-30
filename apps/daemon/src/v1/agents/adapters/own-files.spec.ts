import { describe, expect, it } from 'vitest';

import { tempDir } from '../__tests__/temp-dir';
import { freshVocabularyStore } from './__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from './claude/claude.adapter';
import { CodexAdapter } from './codex/codex.adapter';
import { CursorAcpAdapter } from './cursor-acp/cursor-acp.adapter';
import { GrokAdapter } from './grok/grok.adapter';
import { OwnFiles } from './own-files';

describe('the own files of each CLI', () => {
  it('are looked for in the home the adapter is given, and Grok has none', () => {
    const homeDir = tempDir('own-adapter-');
    const dirs = [
      new ClaudeAdapter({ homeDir }),
      new CodexAdapter({ homeDir }),
      new CursorAcpAdapter({
        homeDir,
        vocabularyStore: freshVocabularyStore(),
      }),
    ].flatMap((adapter) => adapter.ownFiles().roots.map(({ dir }) => dir));

    expect(dirs).toHaveLength(5);
    expect(dirs.filter((dir) => !dir.startsWith(homeDir))).toEqual([]);
    const grok = new GrokAdapter({ vocabularyStore: freshVocabularyStore() });
    expect(grok.ownFiles()).not.toBeInstanceOf(OwnFiles);
  });
});
