import { describe, expect, it } from 'vitest';

import {
  cliQuestionNamesPagesText,
  MAX_QUESTION_ATTACHMENTS,
  pagesNamedIn,
  questionAttachmentsOf,
  type QuestionWords,
} from './question-attachments';

const page = (artifactId: string, title: string, version = 1) => ({
  artifactId,
  title,
  version,
});

const asking = (question: string): QuestionWords => ({
  questions: [{ question, options: [{ label: 'Yes' }] }],
});

const WHERE: [string, QuestionWords][] = [
  [
    'the card title',
    {
      title: 'Ship the Launch plan?',
      questions: [{ question: 'Which one?', options: [{ label: 'Yes' }] }],
    },
  ],
  ['a question', asking('Ship the Launch plan?')],
  [
    'a header',
    {
      questions: [
        {
          question: 'Which one?',
          header: 'Launch plan',
          options: [{ label: 'Yes' }],
        },
      ],
    },
  ],
  [
    'an option label',
    {
      questions: [
        { question: 'Which one?', options: [{ label: 'Launch plan' }] },
      ],
    },
  ],
  [
    'an option description',
    {
      questions: [
        {
          question: 'Which one?',
          options: [{ label: 'Yes', description: 'The Launch plan itself' }],
        },
      ],
    },
  ],
];

describe('questionAttachmentsOf', () => {
  it('attaches nothing when the agent passed no page, whatever the run published', () => {
    expect(
      questionAttachmentsOf(
        [],
        [page('plan', 'Launch plan'), page('chart', 'Quarterly chart')],
      ),
    ).toEqual({ attachments: [] });
  });

  it('attaches exactly the pages passed, in the order given', () => {
    const fields = questionAttachmentsOf(
      ['b-page', 'a-page'],
      [
        page('a-page', 'Alpha sheet'),
        page('b-page', 'Beta sheet'),
        page('c-page', 'Gamma sheet'),
      ],
    );
    expect(fields).toEqual({
      attachments: [
        {
          kind: 'artifact',
          artifactId: 'b-page',
          title: 'Beta sheet',
          version: 1,
        },
        {
          kind: 'artifact',
          artifactId: 'a-page',
          title: 'Alpha sheet',
          version: 1,
        },
      ],
    });
  });

  it('attaches a page passed twice once, at its newest version', () => {
    expect(
      questionAttachmentsOf(['plan', 'plan'], [page('plan', 'Launch plan', 3)])
        .attachments,
    ).toEqual([
      {
        kind: 'artifact',
        artifactId: 'plan',
        title: 'Launch plan',
        version: 3,
      },
    ]);
  });

  it('never attaches a page the run did not publish', () => {
    expect(
      questionAttachmentsOf(
        ['elsewhere', 'plan'],
        [page('plan', 'Launch plan')],
      ).attachments,
    ).toEqual([
      {
        kind: 'artifact',
        artifactId: 'plan',
        title: 'Launch plan',
        version: 1,
      },
    ]);
  });

  it('caps the pages at three', () => {
    const pages = ['one', 'two', 'three', 'four'].map((id) =>
      page(`page-${id}`, `Sheet ${id}`),
    );
    const fields = questionAttachmentsOf(
      pages.map((p) => p.artifactId),
      pages,
    );
    expect(fields.attachments).toHaveLength(MAX_QUESTION_ATTACHMENTS);
  });
});

describe('pagesNamedIn', () => {
  it('names a page by its full title inside quote marks, whatever the case and the dash', () => {
    expect(
      pagesNamedIn(
        asking('страница плана «plan - onboarding practice tour», версия 5'),
        [page('plan-page', 'Plan — Onboarding Practice Tour')],
      ).map((named) => named.artifactId),
    ).toEqual(['plan-page']);
  });

  it('names a page whose title has other quote marks and spacing than the words', () => {
    expect(
      pagesNamedIn(asking('Ship the Plan "Onboarding" tour?'), [
        page('plan-page', 'Plan “Onboarding”  tour'),
      ]).map((named) => named.artifactId),
    ).toEqual(['plan-page']);
  });

  it('names a page by its id as a whole token, never inside a longer one', () => {
    const pages = [page('plan-page', 'Sheet')];
    expect(
      pagesNamedIn(asking('Use plan-page, not the other?'), pages).map(
        (named) => named.artifactId,
      ),
    ).toEqual(['plan-page']);
    expect(
      pagesNamedIn(asking('Use plan-page-b or my plan-pages?'), pages),
    ).toEqual([]);
  });

  it('never names a page by an id shorter than eight characters, which reads as an ordinary word', () => {
    expect(
      pagesNamedIn(asking('Which plan do you prefer?'), [
        page('plan', 'Sheet'),
      ]),
    ).toEqual([]);
    expect(
      pagesNamedIn(asking('Open the reporter?'), [
        page('reporter', 'Sheet'),
      ]).map((named) => named.artifactId),
    ).toEqual(['reporter']);
  });

  it('names a page by its title only from eight characters up', () => {
    expect(
      pagesNamedIn(asking('Use Plan Ab?'), [page('short', 'Plan Ab')]),
    ).toEqual([]);
    expect(
      pagesNamedIn(asking('Use Plan Abc?'), [page('eight', 'Plan Abc')]).map(
        (named) => named.artifactId,
      ),
    ).toEqual(['eight']);
  });

  it.each(WHERE)('names a page the words mention in %s', (_where, words) => {
    expect(
      pagesNamedIn(words, [page('launch', 'Launch plan')]).map(
        (named) => named.artifactId,
      ),
    ).toEqual(['launch']);
  });

  it('names the pages in listing order, whatever order the words name them', () => {
    expect(
      pagesNamedIn(asking('Beta sheet, then Alpha sheet?'), [
        page('a-page', 'Alpha sheet'),
        page('b-page', 'Beta sheet'),
        page('c-page', 'Gamma sheet'),
      ]).map((named) => named.artifactId),
    ).toEqual(['a-page', 'b-page']);
  });
});

describe('cliQuestionNamesPagesText', () => {
  it('names each page by its title and id, and the artifacts list to pass instead', () => {
    const text = cliQuestionNamesPagesText([
      page('plan-page', 'Launch plan'),
      page('chart-page', 'Quarterly chart'),
    ]);
    expect(text).toContain("«Launch plan» ('plan-page')");
    expect(text).toContain("«Quarterly chart» ('chart-page')");
    expect(text).toContain("artifacts: ['plan-page', 'chart-page']");
  });

  it('offers no ready list for more pages than a card shows, naming them all instead', () => {
    const text = cliQuestionNamesPagesText([
      page('plan-page', 'Launch plan'),
      page('chart-page', 'Quarterly chart'),
      page('report-page', 'Quarterly report'),
      page('review-page', 'Review notes'),
    ]);
    expect(text).toContain("geniro's ask_user_question");
    expect(text).toContain(
      "needs 4: 'plan-page', 'chart-page', 'report-page', 'review-page'.",
    );
    expect(text).not.toContain('artifacts: [');
  });
});
