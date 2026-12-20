import { describe, expect, it } from 'vitest';

import {
  CAUSE_BEFORE_FIX,
  DRIFTED_DOCUMENTS_FIX,
  JUDGEMENT_FIX,
  TOOL_FIX_FIRST,
} from '../../agents/utils/instruction-policy';
import {
  builderChatAnalysisGuide,
  systemAnalysisGuide,
  teamAnalysisGuide,
  threadAnalysisGuide,
} from '../../agents/utils/thread-analysis-guide';
import { lessonsCheckGuide } from './lessons-check-guide';
import { lessonsReflectionGuide } from './lessons-reflection-guide';

const timesIn = (text: string, part: string): number =>
  text.split(part).length - 1;

const ANALYSES: [string, string][] = [
  ['a chat thread analysis', threadAnalysisGuide('chat', null, true, true)],
  ['a team thread analysis', threadAnalysisGuide('team', null, true, true)],
  ['a team analysis', teamAnalysisGuide(null, true, true)],
  ['a builder chat', builderChatAnalysisGuide(true, 10, true)],
  ['a system analysis', systemAnalysisGuide(true)],
  ['a lessons reflection', lessonsReflectionGuide(true)],
];

describe('where a fix belongs, said once in every guide that recommends one', () => {
  it.each([...ANALYSES, ['a lessons check', lessonsCheckGuide(true)]] as [
    string,
    string,
  ][])(
    '%s carries the tool rule and the judgement rule exactly once',
    (_, guide) => {
      expect(timesIn(guide, TOOL_FIX_FIRST)).toBe(1);
      expect(timesIn(guide, JUDGEMENT_FIX)).toBe(1);
    },
  );

  it.each(ANALYSES)(
    '%s names the cause before the fix and how drifted copies are settled',
    (_, guide) => {
      expect(timesIn(guide, CAUSE_BEFORE_FIX)).toBe(1);
      expect(timesIn(guide, DRIFTED_DOCUMENTS_FIX)).toBe(1);
      expect(guide.indexOf(CAUSE_BEFORE_FIX)).toBeLessThan(
        guide.indexOf(TOOL_FIX_FIRST),
      );
    },
  );

  it.each(ANALYSES.slice(0, 4))(
    '%s files a tool fix as an item for the tool, never the example it learned from',
    (_, guide) => {
      expect(guide).toContain(
        "On this card that is an external item for the tool's own repository",
      );
      expect(guide).not.toContain(
        'marking the pull request ready and waiting for the bots and CI before saying done',
      );
      expect(guide).not.toContain(
        'A correction the user had to make is a rule or a check the agent lacked.',
      );
    },
  );

  it('keeps a reflection from turning a tool mistake into a lesson', () => {
    const guide = lessonsReflectionGuide(true);
    expect(guide).toContain(
      'A reflection cannot change a tool: propose no lesson about how to use one',
    );
    expect(guide).toContain(
      'the description and the answers of the tool it was using',
    );
  });
});
