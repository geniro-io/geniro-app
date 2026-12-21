import { describe, expect, it } from 'vitest';

import type {
  ChatRunTextMatch,
  PullRequestLifecycle,
  RunPullRequestOutcomes,
} from '../chat.types';
import { doneMarksOf } from './pull-request-done-marks';
import { lifecycleSummary } from './pull-request-lifecycle';

const ref = { owner: 'acme', repo: 'app', number: 8700 };

const row = (seq: number, text: string): ChatRunTextMatch => ({
  seq,
  member_id: 'senior',
  created_at: Date.parse('2026-11-20T09:00:00Z') + seq * 1000,
  text,
});

const outcomes: RunPullRequestOutcomes = {
  owner: 'acme',
  repo: 'app',
  number: 8700,
  url: 'https://github.com/acme/app/pull/8700',
  changesRequestedRounds: 0,
  msToAccepted: null,
  outcomes: [
    {
      seq: 90,
      at: '2026-11-20T10:00:00.000Z',
      draft: false,
      reviewRounds: 1,
      acceptance: 'accepted',
      questionsAsked: 0,
      summary: null,
      nodeId: 'manager',
    },
    {
      seq: 40,
      at: '2026-11-20T09:30:00.000Z',
      draft: true,
      reviewRounds: 0,
      acceptance: 'not_yet',
      questionsAsked: 0,
      summary: null,
      nodeId: 'manager',
    },
  ],
};

describe('doneMarksOf', () => {
  it('takes the first recorded outcome and every delivery block naming the pull request', () => {
    const marks = doneMarksOf(ref, outcomes, [
      row(
        12,
        'DONE CHECK\nPR: #8700 https://github.com/acme/app/pull/8700 · draft: yes',
      ),
      row(55, 'DELIVERY REPORT — #8700 is ready for review'),
    ]);

    expect(marks).toEqual([
      {
        seq: 12,
        at: '2026-11-20T09:00:12.000Z',
        source: 'done_check',
        memberId: 'senior',
      },
      {
        seq: 40,
        at: '2026-11-20T09:30:00.000Z',
        source: 'record_outcome',
        memberId: 'manager',
      },
      {
        seq: 55,
        at: '2026-11-20T09:00:55.000Z',
        source: 'delivery_report',
        memberId: 'senior',
      },
    ]);
  });

  it('leaves out a block about another pull request and prose that only mentions a done check', () => {
    const marks = doneMarksOf(ref, undefined, [
      row(3, 'DONE CHECK\nPR: #87001 https://github.com/acme/app/pull/87001'),
      row(4, 'DONE CHECK\nPR: #12 https://github.com/acme/app/pull/12'),
      row(5, 'the done check for #8700 is still missing'),
      row(6, 'DELIVERY REPORT for acme/app&#8700;'),
    ]);

    expect(marks).toEqual([]);
  });

  it('marks a GitLab merge request done by its address or its !N, and not by a #N, which is an issue there', () => {
    const merge = {
      owner: 'acme',
      repo: 'app',
      number: 42,
      url: 'https://gitlab.example.com/acme/app/-/merge_requests/42',
      kind: 'gitlab' as const,
      host: 'gitlab.example.com',
      path: 'acme/app',
    };

    const marks = doneMarksOf(merge, undefined, [
      row(
        2,
        'DONE CHECK\nPR: !42 https://gitlab.example.com/acme/app/-/merge_requests/42',
      ),
      row(3, 'DELIVERY REPORT — !42 is ready for review'),
      row(4, 'DELIVERY REPORT — #42 is a ticket'),
      row(5, 'DELIVERY REPORT — !421 is another'),
    ]);

    expect(marks.map((mark) => mark.seq)).toEqual([2, 3]);
  });

  describe('a report naming several pull requests', () => {
    const pr = (number: number) => ({
      owner: 'geniro-io',
      repo: 'geniro-app',
      number,
    });
    const at = (seq: number, iso: string, text: string): ChatRunTextMatch => ({
      seq,
      member_id: 'engineer',
      created_at: Date.parse(iso),
      text,
    });
    const seqs = (number: number, rows: ChatRunTextMatch[]) =>
      doneMarksOf(pr(number), undefined, rows).map((mark) => mark.seq);

    const ownReportOf1066 = at(
      13696,
      '2026-12-19T06:23:24Z',
      [
        '**Report on B2: the draft PR is open.**',
        '',
        '- **Draft PR:** https://github.com/geniro-io/geniro-app/pull/1066',
        '',
        '## DONE CHECK',
        '- **Checks:** pnpm full-check exit 0',
        '',
        '## Overlaps',
        '- **#1065** (`fix/daemon-data-small-fixes`): shares `chat.types.ts`, different places',
        '',
        '## Visibility',
        'Nothing user-visible.',
      ].join('\n'),
    );
    const ownReportOf1065 = at(
      30962,
      '2026-12-19T07:34:50Z',
      [
        'Fury, all nine items of the card are done.',
        '',
        '- **PR:** https://github.com/geniro-io/geniro-app/pull/1065, draft.',
        '',
        '## DONE CHECK',
        '- **HEAD:** cc22c05e3',
      ].join('\n'),
    );

    it('marks only the report its own pull request, never one listed under Overlaps', () => {
      const rows = [ownReportOf1066, ownReportOf1065];

      expect(seqs(1066, rows)).toEqual([13696]);
      expect(seqs(1065, rows)).toEqual([30962]);
    });

    it("counts after done only what came after the pull request's own report", () => {
      const lifecycle: PullRequestLifecycle = {
        state: 'open',
        isDraft: true,
        headSha: 'd645ed6',
        headRef: 'fix/daemon-data-small-fixes',
        createdAt: '2026-12-19T05:00:00Z',
        readyAt: null,
        readyEvents: [],
        draftedAt: [],
        mergedAt: null,
        closedAt: null,
        mergeable: 'MERGEABLE',
        pushes: [
          { sha: 'd645ed6', at: '2026-12-19T07:19:32Z', force: false },
          { sha: 'e1', at: '2026-12-19T08:00:00Z', force: false },
        ],
        reviewThreads: [],
        changesRequested: [],
        failedChecks: [],
        skippedWhileDraft: [],
        truncated: [],
        actionsRunsRead: true,
        unread: [],
      };

      const summary = lifecycleSummary(
        { lifecycle },
        doneMarksOf(pr(1065), undefined, [ownReportOf1066, ownReportOf1065]),
      );

      expect(summary).toMatchObject({
        lifecycle: {
          afterDone: {
            doneSeq: 30962,
            doneAt: '2026-12-19T07:34:50.000Z',
            pushes: 1,
          },
        },
      });
    });

    it('leaves out neighbours nested under an overlaps label and a list of the other open pull requests', () => {
      const rows = [
        at(
          16239,
          '2026-12-19T06:30:58Z',
          [
            '## B4: draft PR [#1068](https://github.com/geniro-io/geniro-app/pull/1068) is open',
            '',
            '### DONE CHECK',
            '- **Review:** Senior self-review.',
            '- **Overlaps (Пересечения):**',
            '  - #1067 — shares `team-executor.service.ts`, different places.',
            '  - #1065 — shares `code-mode.service.ts`.',
            '- **Checks:** exit 0',
          ].join('\n'),
        ),
        at(
          26493,
          '2026-12-19T07:12:50Z',
          [
            'Both cards are done.',
            '',
            '- **Draft PR:** https://github.com/geniro-io/geniro-app/pull/1075, MERGEABLE',
            '',
            '## DONE CHECK',
            '- HEAD 9a3f37a6f',
            '',
            '## Overlaps',
            '',
            '- #1073 (`fix/phone-touch-reach`) also edits `Chats.tsx`, different places.',
            '- No shared code with the other open PRs (#1065, #1067–#1072, #1074).',
          ].join('\n'),
        ),
        at(
          16684,
          '2026-12-19T06:32:41Z',
          'GEN-903 is fixed.\n\n- **PR:** https://github.com/geniro-io/geniro-app/pull/1067\n\n## DONE CHECK\n- ok',
        ),
      ];

      expect(seqs(1068, rows)).toEqual([16239]);
      expect(seqs(1067, rows)).toEqual([16684]);
      expect(seqs(1075, rows)).toEqual([26493]);
      expect(seqs(1073, rows)).toEqual([]);
      expect(seqs(1072, rows)).toEqual([]);
      expect(seqs(1065, rows)).toEqual([]);
    });

    it('leaves out dependencies and history named by a label line', () => {
      const rows = [
        at(
          5,
          '2026-12-19T08:00:00Z',
          [
            'DONE CHECK',
            'PR: #1090 https://github.com/geniro-io/geniro-app/pull/1090',
            '**Stack parent:** #1089',
            '**Depends on:** #1088 and #1087',
            '**History:** #1086 was merged into develop before this.',
          ].join('\n'),
        ),
      ];

      expect(seqs(1090, rows)).toEqual([5]);
      for (const other of [1089, 1088, 1087, 1086]) {
        expect(seqs(other, rows)).toEqual([]);
      }
    });

    it('takes the pull request the opening sentence names, whatever else the report lists', () => {
      const rows = [
        at(
          7,
          '2026-12-19T09:00:00Z',
          [
            'The composer no longer jumps. Draft PR: https://github.com/geniro-io/geniro-app/pull/1100. CI is green.',
            '',
            '## DONE CHECK',
            '- merge-tree is clean with develop, #1087, #1089 and #1097.',
          ].join('\n'),
        ),
      ];

      expect(seqs(1100, rows)).toEqual([7]);
      expect(seqs(1097, rows)).toEqual([]);
    });

    it("keeps several self-contained reports in one message, each its own pull request's", () => {
      const rows = [
        at(
          9,
          '2026-12-19T10:00:00Z',
          [
            'Two builds are ready.',
            '',
            '## B1',
            '- **PR:** https://github.com/geniro-io/geniro-app/pull/1101',
            '### DONE CHECK',
            '- **Overlaps:** #1103 shares `menu.tsx`, different places.',
            '',
            '## B2',
            '- **PR:** https://github.com/geniro-io/geniro-app/pull/1102',
            '### DONE CHECK',
            '- **Overlaps:** none',
          ].join('\n'),
        ),
      ];

      expect(seqs(1101, rows)).toEqual([9]);
      expect(seqs(1102, rows)).toEqual([9]);
      expect(seqs(1103, rows)).toEqual([]);
    });

    it('gives no text mark to any pull request a report heading names together, and keeps a recorded outcome', () => {
      const rows = [
        at(
          21,
          '2026-12-19T12:00:00Z',
          '## DELIVERY REPORT — #1198 and #1199\n\nBoth are ready.',
        ),
        at(
          22,
          '2026-12-19T12:01:00Z',
          '## DONE CHECK — https://github.com/geniro-io/geniro-app/pull/1198 and https://github.com/geniro-io/geniro-app/pull/1199\n\n- checks green',
        ),
      ];
      const recorded: RunPullRequestOutcomes = {
        owner: 'geniro-io',
        repo: 'geniro-app',
        number: 1198,
        url: 'https://github.com/geniro-io/geniro-app/pull/1198',
        changesRequestedRounds: 0,
        msToAccepted: null,
        outcomes: [
          {
            seq: 30,
            at: '2026-12-19T12:30:00.000Z',
            draft: false,
            reviewRounds: 0,
            acceptance: 'not_yet',
            questionsAsked: 0,
            summary: null,
            nodeId: 'manager',
          },
        ],
      };

      expect(seqs(1199, rows)).toEqual([]);
      expect(
        doneMarksOf(pr(1198), recorded, rows).map((mark) => [
          mark.seq,
          mark.source,
        ]),
      ).toEqual([[30, 'record_outcome']]);
    });

    it('shows no mark when a report names several pull requests and none as its own', () => {
      const rows = [
        at(
          11,
          '2026-12-19T11:00:00Z',
          'DONE CHECK passed for the batch: #1104 and #1106 are both green.',
        ),
      ];

      expect(seqs(1104, rows)).toEqual([]);
      expect(seqs(1106, rows)).toEqual([]);
    });
  });
});
