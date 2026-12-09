import { describe, expect, it } from 'vitest';

import {
  HOST_QUESTION_TOOL,
  MAX_HOST_QUESTION_OPTIONS,
  MAX_HOST_QUESTIONS,
  MAX_QUESTION_HEADER_LENGTH,
} from '../chat.types';
import {
  deferredAnswerMessage,
  HOST_MCP_SERVER_NAME,
  hostCardQuestions,
  hostMcpServerNamesOf,
  hostQuestionTextOverflow,
  isHostMcpServerName,
  isHostQuestionCall,
  legacyHostMcpServerName,
  MAX_HOST_OPTION_DESCRIPTION_LENGTH,
  MAX_HOST_OPTION_LABEL_LENGTH,
  MAX_HOST_QUESTION_TEXT_LENGTH,
  MAX_HOST_QUESTION_TITLE_LENGTH,
  readHostQuestions,
} from './host-question';

describe('geniro’s own MCP server name', () => {
  const RUN = '75a31aea-0000-0000-0000-000000000000';

  it('is one name for every run, carrying no run id', () => {
    expect(HOST_MCP_SERVER_NAME).toBe('geniro');
  });

  it('still names the per-run form older rows carry, for their readers', () => {
    expect(legacyHostMcpServerName(RUN)).toBe('geniro-75a31aea');
    expect(hostMcpServerNamesOf(RUN)).toEqual(['geniro', 'geniro-75a31aea']);
  });

  it.each(['geniro', 'geniro-75a31aea'])(
    'recognises %s as geniro’s',
    (name) => {
      expect(isHostMcpServerName(name)).toBe(true);
    },
  );

  it.each([
    'geniro_linear',
    'geniro-mine',
    'geniro-75a31aea0',
    'Geniro',
    'linear',
  ])('does not take %s for geniro’s', (name) => {
    expect(isHostMcpServerName(name)).toBe(false);
  });
});

describe('hostCardQuestions', () => {
  it('projects geniro’s own questions into the card, option by option', () => {
    expect(
      hostCardQuestions([
        {
          question: 'Ship it?',
          header: 'Release',
          multiSelect: true,
          options: [{ label: 'Yes', description: 'now' }, { label: 'No' }],
        },
        { question: 'Anything else?', options: [] },
      ]),
    ).toEqual([
      {
        question: 'Ship it?',
        header: 'Release',
        multiSelect: true,
        options: [
          { label: 'Yes', description: 'now', preview: null },
          { label: 'No', description: null, preview: null },
        ],
      },
      {
        question: 'Anything else?',
        header: null,
        multiSelect: false,
        options: [],
      },
    ]);
  });
});

describe('readHostQuestions', () => {
  it('reads a well-formed call', () => {
    expect(
      readHostQuestions({
        questions: [
          {
            question: 'Which database?',
            header: 'DB',
            multiSelect: true,
            options: [
              { label: 'Postgres', description: 'What we run in prod' },
              { label: 'SQLite' },
            ],
          },
        ],
      }),
    ).toEqual([
      {
        question: 'Which database?',
        header: 'DB',
        multiSelect: true,
        options: [
          { label: 'Postgres', description: 'What we run in prod' },
          { label: 'SQLite' },
        ],
      },
    ]);
  });

  it('accepts a bare string option, which is what a model reaches for first', () => {
    const [question] = readHostQuestions({
      questions: [{ question: 'Ship it?', options: ['Yes', 'No'] }],
    });
    expect(question?.options).toEqual([{ label: 'Yes' }, { label: 'No' }]);
  });

  it('drops a question with no options — the card would have nothing to press', () => {
    expect(
      readHostQuestions({
        questions: [
          { question: 'Anything?', options: [] },
          { question: 'Anything?', options: [{ label: '   ' }] },
          { question: 'Real?', options: [{ label: 'Yes' }] },
        ],
      }).map((q) => q.question),
    ).toEqual(['Real?']);
  });

  it('answers nothing for a shape it cannot read, rather than throwing across the transport', () => {
    expect(readHostQuestions({})).toEqual([]);
    expect(readHostQuestions({ questions: 'ask me' })).toEqual([]);
    expect(
      readHostQuestions({ questions: [null, 7, { question: '' }] }),
    ).toEqual([]);
  });

  it('truncates past the caps instead of refusing a real question', () => {
    const parsed = readHostQuestions({
      questions: Array.from({ length: MAX_HOST_QUESTIONS + 3 }, (_, i) => ({
        question: `Q${i}`,
        options: Array.from(
          { length: MAX_HOST_QUESTION_OPTIONS + 4 },
          (_, j) => ({ label: `O${j}` }),
        ),
      })),
    });
    expect(parsed).toHaveLength(MAX_HOST_QUESTIONS);
    expect(parsed[0]?.options).toHaveLength(MAX_HOST_QUESTION_OPTIONS);
  });

  it('truncates every TEXT field to its cap — the count caps alone bounded nothing', () => {
    // Four questions of eight options each could still carry megabytes: the
    // card, the transcript row and `Run.pendingQuestion` all hold whatever the
    // model sent.
    const [question] = readHostQuestions({
      questions: [
        {
          question: 'q'.repeat(MAX_HOST_QUESTION_TEXT_LENGTH + 50),
          options: [
            {
              label: 'l'.repeat(MAX_HOST_OPTION_LABEL_LENGTH + 50),
              description: 'd'.repeat(MAX_HOST_OPTION_DESCRIPTION_LENGTH + 50),
            },
            'b'.repeat(MAX_HOST_OPTION_LABEL_LENGTH + 50),
          ],
        },
      ],
    });
    expect(question?.question).toHaveLength(MAX_HOST_QUESTION_TEXT_LENGTH);
    expect(question?.options[0]?.label).toHaveLength(
      MAX_HOST_OPTION_LABEL_LENGTH,
    );
    expect(question?.options[0]?.description).toHaveLength(
      MAX_HOST_OPTION_DESCRIPTION_LENGTH,
    );
    // The bare-string option is a label too, and is bounded the same way.
    expect(question?.options[1]?.label).toHaveLength(
      MAX_HOST_OPTION_LABEL_LENGTH,
    );
  });

  it('drops an over-long header rather than letting it push the controls off the card', () => {
    const [question] = readHostQuestions({
      questions: [
        {
          question: 'Which?',
          header: 'h'.repeat(MAX_QUESTION_HEADER_LENGTH + 1),
          options: [{ label: 'Yes' }],
        },
      ],
    });
    expect(question?.header).toBeUndefined();
  });
});

describe('hostQuestionTextOverflow', () => {
  const question = (text: string, options: unknown[] = [{ label: 'Yes' }]) => ({
    question: text,
    options,
  });

  it('names the question field, its length and the limit, and says nothing was shown', () => {
    const reason = hostQuestionTextOverflow({
      questions: [question('q'.repeat(MAX_HOST_QUESTION_TEXT_LENGTH + 1))],
    });
    expect(reason).toContain(
      `questions[0].question is ${MAX_HOST_QUESTION_TEXT_LENGTH + 1} characters, 1 over the ${MAX_HOST_QUESTION_TEXT_LENGTH} limit`,
    );
    expect(reason).toContain('Nothing was shown to the user');
    expect(reason).toContain(
      'Publish the long text as a page with show_artifact, pass its id in `artifacts`',
    );
  });

  it('accepts text exactly at each cap', () => {
    expect(
      hostQuestionTextOverflow({
        title: 't'.repeat(MAX_HOST_QUESTION_TITLE_LENGTH),
        questions: [
          question('q'.repeat(MAX_HOST_QUESTION_TEXT_LENGTH), [
            {
              label: 'l'.repeat(MAX_HOST_OPTION_LABEL_LENGTH),
              description: 'd'.repeat(MAX_HOST_OPTION_DESCRIPTION_LENGTH),
            },
            'b'.repeat(MAX_HOST_OPTION_LABEL_LENGTH),
          ]),
        ],
      }),
    ).toBeNull();
  });

  it('refuses an option label over its cap, a bare-string option included, naming its place', () => {
    expect(
      hostQuestionTextOverflow({
        questions: [
          question('Ship?'),
          question('Pick?', [
            { label: 'A' },
            { label: 'l'.repeat(MAX_HOST_OPTION_LABEL_LENGTH + 1) },
          ]),
        ],
      }),
    ).toContain(
      `questions[1].options[1].label is ${MAX_HOST_OPTION_LABEL_LENGTH + 1} characters, 1 over the ${MAX_HOST_OPTION_LABEL_LENGTH} limit`,
    );
    expect(
      hostQuestionTextOverflow({
        questions: [
          question('Pick?', ['b'.repeat(MAX_HOST_OPTION_LABEL_LENGTH + 1)]),
        ],
      }),
    ).toContain('questions[0].options[0].label is');
  });

  it('refuses an option description over its cap', () => {
    expect(
      hostQuestionTextOverflow({
        questions: [
          question('Ship?'),
          question('Pick?', [
            { label: 'A' },
            {
              label: 'B',
              description: 'd'.repeat(MAX_HOST_OPTION_DESCRIPTION_LENGTH + 1),
            },
          ]),
        ],
      }),
    ).toContain(
      `questions[1].options[1].description is ${MAX_HOST_OPTION_DESCRIPTION_LENGTH + 1} characters, 1 over the ${MAX_HOST_OPTION_DESCRIPTION_LENGTH} limit`,
    );
  });

  it('refuses a title over its cap, measured once it is trimmed', () => {
    expect(
      hostQuestionTextOverflow({
        title: 't'.repeat(MAX_HOST_QUESTION_TITLE_LENGTH + 1),
        questions: [question('Ship?')],
      }),
    ).toContain(
      `title is ${MAX_HOST_QUESTION_TITLE_LENGTH + 1} characters, 1 over the ${MAX_HOST_QUESTION_TITLE_LENGTH} limit`,
    );
    expect(
      hostQuestionTextOverflow({
        title: `  ${'t'.repeat(MAX_HOST_QUESTION_TITLE_LENGTH)}  `,
        questions: [question('Ship?')],
      }),
    ).toBeNull();
  });

  it('reads only what readHostQuestions keeps: a question past the count cap is dropped, not refused', () => {
    expect(
      hostQuestionTextOverflow({
        questions: [
          ...Array.from({ length: MAX_HOST_QUESTIONS }, () =>
            question('Ship?'),
          ),
          question('q'.repeat(MAX_HOST_QUESTION_TEXT_LENGTH + 1)),
        ],
      }),
    ).toBeNull();
    expect(
      hostQuestionTextOverflow({
        questions: [
          question('Pick?', [
            ...Array.from({ length: MAX_HOST_QUESTION_OPTIONS }, (_, j) => ({
              label: `O${j}`,
            })),
            { label: 'l'.repeat(MAX_HOST_OPTION_LABEL_LENGTH + 1) },
          ]),
        ],
      }),
    ).toBeNull();
  });
});

describe('isHostQuestionCall', () => {
  const server = HOST_MCP_SERVER_NAME;

  it('recognises cursor’s own title for the call, `<server>-<tool>: <tool>`', () => {
    // Measured on cursor-agent 2026.08.11-e8db854 in the running app: this is
    // the whole `toolName` a permission request for the tool arrives under.
    expect(
      isHostQuestionCall(server, 'geniro-ask_user_question: ask_user_question'),
    ).toBe(true);
  });

  it('recognises the bare tool name', () => {
    expect(isHostQuestionCall(server, HOST_QUESTION_TOOL)).toBe(true);
  });

  it('refuses a user’s own server, however it is named', () => {
    expect(isHostQuestionCall(server, 'linear: create_issue')).toBe(false);
    // Both halves are required: a server that merely publishes a tool of the
    // same name is not geniro's.
    expect(isHostQuestionCall(server, 'somebody-else: ask_user_question')).toBe(
      false,
    );
    expect(isHostQuestionCall(server, `${server}: run_shell`)).toBe(false);
  });

  it('refuses everything when this CLI was handed no server at all', () => {
    expect(isHostQuestionCall(null, HOST_QUESTION_TOOL)).toBe(false);
    // Including the SERVER-QUALIFIED spelling. A null server means this turn
    // registered no such tool — which is every claude chat, since that CLI has
    // its own — so a request naming it is not geniro's to approve, however it
    // is spelled.
    expect(
      isHostQuestionCall(null, `mcp__${server}__${HOST_QUESTION_TOOL}`),
    ).toBe(false);
  });
});

describe('the deferred arm', () => {
  it('sends the answer verbatim and marks what is NOT the user\u2019s words', () => {
    // The agent was already told the reply arrives as its next message, so a
    // prefix here would be geniro narrating over the user in their own
    // conversation.
    expect(deferredAnswerMessage(true, '  Postgres  ')).toBe('Postgres');
    // The other two arms are geniro speaking, and are marked so the model never
    // quotes them back as something a person said.
    expect(deferredAnswerMessage(true, '   ')).toMatch(/^\(/);
    expect(deferredAnswerMessage(false)).toMatch(/^\(/);
    expect(deferredAnswerMessage(false)).toMatch(/dismissed/i);
    expect(deferredAnswerMessage(false)).not.toBe(
      deferredAnswerMessage(true, ''),
    );
  });
});
