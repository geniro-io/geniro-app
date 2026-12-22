import { describe, expect, it } from 'vitest';

import type { AcpEndedDelegate } from '../../acp/acp-driver';
import { cursorDelegateWakePrompt } from './cursor-delegate-wake.utils';

const ended = (over: Partial<AcpEndedDelegate> = {}): AcpEndedDelegate => ({
  label: 'Bugs review',
  outcome: 'completed',
  durationMs: 192_000,
  finalText: 'Found 2 bugs.',
  recordPath: '/home/.cursor/projects/x/agent-transcripts/a/a.jsonl',
  ...over,
});

describe('cursorDelegateWakePrompt', () => {
  it.each([false, true])(
    'keeps tracking loss distinct from finished work in a mixed batch: %s',
    (mixed) => {
      const lost = ended({
        label: 'Lost review',
        outcome: 'untracked',
        finalText: null,
        recordPath: null,
      });
      const text = cursorDelegateWakePrompt(mixed ? [ended(), lost] : [lost]);
      expect(text).toContain(
        '## Lost review — is untracked (it may still be running)',
      );
      expect(text).toContain('No final report was received');
      expect(text).toContain(
        'Do not assume an untracked sub-agent has finished',
      );
      expect(text).not.toContain('background sub-agents have finished');
      expect(text).not.toContain('background sub-agent has finished');
      expect(text).not.toContain('undefined');
      if (mixed) {
        expect(text).toContain('Found 2 bugs.');
      }
    },
  );

  it('cuts a long report and points at the transcript for the rest', () => {
    const text = cursorDelegateWakePrompt([
      ended({ finalText: `${'x'.repeat(30_000)}TAIL-MARKER` }),
    ]);

    expect(text).not.toContain('TAIL-MARKER');
    expect(text).toContain(
      '[… cut here — the rest is in the transcript above]',
    );
  });

  it('bounds the reports of a wide fan-out together, not only one by one', () => {
    const text = cursorDelegateWakePrompt(
      Array.from({ length: 10 }, (_, index) =>
        ended({ label: `Reviewer ${index}`, finalText: 'y'.repeat(19_000) }),
      ),
    );

    expect(text.length).toBeLessThan(90_000);
    // Every delegate is still NAMED, even past the budget.
    expect(text).toContain('## Reviewer 9 — finished');
  });
});
