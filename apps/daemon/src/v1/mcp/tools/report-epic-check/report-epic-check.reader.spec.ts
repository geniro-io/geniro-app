import { describe, expect, it } from 'vitest';

import { readReportEpicCheckArgs } from './report-epic-check.reader';

describe('readReportEpicCheckArgs', () => {
  it('reads one answer per condition and refuses an unknown verdict', () => {
    const read = (verdict: string) =>
      readReportEpicCheckArgs({
        epic: 'WEB-30',
        results: [{ criterion: 2, verdict, evidence: 'Contrast 2.9' }],
      });
    expect(read('not_met').ok).toBe(true);
    expect(read('maybe').ok).toBe(false);
  });
});
