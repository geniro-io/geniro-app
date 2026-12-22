import { describe, expect, it } from 'vitest';

import { reportRecommendationsInstructions } from '../../mcp/tools/report-recommendations/report-recommendations.instructions';
import {
  HOST_CHART_TOOL,
  HOST_MEMORY_FORGET_TOOL,
  HOST_MEMORY_SAVE_TOOL,
  HOST_METRICS_TOOL,
  HOST_PROJECT_INSTRUCTIONS_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_RECOMMENDATION_MARKS_TOOL,
  HOST_RECOMMENDATIONS_TOOL,
  HOST_TEAM_CHANGE_TOOL,
  INSTRUCTION_FINDINGS,
  MAX_RECOMMENDATIONS_PER_TARGET,
} from '../chat.types';
import {
  builderChatAnalysisGuide,
  systemAnalysisGuide,
  teamAnalysisBrief,
  teamAnalysisGuide,
  threadAnalysisBrief,
  threadAnalysisGuide,
} from './thread-analysis-guide';

describe('threadAnalysisGuide', () => {
  it('offers no overlay items for a plain chat', () => {
    const guide = threadAnalysisGuide('chat', null, true);

    expect(guide).not.toContain('target "overlay"');
    expect(guide).not.toContain('O-1');
  });

  it('points a team thread at view=spend for what the team cost, and a plain chat at none', () => {
    expect(threadAnalysisGuide('team', null, true)).toContain('view=spend');
    expect(threadAnalysisGuide('chat', null, true)).not.toContain('view=spend');
  });

  it('offers knowledge items only while agents may write knowledge, moves first in and retires last', () => {
    for (const on of [
      threadAnalysisGuide('chat', null, true, true),
      threadAnalysisGuide('team', null, true, true),
      teamAnalysisGuide(null, true, true),
    ]) {
      expect(on).toContain('target "knowledge"');
      expect(on).toContain('K-1, K-2… for knowledge items');
      expect(on).toContain('What goes where:');
      expect(on).toContain('`movesWith`');
      const first = on.indexOf('First, knowledge items of kind add or update');
      const repo = on.indexOf('- Repo items:');
      const last = on.indexOf('Last, knowledge items of kind retire');
      expect(first).toBeGreaterThan(-1);
      expect(first).toBeLessThan(repo);
      expect(last).toBeGreaterThan(repo);
    }
    for (const off of [
      threadAnalysisGuide('chat', null, true),
      threadAnalysisGuide('team', null, true),
      teamAnalysisGuide(null, true),
    ]) {
      expect(off).not.toContain('target "knowledge"');
      expect(off).not.toContain('K-1');
      expect(off).not.toContain('kind retire');
    }
  });

  it('keeps a plain chat to repo and user changes and never names the team save', () => {
    const guide = threadAnalysisGuide('chat', null, true);

    expect(guide).toContain('Never recommend a team change');
    expect(guide).toContain('U-1, U-2');
    expect(guide).toContain('M-1, M-2');
    expect(guide).toContain('target "memory"');
    expect(guide).toContain('`source.userInstructions`');
    expect(guide).not.toContain(HOST_TEAM_CHANGE_TOOL);
    expect(guide).not.toContain('W-1');
    expect(guide).toContain(HOST_RECOMMENDATIONS_TOOL);
  });

  it("adds the user's focus as its own section, and nothing for a blank one", () => {
    expect(
      threadAnalysisGuide('chat', '  why so many reviews?  ', true),
    ).toContain(
      "## The user's focus for this analysis\n\nwhy so many reviews?",
    );
    expect(threadAnalysisGuide('chat', '   ', true)).not.toContain(
      "user's focus",
    );
  });
});

describe('threadAnalysisBrief', () => {
  it('tells the agent about the images attached to the focus, and only when there are some', () => {
    const plain = threadAnalysisBrief({ title: 'Dev Team run', kind: 'chat' });
    expect(
      threadAnalysisBrief({ title: 'Dev Team run', kind: 'chat', images: 0 }),
    ).toBe(plain);
    expect(
      threadAnalysisBrief({ title: 'Dev Team run', kind: 'chat', images: 1 }),
    ).toBe(
      `${plain}\n\nThe user attached an image to this message to show what this analysis should look at: look at it before you start, and read it together with any focus in your instructions.`,
    );
    expect(
      teamAnalysisBrief({ name: 'Dev Team', runs: 5, images: 2 }),
    ).toContain(
      'The user attached 2 images to this message to show what this analysis should look at: look at them before you start',
    );
    expect(teamAnalysisBrief({ name: 'Dev Team', runs: 5 })).not.toContain(
      'attached',
    );
  });
});

describe('teamAnalysisGuide', () => {
  it('orders a review of the whole instruction text in every team analysis, and in no other', () => {
    const review = "## The review of the team's instruction text";
    const guide = teamAnalysisGuide(null, true);

    expect(guide).toContain(review);
    expect(guide).toContain('Read view=instructions, then every page');
    for (const finding of INSTRUCTION_FINDINGS) {
      expect(guide).toContain(`   - ${finding} — `);
    }
    expect(guide).toContain('A move is ONE item');
    expect(guide).toContain("A team's instructions are always English.");
    expect(guide).toContain('Never move its text into Knowledge');
    expect(guide).toContain('Send `instructionReview.checked` with every card');
    expect(systemAnalysisGuide(true)).not.toContain(review);
    expect(threadAnalysisGuide('chat', null, true)).not.toContain(review);
  });

});

describe('teamAnalysisBrief', () => {
  it('leaves the memory target out entirely while the shared memory is off', () => {
    for (const guide of [
      threadAnalysisGuide('chat', null, false),
      threadAnalysisGuide('team', null, false),
      teamAnalysisGuide(null, false),
    ]) {
      expect(guide).not.toContain('target "memory"');
      expect(guide).not.toContain('M-1');
      expect(guide).not.toContain('Memory items:');
      expect(guide).not.toContain('memory item');
    }
    expect(threadAnalysisGuide('team', null, false)).toContain(
      'changes of six kinds',
    );
  });
});

describe('reportRecommendationsInstructions', () => {
  it('names M- ids only while the shared memory is on', () => {
    expect(reportRecommendationsInstructions(true)).toContain('M-1, M-2');
    expect(reportRecommendationsInstructions(false)).not.toContain('M-1');
  });
});

describe('analysis guides, the apply and the outcome', () => {
  const GUIDES = [
    threadAnalysisGuide('chat', null, false),
    threadAnalysisGuide('team', null, true),
    teamAnalysisGuide(null, false),
    builderChatAnalysisGuide(true, 5),
  ];

  it('offers target external to every analysis and says never to write in that repository', () => {
    for (const guide of GUIDES) {
      expect(guide).toContain('target "external"');
      expect(guide).toContain('never read or write files in that repository');
    }
  });

  it('no longer tells a team save to dry-run, since the save writes what the card approved', () => {
    for (const guide of [
      threadAnalysisGuide('team', null, false),
      teamAnalysisGuide(null, false),
    ]) {
      expect(guide).toContain(
        'call `save_team_change` ONCE with `ids` naming every selected W- item and nothing else',
      );
      expect(guide).not.toMatch(/dry[ -]?run/i);
      expect(guide).not.toContain('dryRun');
    }
  });

});

describe('the cost decomposition of a team and a system analysis', () => {
  const DECOMPOSITION = 'total cost = comparable units of work × cost per unit';
  const guides = [
    ['team', teamAnalysisGuide(null, true)],
    ['system', systemAnalysisGuide(true)],
  ] as const;

  it('leaves the guide of an ordinary thread analysis as it was', () => {
    for (const guide of [
      threadAnalysisGuide('chat', null, true),
      threadAnalysisGuide('team', null, true),
    ]) {
      expect(guide).not.toContain('comparable units of work');
      expect(guide).not.toContain('observed avoidable step');
    }
  });

});

