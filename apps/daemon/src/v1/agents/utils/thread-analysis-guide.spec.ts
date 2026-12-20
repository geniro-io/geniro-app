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
  it('offers team, repo and user changes, and the team save, for a team thread', () => {
    const guide = threadAnalysisGuide('team', null, true);

    expect(guide).toContain('This is a TEAM thread');
    expect(guide).toContain(HOST_TEAM_CHANGE_TOOL);
    expect(guide).toContain('W-1, W-2');
    expect(guide).toContain('U-1, U-2');
    expect(guide).toContain('M-1, M-2');
    expect(guide).toContain('Recommend changes of seven kinds');
    expect(guide).toContain('view=team lists them under `userInstructions`');
    expect(guide).toContain('O-1, O-2… for overlay items');
    expect(guide).toContain('target "overlay"');
  });

  it('offers no overlay items for a plain chat', () => {
    const guide = threadAnalysisGuide('chat', null, true);

    expect(guide).not.toContain('target "overlay"');
    expect(guide).not.toContain('O-1');
  });

  it('points a team thread at view=spend for what the team cost, and a plain chat at none', () => {
    expect(threadAnalysisGuide('team', null, true)).toContain('view=spend');
    expect(threadAnalysisGuide('chat', null, true)).not.toContain('view=spend');
  });

  it("has a team thread assess each member as one run's thin sample, and a plain chat none", () => {
    const team = threadAnalysisGuide('team', null, true);
    const chat = threadAnalysisGuide('chat', null, true);

    expect(team).toContain('15. Member performance.');
    expect(team).toContain('16. Cluster by root cause');
    expect(team).toContain('One run is a thin sample');
    expect(team).toContain('and in `members` your assessment of each member');
    expect(chat).not.toContain('Member performance');
    expect(chat).not.toContain('`members`');
    expect(chat).toContain('15. Cluster by root cause');
  });

  it('has every analysis read each pull request after the run said done and ask who should have caught each later event', () => {
    const thread = threadAnalysisGuide('chat', null, true);
    const team = teamAnalysisGuide(null, true);
    const builder = builderChatAnalysisGuide(true, 5);

    expect(thread).toContain('14. PR after done. view=pr lists');
    expect(thread).toContain('In your reply, a table per pull request');
    for (const guide of [team, builder]) {
      expect(guide).toContain('17. PR after done. view=runs gives');
      expect(guide).toContain(
        '3. Pull requests after done — a table per pull request',
      );
      expect(guide).toContain('18. Cluster by root cause');
    }
    for (const guide of [thread, team, builder]) {
      expect(guide).toContain(
        '`pushes` leaves out the opening push (every head GitHub first saw within 60 s of the pull request opening)',
      );
      expect(guide).toContain('GitHub or GitLab was not read for it');
      expect(guide).toContain('write "not read", never zero');
      expect(guide).toContain('a bot reviews only outside draft');
      expect(guide).toContain('a CI job is skipped on draft');
      expect(guide).toContain(
        'names, in its `basis`, the pull-request event it explains',
      );
    }
  });

  it('tells both analyses a change the user asks for in words goes on its own card, to any team or project', () => {
    for (const guide of [
      threadAnalysisGuide('chat', null, true),
      threadAnalysisGuide('team', null, true),
      teamAnalysisGuide(null, true),
    ]) {
      const section = guide.slice(guide.indexOf('## Beyond the card'));
      expect(section).toContain('## Beyond the card');
      expect(section).toContain(HOST_PROPOSE_TEAM_TOOL);
      expect(section).toContain(HOST_PROJECT_INSTRUCTIONS_TOOL);
      expect(section).toContain('needs no Apply');
    }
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

  it('counts the kinds of change a team analysis recommends', () => {
    expect(teamAnalysisGuide(null, false)).toContain('changes of six kinds');
    expect(teamAnalysisGuide(null, true)).toContain('changes of seven kinds');
    expect(teamAnalysisGuide(null, true, true)).toContain(
      'changes of eight kinds',
    );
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

  it('applies a memory item through the memory tools, and does not retry a refusal under review', () => {
    for (const guide of [
      threadAnalysisGuide('chat', null, true),
      threadAnalysisGuide('team', null, true),
      teamAnalysisGuide(null, true),
    ]) {
      expect(guide).toContain(
        `- Memory items: add — call \`${HOST_MEMORY_SAVE_TOOL}\``,
      );
      expect(guide).toContain(
        `call \`${HOST_MEMORY_FORGET_TOOL}\` with that handle and a reason`,
      );
      expect(guide).toContain('refused UNDER_REVIEW: do not retry it');
      expect(guide).toContain('add, update or forget');
    }
  });

  it("has the analyst read the repo's own checks and place each fix on the lowest rung", () => {
    for (const kind of ['chat', 'team'] as const) {
      const guide = threadAnalysisGuide(kind, null, true);

      expect(guide).toContain(
        'Read the package.json scripts (lint, typecheck, test, check), the CI workflow and the git hooks of the working folder yourself',
      );
      expect(guide).toContain('## Where a fix belongs');
      expect(guide).toContain('1. A deterministic check');
    }
  });

  it('has every item keep to one territory, process or domain, and split one that needs both', () => {
    for (const kind of ['chat', 'team'] as const) {
      const guide = threadAnalysisGuide(kind, null, true);

      expect(guide).toContain('## Two territories: process and domain');
      expect(guide).toContain('named in `territory`');
      expect(guide).toContain('- process — how the agents work');
      expect(guide).toContain(
        '- domain — knowledge, procedures and constraints of the work itself',
      );
      expect(guide).toContain(
        'one that exists only because of this project (its scripts, its invariants, a new check enforcing a fact about it) is domain; when, whether and in what order the agents run commands and checks is process',
      );
      expect(guide).toContain('Never mix the two in one item');
      expect(guide).toContain('file two items, each with its own evidence');
    }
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
  it('names the source and where to start', () => {
    expect(threadAnalysisBrief({ title: 'Dev Team run', kind: 'team' })).toBe(
      'Analyse "Dev Team run" (a team thread): find where its time went and what in its environment would make the next run faster or less error-prone. Start with read_analyzed_thread view=overview.',
    );
  });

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
  it.each([
    ['a team analysis', teamAnalysisGuide(null, true)],
    ['a builder chat', builderChatAnalysisGuide(true, 10)],
  ])(
    'tells %s how to reach a run outside the sample, only for a concrete question and never all of them',
    (_name, guide) => {
      expect(guide).toContain('view=runs section="otherRuns"');
      expect(guide).toContain('only for a concrete question');
      expect(guide).toContain('never sweep them');
      expect(guide).toContain('Cite a row of one only from a read');
    },
  );

  it('starts from the history, then the cross-run comparison, and asks for models and the team structure', () => {
    const guide = teamAnalysisGuide(null, true);

    expect(guide).toContain('# Team analysis');
    expect(guide.indexOf('1. History. Read view=history first')).toBeLessThan(
      guide.indexOf('2. Compare the runs. Read view=runs next'),
    );
    expect(guide).toContain('7. Model effectiveness.');
    expect(guide).toContain('recommend nothing from a single sample');
    expect(guide).toContain('8. Team structure.');
    expect(guide).toContain('its `runId` and seq');
  });

  it('reads a version diff by section="diff" in its History step, which pages by section and not by offset, and names view=spend', () => {
    const guide = teamAnalysisGuide(null, true);
    const history = guide.slice(
      guide.indexOf('1. History. Read view=history first'),
      guide.indexOf('2. Compare the runs. Read view=runs next'),
    );

    expect(history).toContain('section="diff" version=N');
    expect(history).not.toContain('next.offset` when it comes in chunks');
    expect(guide).toContain('view=spend');
  });

  it('has the analyst judge the earlier changes by their runs and ask again only for what would still help a lot', () => {
    const guide = teamAnalysisGuide(null, true);

    expect(guide).toContain('3. Versions, not one pool.');
    expect(guide).toContain(
      'A problem seen only in runs older than a change that addressed it is not a finding',
    );
    expect(guide).toContain('4. Earlier changes.');
    expect(guide).toContain('helped, no effect, worse, or too few runs');
    expect(guide).toContain('kind "revert"');
    expect(guide).toContain('5. Earlier recommendations.');
    expect(guide).toContain(
      'One the user skipped or passed over (not-selected) may come back when it would still help a lot',
    );
    expect(guide).toContain(
      "never while the user's note rules it out for a reason that still holds",
    );
    expect(guide).toContain(
      'when it was offered, what the user answered and what makes it worth asking again',
    );
    expect(guide).not.toContain('Never recommend again');
    expect(guide).toContain('Set every item against view=history');
    expect(guide).toContain('when your card asks again, the id of that item');
  });

  it('puts every proposal on the card, every weak instruction mark included, and drops none for being unsure', () => {
    for (const guide of [
      teamAnalysisGuide(null, true),
      builderChatAnalysisGuide(true, 10),
    ]) {
      expect(guide).toContain('## Every proposal goes on the card');
      expect(guide).toContain('your reply proposes nothing the card lacks');
      expect(guide).toContain(
        'every weak or poor instruction-quality mark: an item that fixes it',
      );
      expect(guide).toContain(
        'is an item on the card that fixes it (Every proposal goes on the card)',
      );
      expect(guide).toContain('the id of the item that fixes it');
      expect(guide).toContain(
        "A cause that lies in a tool, Geniro's own or another, is an item for that tool, never a rule about it elsewhere",
      );
      expect(guide).toContain(
        'a task to file, something to check on the next runs, a follow-up in another repository',
      );
      expect(guide).toContain('with a low `confidence`');
      expect(guide).not.toContain('when unsure, drop it');
      expect(guide).not.toContain('fewer is better');
      expect(guide).not.toContain(
        'only a mark the runs back can become a recommendation',
      );
      expect(guide).toContain(
        `At most ${MAX_RECOMMENDATIONS_PER_TARGET} items per target`,
      );
    }
    const thread = threadAnalysisGuide('chat', null, true);
    expect(thread).toContain('## Every proposal goes on the card');
    expect(thread).not.toContain('instruction-quality mark');
  });

  it('files a code change only Geniro or a tool could make as an external item, never only words', () => {
    const guide = teamAnalysisGuide(null, true);

    expect(guide).toContain(
      "Instructions, checks, rules and skills in the runs' own repository are repo items.",
    );
    expect(guide).toContain(
      'a fix only the app or a tool the runs use could make — is an external item, never only words in your reply',
    );
    expect(guide).toContain('Geniro itself included');
    expect(guide).not.toContain(
      "Anything in the runs' own repository is a repo item.",
    );
  });

  it('offers team, repo and user changes and the team save', () => {
    const guide = teamAnalysisGuide(null, true);

    expect(guide).toContain('W-1, W-2');
    expect(guide).toContain('U-1, U-2');
    expect(guide).toContain('M-1, M-2');
    expect(guide).toContain('target "memory"');
    expect(guide).toContain(HOST_TEAM_CHANGE_TOOL);
    expect(guide).toContain('## Two territories: process and domain');
    expect(guide).toContain('## Where a fix belongs');
  });

  it("has the analyst mark every member's usefulness and quality, and name the items that carry out each verdict but keep", () => {
    for (const guide of [
      teamAnalysisGuide(null, true),
      builderChatAnalysisGuide(true, 10),
    ]) {
      expect(guide).toContain('9. Member performance.');
      expect(guide).toContain('Usefulness (1–5)');
      expect(guide).toContain('Quality (1–5)');
      expect(guide).toContain(
        'When the runs give too little to judge a mark, leave it null and say why in the summary — never guess a number',
      );
      for (const verdict of [
        'keep when',
        'tune when',
        'reconfigure when',
        'replace when',
        'remove when',
      ]) {
        expect(guide).toContain(verdict);
      }
      expect(guide).toContain(
        'Every verdict but keep names the items on this card that carry it out',
      );
      expect(guide).toContain(
        "a project's overlay beats the team, so a model it sets is changed there",
      );
      expect(guide).toContain('`members[].assessments`');
      expect(guide).not.toContain('userVerdict');
      expect(guide).toContain(
        'a change measured worse is a case for undoing it',
      );
      expect(guide).toContain('view=history `members[].changes`');
      expect(guide).toContain(
        'one tuned twice with no gain is a case for replace or remove',
      );
      expect(guide).toContain(
        "Its `members` are every member's figures over every run",
      );
      expect(guide).not.toContain('One run is a thin sample');
    }
  });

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

  it('has the review compare the whole text and what each member receives, by priority', () => {
    const guide = teamAnalysisGuide(null, true);

    for (const rule of [
      'once as a whole, rule against rule whoever it belongs to, and once as each member receives it',
      'a later part outranks an earlier one',
      'Every such text ends in an item that writes it in English',
      'goes in whole in English, its meaning kept',
    ]) {
      expect(guide).toContain(rule);
    }
  });

  it('has a tidied text keep every limit, stay in the team and stay in sight of who hands the work out', () => {
    const guide = teamAnalysisGuide(null, true);

    for (const rule of [
      'Keep every limit, threshold, prohibition, approval condition, command, path and required report field',
      'leave that member the line saying when to hand it out',
      'the text added where it goes and every old copy removed',
      "Never move its text into Knowledge, a project's instructions or a project's overlay to shorten it",
      'never leave a line that needs a document outside the team',
    ]) {
      expect(guide).toContain(rule);
    }
  });

  it("has the analyst measure every agent's instructions and grade them on five marks", () => {
    const guide = teamAnalysisGuide(null, true);

    expect(guide).toContain('10. Instruction size. Read view=team');
    expect(guide).toContain('`instructionSizes`');
    expect(guide).toContain('`inThisRun`');
    expect(guide).toContain('`freshSessionBase`');
    expect(guide).toContain('`cliRemainderTokens`');
    expect(guide).toContain('`inWindowTokens`');
    expect(guide).toContain('`firstRequestLessCliTotalTokens`');
    expect(guide).toContain('unknown, never zero');
    expect(guide).toContain('11. Instruction quality.');
    for (const mark of [
      'clear (',
      'specific (',
      'consistent (',
      'lean (',
      'followed (',
    ]) {
      expect(guide).toContain(mark);
    }
  });

  it('asks the reply for what the card does not draw, section by section, before the card, and nothing the card does', () => {
    const guide = teamAnalysisGuide(null, true);
    const report = guide.indexOf('## The report');
    const send = guide.indexOf('## What to send');
    const sections = [
      '1. Versions and earlier changes — a table per version that has runs',
      '2. Outcomes — a table per run, newest first: its questions to the user',
      '3. Pull requests after done — a table per pull request',
      "4. Models — your verdict on each agent's model and effort",
      '5. Instruction size — a table per agent',
      '6. Instruction quality — a table per agent',
      '7. The one change that matters most',
    ].map((section) => guide.indexOf(section, report));

    expect(report).toBeGreaterThan(-1);
    expect(sections).not.toContain(-1);
    expect([...sections].sort((a, b) => a - b)).toEqual(sections);
    expect(sections.at(-1)!).toBeLessThan(send);
    expect(guide).toContain(
      'Never repeat those in your reply: no scorecard, chart or table of them.',
    );
    expect(guide).not.toContain(HOST_METRICS_TOOL);
    expect(guide).not.toContain(HOST_CHART_TOOL);
    expect(guide).not.toContain('Time per run — a table');
    expect(guide).toContain('write "not measured" for a null');
    expect(guide.slice(send)).toContain(
      '1. The report above, whole, in your reply',
    );
    expect(guide).not.toContain('A short summary in your reply');
  });

  it('has the analyst hand sub-agents a fresh, narrow brief, never a fork of its conversation', () => {
    for (const [guide, ownReads] of [
      [teamAnalysisGuide(null, true), 'view=history, view=runs and view=team'],
      [
        builderChatAnalysisGuide(true, 10),
        'view=history, view=runs and view=team',
      ],
      [threadAnalysisGuide('team', null, true), 'view=overview'],
    ] as const) {
      expect(guide).toContain(`Sub-agents. Read ${ownReads} yourself`);
      expect(guide).toContain(
        'never one that starts from a copy of your conversation (a fork)',
      );
      expect(guide).toContain(
        "Re-read yourself every row you cite from a sub-agent's report.",
      );
    }
  });

  it('files again what a replaced card left unanswered', () => {
    const guide = teamAnalysisGuide(null, true);

    expect(guide).toContain(
      'unanswered (its card was replaced before the user applied anything from it)',
    );
    expect(guide).toContain(
      'An unanswered one was never decided: file it again when the runs still call for it.',
    );
  });

  it("adds the user's focus as its own section", () => {
    expect(teamAnalysisGuide(' cheaper reviews ', true)).toContain(
      "## The user's focus for this analysis\n\ncheaper reviews",
    );
  });
});

describe('systemAnalysisGuide', () => {
  it('reads who made each call and since when scripts are told apart, and never judges a tool called from scripts by its direct calls', () => {
    const guide = systemAnalysisGuide(false);

    expect(guide).toContain('(`script`: the calls an `execute` script made');
    expect(guide).toContain("inside the CLI's own code mode (`cliScript`)");
    expect(guide).toContain(
      'Before `originsSince` the calls made inside scripts sit among the direct ones',
    );
    expect(guide).toContain('never propose removing it for those');
  });

  it('judges code mode by the turn comparison within one agent and model, leaving out groups with too few turns', () => {
    const guide = systemAnalysisGuide(false);

    expect(guide).toContain("3. Scripts and turns. The digest's `scriptTurns`");
    expect(guide).toContain(
      'within one agent and model only, never by call counts',
    );
    expect(guide).toContain('a group marked `tooFew` is not compared');
    expect(guide.indexOf('3. Scripts and turns.')).toBeLessThan(
      guide.indexOf('4. Earlier proposals.'),
    );
  });
});

describe('teamAnalysisBrief', () => {
  it('names the team, how many runs, and where to start', () => {
    expect(teamAnalysisBrief({ name: 'Dev Team', runs: 5 })).toBe(
      "Analyse the team \"Dev Team\" across its 5 latest runs: explain where its runs' time and money went and why, how useful each agent's work was and how well it held up, how large and how good each agent's instructions are, how its agents' models fit their work, and how the earlier changes to it worked out, and find what in the team or its environment would make the next runs faster, cheaper or less error-prone. Review the team's instruction text as well, whatever the runs show: what it says twice, against itself, to the wrong members or not in English. Start with read_analyzed_thread view=history, then view=runs.",
    );
    expect(teamAnalysisBrief({ name: 'Dev Team', runs: 1 })).toContain(
      'across its latest run:',
    );
  });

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

  it('offers project-instruction items everywhere, applied through their own save on the description-free instructions', () => {
    for (const guide of [
      threadAnalysisGuide('chat', null, false),
      threadAnalysisGuide('team', null, true),
      teamAnalysisGuide(null, true),
    ]) {
      expect(guide).toContain('target "project"');
      expect(guide).toContain('P-1, P-2');
      expect(guide).toContain('Read view=project');
      expect(guide).toContain(
        `- Last, project items: read view=project, then call \`${HOST_PROJECT_INSTRUCTIONS_TOOL}\``,
      );
      expect(guide).toContain("Never change the project's description");
      expect(
        guide.indexOf('for every selected item but the project items'),
      ).toBeGreaterThan(-1);
      expect(
        guide.indexOf('for every selected item but the project items'),
      ).toBeLessThan(guide.indexOf('- Last, project items:'));
      expect(guide).toContain(
        "end your turn at once; the verdict arrives as your next message — mark that project's items then",
      );
    }
    expect(builderChatAnalysisGuide(true, 5)).toContain(
      `- Last, project items not on that card: read view=project, then call \`${HOST_PROJECT_INSTRUCTIONS_TOOL}\``,
    );
    expect(builderChatAnalysisGuide(true, 5)).toContain(
      'but the project items and the items on the card, marked once its verdict arrives',
    );
  });
});

describe('reportRecommendationsInstructions', () => {
  it('names M- ids only while the shared memory is on', () => {
    expect(reportRecommendationsInstructions(true)).toContain('M-1, M-2');
    expect(reportRecommendationsInstructions(false)).not.toContain('M-1');
  });

  it('names P- ids for project instructions whatever the memory says', () => {
    for (const memory of [true, false]) {
      expect(reportRecommendationsInstructions(memory)).toContain(
        'P-1, P-2… for the instructions of the project',
      );
    }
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

  it('has the apply file each external item as a task and mark it with the card key', () => {
    for (const guide of [
      threadAnalysisGuide('team', null, false),
      teamAnalysisGuide(null, false),
    ]) {
      expect(guide).toContain('Call `create_task` once per item');
      expect(guide).toContain(
        "Mark it applied with the card's key in the note",
      );
    }
  });

  it('tells a later analysis that an external item marked applied was filed, not done', () => {
    const guide = teamAnalysisGuide(null, false);

    expect(guide).toContain(
      'An external item marked applied had its card filed, not its work done',
    );
    expect(guide).toContain('`get_task` with the key in its note');
  });

  it('asks for one item, one decision in every analysis', () => {
    for (const guide of GUIDES) {
      expect(guide).toContain('One item, one decision:');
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

  it('puts a builder chat’s project items on its proposal card with recommendation_ids', () => {
    const guide = builderChatAnalysisGuide(true, 5);

    expect(guide).toContain(
      'project items of a project that runs this team by default',
    );
    expect(guide).toContain('with `recommendation_ids` naming each');
  });

  it('records no outcome before the card is recorded', () => {
    expect(teamAnalysisGuide(null, false)).toContain(
      'Record no outcome (`record_outcome`) before the receipt says the card is recorded',
    );
  });

  it('calls record_outcome once every selected item is marked, verdicts included', () => {
    for (const guide of [
      threadAnalysisGuide('team', null, false),
      teamAnalysisGuide(null, false),
    ]) {
      expect(guide).toContain(
        'Once every selected item is marked, verdicts included, call `record_outcome`',
      );
      expect(
        guide.indexOf('Once every selected item is marked'),
      ).toBeGreaterThan(guide.indexOf(`\`${HOST_RECOMMENDATION_MARKS_TOOL}\``));
    }
  });
});

describe('the cost decomposition of a team and a system analysis', () => {
  const DECOMPOSITION = 'total cost = comparable units of work × cost per unit';
  const guides = [
    ['team', teamAnalysisGuide(null, true)],
    ['system', systemAnalysisGuide(true)],
  ] as const;

  it.each(guides)(
    'the %s guide has one plain-language decomposition naming the unit, the scope and the missing data',
    (_kind, guide) => {
      expect(guide.split(DECOMPOSITION)).toHaveLength(2);
      for (const part of [
        'Name the unit',
        'the scope it covers',
        'the data that is missing',
        'extra work',
        'repeated work',
        'idle time',
        'a different price per unit',
        'say which of the four is still unknown',
        'The split says where the cost went, never why',
      ]) {
        expect(guide).toContain(part);
      }
    },
  );

  it.each(guides)(
    'the %s guide asks a claimed saving for the observed avoidable step, in the bar and in the decomposition',
    (_kind, guide) => {
      const bar = guide.slice(guide.indexOf('- Counterfactual:'));
      const counterfactual = bar.slice(0, bar.indexOf('- Generality'));

      expect(counterfactual).toContain(
        'For a saving you claim, show the observed avoidable step it removes',
      );
      expect(counterfactual).not.toContain(
        'and show the observed avoidable step',
      );
      expect(guide).toContain(
        'A saving you claim shows the observed avoidable step it removes',
      );
    },
  );

  it.each([
    ['team', guides[0][1]],
    ['builder chat', builderChatAnalysisGuide(true, 3)],
  ])(
    'the %s guide lets a finding the team’s own text alone shows keep its sources, with no run, no seq and no saving',
    (_kind, guide) => {
      const bar = guide.slice(guide.indexOf('- Evidence:'));

      expect(bar.slice(0, bar.indexOf('- Generality'))).toContain(
        'A finding in the team’s instruction text stands on its `sources` instead and needs no row',
      );
      expect(bar.slice(0, bar.indexOf('- Generality'))).toContain(
        'a finding the team’s own text alone shows keeps its `sources`, cites no run or seq it did not read and claims no saving',
      );
    },
  );

  it('lets a defect only the flags name stand without a claimed saving in the system guide', () => {
    const guide = guides[1][1];
    const bar = guide.slice(guide.indexOf('- Evidence:'));

    expect(bar.slice(0, bar.indexOf('- Generality'))).toContain(
      'a defect only the flags name claims no saving and needs none',
    );
  });

  it('leaves the guide of an ordinary thread analysis as it was', () => {
    for (const guide of [
      threadAnalysisGuide('chat', null, true),
      threadAnalysisGuide('team', null, true),
    ]) {
      expect(guide).not.toContain('comparable units of work');
      expect(guide).not.toContain('observed avoidable step');
    }
  });

  it('opens the team report with it, ahead of its first section', () => {
    const guide = guides[0][1];

    const formula = guide.indexOf(DECOMPOSITION);
    const firstSection = guide.indexOf('1. Versions and earlier changes');

    expect(formula).toBeGreaterThanOrEqual(0);
    expect(firstSection).toBeGreaterThanOrEqual(0);
    expect(formula).toBeLessThan(firstSection);
  });

  it('opens what the system analysis sends with it, ahead of the card', () => {
    const guide = guides[1][1];
    const send = guide.indexOf('## What to send');

    const formula = guide.indexOf(DECOMPOSITION);
    const card = guide.indexOf('2. Then call');

    expect(send).toBeGreaterThanOrEqual(0);
    expect(formula).toBeGreaterThan(send);
    expect(card).toBeGreaterThanOrEqual(0);
    expect(formula).toBeLessThan(card);
  });
});

describe('systemAnalysisGuide — scripts and turns', () => {
  const guide = systemAnalysisGuide(false);
  const step = guide.slice(
    guide.indexOf('3. Scripts and turns.'),
    guide.indexOf('4. Earlier proposals.'),
  );

  it('sets the workload beside the price inside each agent and model cohort', () => {
    for (const part of [
      'requests per turn',
      'actions per turn (`actions` ÷ `turns`)',
      'actions per request',
      'tokens',
      'cost',
      'working time per turn',
      'share of failed calls',
      'a missing figure is "not measured"',
    ]) {
      expect(step).toContain(part);
    }
  });

  it('says what a dearer script turn can mean only if the cohort shows more actions', () => {
    expect(step).toContain(
      'If script turns did more actions in this cohort, a dearer turn can reflect more work, not a worse turn',
    );
    expect(step).not.toContain('usually does far more actions');
  });

  it('calls a difference between unlike turns descriptive only', () => {
    expect(step).toContain(
      'compare like tasks or like action bands when the runs give them; otherwise call the difference descriptive only',
    );
  });

  it('never recommends turning scripts off from the cost of a turn alone, and files the measured avoidable operation apart from the workload difference', () => {
    expect(step).toContain(
      'Never recommend turning scripts off, or file a G- item against them, from cost per turn alone',
    );
    expect(step).toContain(
      'show the measured avoidable operation (the repeated call, the over-read or the wasted wait, with its thread and seq) apart from the workload difference',
    );
  });

  it('no longer sends a plain cost difference to a G- item about code mode', () => {
    expect(guide).not.toContain(
      'Where scripts cost more turns, tokens, money or failures than plain turns, or save them, file a G- item about code mode, citing the groups.',
    );
  });
});
