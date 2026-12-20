// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  answerButtonsOf,
  openFold,
  openReceipt,
  pressFold,
  verdictOf,
} from '../__tests__/receipt';
import { CardLayoutProvider } from '../components/transcript-card';
import {
  ApprovalCard,
  imagesAttachedNote,
  pickedLabelsOf,
} from './approval-card';
import { ThreadContextReaderContext } from './thread-question-context';
import { ThreadUiMemoryContext } from './thread-ui-memory';

const remote = vi.hoisted(() => ({ phone: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isRemoteRuntime: () => remote.phone,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * A question row as the daemon writes one: the tool's raw input plus the card
 * its adapter projected. For these fixtures the card IS the input's
 * `questions`, since they are written in the card's own shape.
 */
function cardRow(input: unknown): { input: unknown; questions: unknown } {
  return {
    input,
    questions: (input as { questions?: unknown } | null)?.questions,
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

const openRoot = mountRoots();

/** TWIN LIMIT: mirrors approval-card.tsx / the daemon's chat.types.ts. */
const MAX_ANSWER_LENGTH = 32_768;

/** The own-answer field of a question card that is not a secret one. */
const answerFieldOf = (el: HTMLElement): HTMLTextAreaElement =>
  el.querySelector<HTMLTextAreaElement>('textarea')!;

/** Type into a controlled field the way React's own value tracker sees it. */
function typeInto(
  input: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input) as object,
      'value',
    )!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const tabsOf = (el: HTMLElement): HTMLButtonElement[] => [
  ...el.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
];

const buttonTexts = (el: HTMLElement): (string | null)[] =>
  [...el.querySelectorAll('button')].map((b) => b.textContent);

const buttonNamed = (el: HTMLElement, text: string): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find((b) => b.textContent === text)!;

/** Every button on a card except its fold toggle. */
const answerControlsOf = (el: HTMLElement): HTMLButtonElement[] => [
  ...el.querySelectorAll<HTMLButtonElement>(
    'button:not([data-slot="question-card-toggle"])',
  ),
];

/** The labels of the option buttons drawn pressed, in drawing order. */
const pressedLabelsOf = (el: HTMLElement): string[] =>
  [
    ...el.querySelectorAll<HTMLButtonElement>('button[aria-pressed="true"]'),
  ].map((button) => button.textContent ?? '');

const toggleOf = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('[data-slot="question-card-toggle"]')!;

const click = (node: HTMLElement): void => {
  act(() => {
    node.click();
  });
};

const scrollBoxOf = (preview: Element): HTMLElement =>
  preview.querySelector<HTMLElement>('.overflow-y-auto')!;

const PICTURE_DATA_URL = 'data:image/png;base64,iVBORw0KGgo=';
const PICTURE_LIFTS_BOUND = 'has-[[data-slot=markdown-image]]:max-h-none';
const PICTURE_SELECTOR = ':has([data-slot="markdown-image"])';

describe('ApprovalCard', () => {
  it('renders the tool + input and fires the verdict callback while pending', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="Write"
        input={{ file_path: 'a.txt' }}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(el.textContent).toContain('Write');
    expect(el.textContent).toContain('a.txt');

    const buttons = [...el.querySelectorAll('button')];
    const approve = buttons.find((b) => b.textContent === 'Approve')!;
    const deny = buttons.find((b) => b.textContent === 'Deny')!;
    act(() => {
      approve.click();
    });
    expect(onRespond).toHaveBeenLastCalledWith(true);
    // The verdict channel is ONE-SHOT: after the first answer the card
    // freezes ("Sending…") until the persisted verdict item round-trips —
    // a follow-up Deny (or a double-click) must send nothing.
    act(() => {
      deny.click();
    });
    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('Sending…');
    expect(
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent === 'Approve',
      ),
    ).toBeUndefined();
  });

  it('sizes Approve/Deny through the shared Button primitive, never a bare <button>', () => {
    // `styles/global.css` gives every bare `<button>` a BASE font-size that
    // wins over an ancestor's own smaller type (see
    // `type-setting-wrappers.spec.ts`). `Button`'s `cva` base string always
    // carries an explicit `text-[12.5px]`, so it can never be caught by that leak —
    // but only for as long as these are actually `Button`s. This pins the
    // observable proof rather than the source: a future refactor swapping
    // either control for a raw `<button>` with no size class of its own would
    // fail this the moment it renders wrong, not silently drift.
    const el = render(
      <ApprovalCard
        toolName="Write"
        input={{ file_path: 'a.txt' }}
        verdict={null}
        onRespond={() => {}}
      />,
    );
    const approve = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Approve',
    )!;
    const deny = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Deny',
    )!;
    for (const button of [approve, deny]) {
      expect(button.getAttribute('data-slot')).toBe('button');
      expect(button.className.split(/\s+/)).toContain('text-[12.5px]');
    }
  });

  it('the freeze re-arms after the retry window when no verdict ever arrives', () => {
    // The verdict item can fail to persist (or the ack can be 'invalid');
    // the daemon settles a request exactly once, so re-offering the buttons
    // is safe — "Sending…" must not be forever.
    vi.useFakeTimers();
    try {
      const onRespond = vi.fn();
      const el = render(
        <ApprovalCard
          toolName="Write"
          input={{ file_path: 'a.txt' }}
          verdict={null}
          onRespond={onRespond}
        />,
      );
      const approve = [...el.querySelectorAll('button')].find(
        (b) => b.textContent === 'Approve',
      )!;
      act(() => {
        approve.click();
      });
      expect(el.textContent).toContain('Sending…');

      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      // Buttons are back; a retry goes through.
      const retry = [...el.querySelectorAll('button')].find(
        (b) => b.textContent === 'Approve',
      );
      expect(retry).toBeDefined();
      act(() => {
        retry!.click();
      });
      expect(onRespond).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a question card freezes after picking an option — no double-submit window', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: 'Which color?', options: [{ label: 'Red' }] },
          ],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    const red = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Red',
    )!;
    act(() => {
      red.click();
    });
    act(() => {
      red.click();
    });
    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenLastCalledWith(true, 'Red');
    expect(el.textContent).toContain('Sending…');
  });

  it('renders an Edit permission as a red/green diff instead of raw JSON', () => {
    const el = render(
      <ApprovalCard
        toolName="Edit"
        input={{
          file_path: '/proj/stamp.txt',
          old_string: 'APPROVED',
          new_string: 'SEALED',
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const diff = el.querySelector('[data-slot="diff"]');
    expect(diff).not.toBeNull();
    expect(diff?.textContent).toContain('APPROVED');
    expect(diff?.textContent).toContain('SEALED');
    expect(el.textContent).toContain('/proj/stamp.txt');
    // The raw JSON body is replaced by the diff for edits under review.
    expect(el.textContent).not.toContain('"old_string"');
  });

  it('shows no argument block for a call whose arguments were never disclosed', () => {
    // An ACP agent can name a call and disclose nothing about it — cursor's
    // read/search/edit calls send an EMPTY argument bag, which the daemon reads
    // as "no arguments" and forwards as null (`disclosedInput` in
    // `acp-driver.ts`). The transcript row omits its body for exactly this
    // shape; the card must agree, because the alternative is a card whose whole
    // argument preview is the word `null`, which reads as a value the agent
    // sent. The tool NAME is the part that is actually known, and it stays.
    const el = render(
      <ApprovalCard
        toolName="Read File"
        input={null}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('Read File');
    expect(el.querySelector('pre')?.textContent ?? null).not.toBe('null');
  });

  it('lets a title-sized tool name in the header give way', () => {
    const name = `Edit \`/Users/dev/${'very-long-folder/'.repeat(12)}file.tsx\``;
    const el = render(
      <ApprovalCard
        toolName={name}
        input={{ path: '/proj/file.tsx' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const tag = el.querySelector('[data-slot="tag"]')!;

    expect(tag.className.split(' ')).toContain('min-w-0');
    expect(tag.className.split(' ')).not.toContain('shrink-0');
    expect(tag.firstElementChild!.className.split(' ')).toContain('truncate');
    expect(tag.getAttribute('title')).toBe(name);
  });

  it('renders the settled state with no buttons once a verdict exists', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls' }}
        verdict={false}
        onRespond={vi.fn()}
      />,
    );
    openReceipt(el);
    expect(answerButtonsOf(el)).toHaveLength(0);
    expect(verdictOf(el).dataset.outcome).toBe('no');
    expect(verdictOf(el).textContent).toContain('You denied');
  });

  const QUESTION_INPUT = {
    questions: [
      {
        question: 'Which color should the header be?',
        header: 'Color',
        options: [{ label: 'Red' }, { label: 'Blue' }],
        multiSelect: false,
      },
    ],
  };

  it('renders an AskUserQuestion as a question card: options answer with their label (M4)', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(el.textContent).toContain('Agent asks');
    expect(el.textContent).toContain('Which color should the header be?');
    const buttons = [...el.querySelectorAll('button')];
    const blue = buttons.find((b) => b.textContent === 'Blue')!;
    act(() => {
      blue.click();
    });
    expect(onRespond).toHaveBeenLastCalledWith(true, 'Blue');
  });

  it('draws the card from the row alone, whatever tool asked and whatever its input', () => {
    // The card is the adapter's projection, so neither the tool's NAME nor its
    // raw input decides anything here: an opaque input under a name this side
    // has never heard of still renders the question the row carries.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="some_cli_question_tool"
        input={{ opaque: true }}
        questions={[
          {
            question: 'Which package manager?',
            header: 'Tooling',
            multiSelect: false,
            options: [
              { label: 'pnpm', description: null, preview: null },
              { label: 'npm', description: null, preview: null },
            ],
          },
        ]}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(el.textContent).toContain('Agent asks');
    expect(el.textContent).toContain('Which package manager?');
    const buttons = [...el.querySelectorAll('button')];
    const npm = buttons.find((b) => b.textContent === 'npm')!;
    act(() => {
      npm.click();
    });
    expect(onRespond).toHaveBeenLastCalledWith(true, 'npm');
  });

  /** One free-text question, marked secret when asked. */
  const tokenQuestion = (secret: boolean) => ({
    question: 'Paste the deploy token',
    header: null,
    multiSelect: false,
    options: [],
    ...(secret ? { secret: true } : {}),
  });

  it('masks the answer field of a question marked secret', () => {
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[tokenQuestion(true)]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.querySelector('input')?.type).toBe('password');
  });

  it('leaves an ordinary question’s answer field in plain text', () => {
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[tokenQuestion(false)]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.querySelector('input')).toBeNull();
    expect(answerFieldOf(el)).not.toBeNull();
  });

  /** A free-text question that is NOT secret — the ordinary half of a mixed card. */
  const regionQuestion = {
    question: 'Which region should it deploy to?',
    header: null,
    multiSelect: false,
    options: [],
  };

  const SECRET_HINT = 'Masked — this answer is not saved in the chat.';
  const SECRET_ANSWER_NOTE = 'answers are not saved when a question is secret';

  it('says a settled secret answer was not saved, rather than showing it', () => {
    // The daemon records none of a secret answer, so the settled card has
    // nothing to show — and says why instead of looking as if it lost it.
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[tokenQuestion(true)]}
        verdict={true}
        answer={null}
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('You answered');
    expect(verdictOf(el).textContent).toContain(SECRET_ANSWER_NOTE);
  });

  it('says the WHOLE card went unrecorded when only one of its questions was secret', () => {
    // The daemon records none of a card's answers once any one question asks
    // for a secret (`deliverApprovalAnswer`, via `asksForSecret`), so the note
    // speaks for the whole card, not just the secret answer. The ordinary
    // question comes FIRST: a note keyed on the first question, or on every
    // question, would read plain here.
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[regionQuestion, tokenQuestion(true)]}
        verdict={true}
        answer={null}
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).textContent).toContain(SECRET_ANSWER_NOTE);
  });

  it('leaves a settled card with no secret question saying only that it was answered', () => {
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[regionQuestion]}
        verdict={true}
        answer="eu-west-1"
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).textContent).toContain('You answered');
    expect(verdictOf(el).textContent).not.toContain('not saved');
  });

  it('keeps the notice under a secret question’s field, not only in its placeholder', () => {
    // A placeholder is gone on the first keystroke and cut off by the field's
    // own edge at phone width, so it cannot be a masked field's only notice.
    // The line under the field has to be there BEFORE the user types, and still
    // be there AFTER.
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[tokenQuestion(true)]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const field = el.querySelector('input')!;

    expect(field.nextElementSibling?.textContent).toBe(SECRET_HINT);
    typeInto(field, 's3cr3t-deploy-token');
    expect(field.value).toBe('s3cr3t-deploy-token');
    expect(field.nextElementSibling?.textContent).toBe(SECRET_HINT);

    // Said once: the placeholder no longer repeats it.
    expect(field.placeholder).toBe('Type your answer…');
  });

  it('describes the masked field by that notice, since a placeholder is no accessible description', () => {
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[tokenQuestion(true)]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const field = el.querySelector('input')!;
    const hint = field.nextElementSibling;

    expect(hint?.textContent).toBe(SECRET_HINT);
    expect(hint?.id).toBeTruthy();
    expect(field.getAttribute('aria-describedby')).toBe(hint?.id);
  });

  it('draws no such notice under an ordinary question’s field', () => {
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[tokenQuestion(false)]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const field = answerFieldOf(el);

    expect(el.textContent).not.toContain(SECRET_HINT);
    expect(field.hasAttribute('aria-describedby')).toBe(false);
  });

  it('keeps a secret question’s placeholder plain even when it offers options', () => {
    // An ordinary question with options invites "Or type your own answer…"; the
    // masked field of a secret one is not offered as an alternative to them.
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[
          {
            ...tokenQuestion(true),
            options: [
              { label: 'Saved token', description: null, preview: null },
            ],
          },
        ]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    expect(el.querySelector('input')!.placeholder).toBe('Type your answer…');
  });

  it('puts the notice on the secret question’s own tab and no other', () => {
    // On a card mixing the two, only the masked field carries it: the notice is
    // about THAT answer, and one drawn on every tab would say it of a field
    // that shows its text.
    const el = render(
      <ApprovalCard
        toolName="request_user_input"
        input={{}}
        questions={[regionQuestion, tokenQuestion(true)]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).not.toContain(SECRET_HINT);

    click(tabsOf(el)[1]!);
    expect(el.textContent).toContain(SECRET_HINT);

    click(tabsOf(el)[0]!);
    expect(el.textContent).not.toContain(SECRET_HINT);
  });

  it('draws a screenshot the question names by its bare path as a picture', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              question:
                'Step 3 passed. Screenshot: /tmp/pr-shots/step1/s1-case-page.png',
              options: [{ label: 'Go on' }, { label: 'Stop' }],
              multiSelect: false,
            },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const question = el.querySelector('[data-slot="question-card-question"]');

    expect(
      question?.querySelector('[data-slot="markdown-image-loading"]')
        ?.textContent,
    ).toBe('/tmp/pr-shots/step1/s1-case-page.png');
  });

  it('renders the question as markdown, not literal asterisks/backticks', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              question: 'Is **Qualified** the same as `approved`?',
              options: [{ label: 'Yes' }, { label: 'No' }],
              multiSelect: false,
            },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const bold = [...el.querySelectorAll('strong')].find(
      (node) => node.textContent === 'Qualified',
    );
    const code = [...el.querySelectorAll('code')].find(
      (node) => node.textContent === 'approved',
    );
    expect(bold).toBeDefined();
    expect(code).toBeDefined();
    expect(el.textContent).not.toContain('**Qualified**');
    expect(el.textContent).not.toContain('`approved`');
  });

  // The report: an agent's plan never reached the user. On Opus 5.5 the prose
  // before a tool call comes back from the API as a one-line summary, so the
  // agent moved the whole plan into an option's `preview` — the one field a
  // tool input carries verbatim — and the card dropped it along with every
  // option's `description`, keeping the labels alone.
  const PLAN_QUESTION_INPUT = {
    questions: [
      {
        question: 'Start this plan?',
        header: 'Run plan',
        options: [
          {
            label: 'Start',
            description: 'The team runs the plan as written.',
            preview: '## MAN-4515\n\n1. Researcher finds the **root cause**',
          },
          { label: 'Change the plan' },
        ],
        multiSelect: false,
      },
    ],
  };

  it('question card: an option’s description is drawn under it, and the label still names and answers it', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(PLAN_QUESTION_INPUT)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    const detail = el.querySelector('[data-slot="option-detail"]');
    expect(detail?.textContent).toBe('The team runs the plan as written.');
    const start = [...el.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Start',
    )!;
    // Described, not named: the sentence must not become the button's name.
    expect(start.getAttribute('aria-describedby')).toBe(detail!.id);
    act(() => {
      start.click();
    });
    expect(onRespond).toHaveBeenLastCalledWith(true, 'Start');
  });

  it('question card: an option’s preview is on screen as markdown without any interaction, and stays once answered', () => {
    const pending = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(PLAN_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const previews = pending.querySelectorAll('[data-slot="option-preview"]');
    expect(previews).toHaveLength(1);
    expect(previews[0]!.getAttribute('aria-label')).toBe('Preview: Start');
    // Rendered, not printed: the heading's words are there, its `##` is not.
    expect(previews[0]!.textContent).toContain('MAN-4515');
    expect(previews[0]!.textContent).not.toContain('##');
    expect(previews[0]!.querySelector('strong')?.textContent).toBe(
      'root cause',
    );

    const settled = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(PLAN_QUESTION_INPUT)}
        verdict={true}
        answer="Start"
        onRespond={vi.fn()}
      />,
    );
    openFold(settled);
    expect(
      settled.querySelector('[data-slot="option-preview"] strong')?.textContent,
    ).toBe('root cause');
  });

  // Reported: the choices came first and the explanation they decide on only
  // after them. Pinned on DOCUMENT ORDER — jsdom lays nothing out, and which of
  // two nodes comes first is exactly what reading order is made of.
  it('question card: an option’s preview sits between the question and the options it explains', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(PLAN_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const preview = el.querySelector('[data-slot="option-preview"]')!;
    const firstOption = [...el.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === 'Start',
    )!;
    const question = [...el.querySelectorAll('p')].find(
      (p) => p.textContent === 'Start this plan?',
    )!;

    expect(
      question.compareDocumentPosition(preview) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      preview.compareDocumentPosition(firstOption) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  // Every preview is its own scroll box; stacked at the single-preview cap,
  // three or four of them outgrew the pinned region by themselves and left no
  // room for the options they explain.
  it('question card: several previews each take the shorter cap, a lone one keeps the taller', () => {
    const lone = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(PLAN_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const onlyOne = lone.querySelector('[data-slot="option-preview"]')!;
    expect(scrollBoxOf(onlyOne).className).toContain('max-h-80');

    const question = PLAN_QUESTION_INPUT.questions[0]!;
    const stacked = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              ...question,
              options: [
                question.options[0]!,
                { label: 'Change the plan', preview: 'Rewrite **step 2**' },
              ],
            },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const previews = [
      ...stacked.querySelectorAll('[data-slot="option-preview"]'),
    ];
    expect(previews).toHaveLength(2);
    for (const preview of previews) {
      expect(scrollBoxOf(preview).className).toContain('max-h-40');
      expect(scrollBoxOf(preview).className).not.toContain('max-h-80');
    }
  });

  it('question card: a preview holding a picture drops its bound, a text-only one keeps it', () => {
    const question = PLAN_QUESTION_INPUT.questions[0]!;
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              ...question,
              options: [
                { label: 'Shot', preview: `![after](${PICTURE_DATA_URL})` },
                { label: 'Plan', preview: 'Rewrite **step 2**' },
              ],
            },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const [picture, text] = [
      ...el.querySelectorAll('[data-slot="option-preview"]'),
    ];
    expect(
      picture!.querySelector('img[data-slot="markdown-image"]'),
    ).not.toBeNull();
    expect(scrollBoxOf(picture!).className).toContain(PICTURE_LIFTS_BOUND);
    expect(scrollBoxOf(picture!).matches(PICTURE_SELECTOR)).toBe(true);
    expect(scrollBoxOf(text!).className).toContain('max-h-40');
    expect(scrollBoxOf(text!).className).toContain(PICTURE_LIFTS_BOUND);
    expect(scrollBoxOf(text!).matches(PICTURE_SELECTOR)).toBe(false);
  });

  it('question card: a settled card keeps a picture preview whole too', () => {
    const question = PLAN_QUESTION_INPUT.questions[0]!;
    const settled = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              ...question,
              options: [
                { label: 'Shot', preview: `![after](${PICTURE_DATA_URL})` },
              ],
            },
          ],
        })}
        verdict={true}
        answer="Shot"
        onRespond={vi.fn()}
      />,
    );
    openFold(settled);
    const picture = settled.querySelector('[data-slot="option-preview"]')!;
    expect(scrollBoxOf(picture).className).toContain(PICTURE_LIFTS_BOUND);
    expect(scrollBoxOf(picture).matches(PICTURE_SELECTOR)).toBe(true);
  });

  it('question card: a preview every option shares is drawn once, with no option label', () => {
    const question = PLAN_QUESTION_INPUT.questions[0]!;
    const shot = `![screen](${PICTURE_DATA_URL})`;
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              ...question,
              options: [
                { label: 'Accept', preview: shot },
                { label: 'Accept later', preview: shot },
              ],
            },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const previews = el.querySelectorAll('[data-slot="option-preview"]');
    expect(previews).toHaveLength(1);
    expect(previews[0]!.getAttribute('aria-label')).toBe('Preview');
    expect(previews[0]!.textContent).not.toContain('Accept');
    expect(
      previews[0]!.querySelector('img[data-slot="markdown-image"]'),
    ).not.toBeNull();
    expect(scrollBoxOf(previews[0]!).className).toContain('max-h-80');
  });

  it('question card: options sharing a preview draw it once under their labels, the others keep their own', () => {
    const question = PLAN_QUESTION_INPUT.questions[0]!;
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              ...question,
              options: [
                { label: 'Accept', preview: 'Rewrite **step 2**' },
                { label: 'Accept later', preview: 'Rewrite **step 2**' },
                { label: 'Decline', preview: 'Drop the step' },
              ],
            },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const previews = el.querySelectorAll('[data-slot="option-preview"]');
    expect(previews).toHaveLength(2);
    const [shared, own] = [...previews];
    expect(shared!.getAttribute('aria-label')).toBe(
      'Preview: Accept · Accept later',
    );
    expect(shared!.querySelector('span')?.textContent).toBe(
      'Accept · Accept later',
    );
    expect(own!.getAttribute('aria-label')).toBe('Preview: Decline');
    expect(own!.querySelector('span')?.textContent).toBe('Decline');
    expect(scrollBoxOf(shared!).className).toContain('max-h-40');
    expect(scrollBoxOf(own!).className).toContain('max-h-40');
  });

  it('question card: a settled card draws a preview every option shares once too', () => {
    const question = PLAN_QUESTION_INPUT.questions[0]!;
    const shot = `![screen](${PICTURE_DATA_URL})`;
    const settled = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              ...question,
              options: [
                { label: 'Accept', preview: shot },
                { label: 'Accept later', preview: shot },
              ],
            },
          ],
        })}
        verdict={true}
        answer="Accept"
        onRespond={vi.fn()}
      />,
    );
    openFold(settled);
    const previews = settled.querySelectorAll('[data-slot="option-preview"]');
    expect(previews).toHaveLength(1);
    expect(previews[0]!.getAttribute('aria-label')).toBe('Preview');
  });

  it('question card: an option with no preview draws no preview box', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.querySelector('[data-slot="option-preview"]')).toBeNull();
    expect(el.querySelector('[data-slot="option-detail"]')).toBeNull();
  });

  it('question card: free text answers ride the verdict, then the card freezes', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    const answerButton = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Send answer',
    )!;
    // Empty free text must not be sendable.
    expect(answerButton.hasAttribute('disabled')).toBe(true);

    const input = answerFieldOf(el);
    // Nearly the whole wire limit, minus room for the widest option label a
    // click could append: on this card a click IS the submit, so there is no
    // Submit button to disable if the two together overflow.
    expect(input.maxLength).toBe(MAX_ANSWER_LENGTH - 'Blue'.length - 2);
    typeInto(input, 'Teal, to match the logo');
    act(() => {
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent === 'Send answer')!
        .click();
    });
    expect(onRespond).toHaveBeenLastCalledWith(true, 'Teal, to match the logo');

    // One-shot: the action row (incl. Decline) is gone until the persisted
    // verdict round-trips — no conflicting second verdict can be sent.
    expect(
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent === 'Decline',
      ),
    ).toBeUndefined();
    expect(el.textContent).toContain('Sending…');
    expect(onRespond).toHaveBeenCalledTimes(1);
  });

  it('question card: Decline denies while the card is still pending', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    act(() => {
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent === 'Decline')!
        .click();
    });
    expect(onRespond).toHaveBeenLastCalledWith(false);
  });

  it('question card renders the settled/expired states without answer controls', () => {
    const settled = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={true}
        onRespond={vi.fn()}
      />,
    );
    // The fold toggle is the header, not an answer control.
    expect(answerButtonsOf(settled)).toHaveLength(0);
    expect(settled.textContent).toContain('✓ answered');

    const expired = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        expired
        onRespond={vi.fn()}
      />,
    );
    expect(answerControlsOf(expired)).toHaveLength(0);
    expect(expired.textContent).toContain('expired');
  });

  it('question card: a settled card reads the answer back', () => {
    // The report: "hehe i should also see my answer". A card that had been
    // answered said `✓ answered` and nothing more, so the user's own words —
    // the only half of the exchange they wrote — were the one thing the
    // transcript did not keep, while every sentence the agent produced stayed
    // on screen forever.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={true}
        answer="Blue — the lighter one from the mock"
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).textContent).toContain(
      'Blue — the lighter one from the mock',
    );

    expect(verdictOf(el).textContent).toContain('You answered');
    expect(el.textContent).toContain('Blue — the lighter one from the mock');
  });

  it('question card: a DECLINED card puts no words in the user’s mouth', () => {
    // The daemon only records an answer it actually folded into the tool input,
    // so a decline carries none — but the card must not show one even if a
    // payload somehow pairs the two, because `✗ declined` above a sentence
    // reads as "they said this and it was refused".
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={false}
        answer="Blue — the lighter one from the mock"
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('no');

    expect(verdictOf(el).textContent).toContain('You declined');
    expect(el.textContent).not.toContain('the lighter one from the mock');
  });

  it('a row whose card is not a list falls back to the plain approval body', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        input={{ garbage: true }}
        questions={{ garbage: true }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('Agent wants to run a tool');
  });

  it('a question-shaped INPUT with no card on the row renders the plain approval body', () => {
    // The card is stamped only on the asking CLI's own question tool — the
    // name the daemon's answer-fold gate keys on — so a row without one must
    // never collect an answer the daemon would refuse to deliver, however
    // much its raw input looks like a question.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        input={QUESTION_INPUT}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('Agent wants to run a tool');
    expect(el.textContent).not.toContain('Agent asks');
  });

  const MULTI_QUESTION_INPUT = {
    questions: [
      {
        question: 'Which color should the header be?',
        header: 'Color',
        options: [{ label: 'Red' }, { label: 'Blue' }],
        multiSelect: false,
      },
      {
        question: 'Which font size?',
        header: 'Size',
        options: [{ label: 'Small' }, { label: 'Large' }],
        multiSelect: false,
      },
    ],
  };

  it('multi-question card is a TAB per question, and only the active one is on screen', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const tabs = tabsOf(el);
    expect(tabs.map((t) => t.textContent)).toEqual(['Color', 'Size']);
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
    ]);
    // Only the selected question's text and options are mounted — the whole
    // point of tabs over a stacked list.
    expect(el.textContent).toContain('Which color should the header be?');
    expect(el.textContent).not.toContain('Which font size?');
    expect(buttonNamed(el, 'Blue')).toBeDefined();

    click(tabs[1]!);
    const afterSwitch = tabsOf(el);
    expect(afterSwitch.map((t) => t.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
    ]);
    expect(el.textContent).toContain('Which font size?');
    expect(el.textContent).not.toContain('Which color should the header be?');
    // The panel is wired to its tab, so a screen reader announces the pair.
    const panel = el.querySelector('[role="tabpanel"]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe(afterSwitch[1]!.id);
  });

  it('every tab stays returnable and re-answerable until the one submission', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    click(buttonNamed(el, 'Blue'));
    // Staged, NOT sent: with more than one question a click cannot be the
    // whole answer.
    expect(onRespond).not.toHaveBeenCalled();
    expect(tabsOf(el)[0]!.dataset.answered).toBe('true');

    click(tabsOf(el)[1]!);
    click(buttonNamed(el, 'Large'));

    // Return to the first tab: the earlier pick survived the round trip...
    click(tabsOf(el)[0]!);
    expect(buttonNamed(el, 'Blue').getAttribute('aria-pressed')).toBe('true');
    // ...and is still changeable — re-answering is the point of the tabs.
    click(buttonNamed(el, 'Red'));
    expect(buttonNamed(el, 'Blue').getAttribute('aria-pressed')).toBe('false');
    expect(buttonNamed(el, 'Red').getAttribute('aria-pressed')).toBe('true');

    click(buttonNamed(el, 'Submit answers'));
    expect(onRespond).toHaveBeenCalledWith(
      true,
      'Which color should the header be?: Red\nWhich font size?: Large',
    );
  });

  it('arrow keys move between tabs, and the strip is one tab stop', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    // Roving tabindex: exactly one tab is reachable by Tab at a time.
    expect(tabsOf(el).map((t) => t.tabIndex)).toEqual([0, -1]);
    act(() => {
      tabsOf(el)[0]!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      );
    });
    expect(tabsOf(el).map((t) => t.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
    ]);
    expect(tabsOf(el).map((t) => t.tabIndex)).toEqual([-1, 0]);
  });

  it('a tab with NO options is answerable by free text instead of deadlocking Submit', () => {
    // Regression: the multi-question path used to render no free-text field at
    // all, so an options-less question could never be answered and Submit
    // stayed disabled forever.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: 'Which color?', header: 'Color', options: [] },
            { question: 'Why?', header: 'Reason' },
          ],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(buttonNamed(el, 'Next question')).toBeDefined();
    expect(buttonTexts(el)).not.toContain('Submit answers');
    typeInto(answerFieldOf(el), 'Teal');
    click(tabsOf(el)[1]!);
    typeInto(answerFieldOf(el), 'It matches the logo');

    const submit = buttonNamed(el, 'Submit answers');
    expect(submit.hasAttribute('disabled')).toBe(false);
    click(submit);
    expect(onRespond).toHaveBeenCalledWith(
      true,
      'Which color?: Teal\nWhy?: It matches the logo',
    );
  });

  it('keeps text typed under one question out of every other question’s field and answer', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: 'What is this task about?', header: 'About' },
            { question: 'Why?', header: 'Reason' },
          ],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    typeInto(answerFieldOf(el), 'The login page');

    click(tabsOf(el)[1]!);
    const second = answerFieldOf(el);
    expect(second.value).toBe('');

    // What a person typing appends lands in the field the DOM holds; a field
    // left showing the first tab's words would carry them into this answer.
    typeInto(second, `${second.value}It loops`);
    click(tabsOf(el)[0]!);
    expect(answerFieldOf(el).value).toBe('The login page');

    click(buttonNamed(el, 'Submit answers'));
    expect(onRespond).toHaveBeenCalledWith(
      true,
      'What is this task about?: The login page\nWhy?: It loops',
    );
  });

  it('free text QUALIFIES a pick rather than replacing it — on BOTH submit paths', () => {
    // Driven where a pick and typed text can actually coexist. The earlier
    // version of this test used a lone single-select question, where a click
    // answers outright and no pick is ever staged — so the join it was named
    // for could not run, and rewriting `answerAt` to discard picks left it
    // green.
    const staged = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={staged}
      />,
    );
    // TYPE, then pick. That order is required now that a pick auto-advances to
    // the next unanswered tab: clicking first would carry the caret to the
    // OTHER question, and the qualifier would qualify the wrong answer. The
    // join under test is unchanged — only the order that reaches it.
    typeInto(answerFieldOf(el), 'but a lighter shade');
    click(buttonNamed(el, 'Blue'));
    click(buttonNamed(el, 'Large'));
    click(buttonNamed(el, 'Submit answers'));
    expect(staged).toHaveBeenCalledWith(
      true,
      'Which color should the header be?: Blue, but a lighter shade\nWhich font size?: Large',
    );

    // ...and the answer-on-click path must join identically. It did not: it
    // sent the label alone and dropped the qualifier onto a one-shot channel.
    const immediate = vi.fn();
    const single = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        onRespond={immediate}
      />,
    );
    typeInto(answerFieldOf(single), 'but a lighter shade');
    click(buttonNamed(single, 'Red'));
    expect(immediate).toHaveBeenCalledWith(true, 'Red, but a lighter shade');
  });

  it('keeps the typed qualifier when the answer is then picked from the options', () => {
    // Picking a label and typing beside it is ONE answer ("Red, but a lighter
    // shade") — the staged paths join both halves. The lone single-select
    // question must not send the label alone: the verdict channel is one-shot,
    // so words dropped here can never be sent again.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    typeInto(answerFieldOf(el), 'but a lighter shade');
    click(buttonNamed(el, 'Red'));
    // The pick may answer outright or stage for the action row — either way the
    // answer that leaves the card carries both halves.
    const submit = [...el.querySelectorAll('button')].find(
      (b) => b.textContent === 'Answer',
    );
    if (submit) {
      click(submit);
    }
    expect(onRespond).toHaveBeenLastCalledWith(
      true,
      'Red, but a lighter shade',
    );
  });

  it('a multiSelect question toggles several options into one answer', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              question: 'Which files?',
              header: 'Files',
              options: [
                { label: 'a.ts' },
                { label: 'b.ts' },
                { label: 'c.ts' },
              ],
              multiSelect: true,
            },
          ],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(el.textContent).toContain('Pick as many as apply.');
    // multiSelect suppresses the answer-on-click path even for ONE question:
    // a single click cannot be the whole answer here.
    click(buttonNamed(el, 'a.ts'));
    expect(onRespond).not.toHaveBeenCalled();
    // The running count is what tells a user mid-list how far they have got
    // without re-reading every box — a multi-select is the only arity where
    // that is a question at all.
    expect(el.textContent).toContain('1 selected');
    click(buttonNamed(el, 'c.ts'));
    expect(el.textContent).toContain('2 selected');
    click(buttonNamed(el, 'b.ts'));
    click(buttonNamed(el, 'b.ts')); // toggles back off
    expect(buttonNamed(el, 'b.ts').getAttribute('aria-pressed')).toBe('false');

    click(buttonNamed(el, 'Submit answers'));
    expect(onRespond).toHaveBeenCalledWith(true, 'a.ts, c.ts');
  });

  it('an option label that eats the whole budget leaves no room to type', () => {
    // The answer-on-click path is the ONE submit path with no gate in front of
    // it: `canSubmit` guards Enter and the Submit button, but a click sends
    // outright. So the field must reserve room for the widest label — and when
    // that label already spends the budget, the honest reservation is zero,
    // not one. A floor of 1 let label + ", " + 1 char exceed the wire limit.
    const onRespond = vi.fn();
    const huge = 'x'.repeat(MAX_ANSWER_LENGTH - 1);
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [{ question: 'Pick', options: [{ label: huge }] }],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(answerFieldOf(el).maxLength).toBe(0);
    click(buttonNamed(el, huge));
    const [, answer] = onRespond.mock.calls[0]! as [boolean, string];
    expect(answer.length).toBeLessThanOrEqual(MAX_ANSWER_LENGTH);
  });

  it('a truthy-but-not-true multiSelect is NOT multi-select (twin parser rule)', () => {
    // Mirrored with claude-question.utils.ts: `=== true`, never Boolean(). A string
    // would make one twin offer multi-pick while the other offers one.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              question: 'Which color?',
              options: [{ label: 'Red' }],
              multiSelect: 'yes',
            },
          ],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(el.textContent).not.toContain('Pick as many as apply.');
    click(buttonNamed(el, 'Red'));
    expect(onRespond).toHaveBeenCalledWith(true, 'Red');
  });

  it('warns that a click answers outright when a click IS the answer', () => {
    // One question, single-pick: `pickOption` sends immediately, and the
    // verdict is one-shot — so the press cannot be taken back. That was drawn
    // exactly like a staged pick and said nowhere, which is the one arity of
    // the three where getting it wrong costs the user their answer.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [{ question: 'Ship it?', options: [{ label: 'Yes' }] }],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain(
      'Picking an option answers straight away.',
    );
    // …and nothing is drawn as checkable, because nothing is ever checked here.
    expect(buttonNamed(el, 'Yes').hasAttribute('aria-pressed')).toBe(false);
  });

  it('says no pick count on a staged single-select tab, and counts nothing there', () => {
    // A staged single-select tab used to carry no hint line at all, so "pick as
    // many as apply" read as a fact about that one question rather than as one
    // of two answers to "how many may I choose".
    //
    // The running count belongs to multi-select alone: on a pick-one tab it is
    // a line that can only ever say "1 selected", which is the tick restated.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: 'Colour?', options: [{ label: 'Red' }] },
            { question: 'Size?', options: [{ label: 'Large' }] },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).not.toContain('Pick one.');
    click(buttonNamed(el, 'Red'));
    click(tabsOf(el)[0]!);
    expect(buttonNamed(el, 'Red').getAttribute('aria-pressed')).toBe('true');
    expect(el.textContent).not.toContain('selected');
  });

  it('a pick moves to the next unanswered question by itself', () => {
    // The reported bug was "Submit is dead". It was not: Submit correctly waits
    // for every tab, but nothing told the user the other tabs existed, so a
    // card with its first question answered looked stuck. Advancing on the pick
    // is what makes the remaining work visible.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('Which color should the header be?');

    click(buttonNamed(el, 'Blue'));

    // The PANEL moved, not merely the tab's styling — only one question is on
    // screen at a time, so the question text is the observable.
    expect(el.textContent).toContain('Which font size?');
    expect(el.textContent).not.toContain('Which color should the header be?');
    expect(tabsOf(el)[1]!.getAttribute('aria-selected')).toBe('true');
  });

  it('carries KEYBOARD FOCUS to the tab it advanced to', () => {
    // The advance moves the panel either way, so the test above passes whether
    // focus follows or not. It does not follow by itself: option buttons are
    // keyed `${li}-${label}`, so switching tabs unmounts the very button that
    // was just activated and focus falls to `document.body` — on EVERY
    // question, leaving a keyboard user to tab in from the top of the document
    // each time. `focusTab` moves both; `setActiveTab` moves only the panel,
    // and reverting to it fails here and nowhere else.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    click(buttonNamed(el, 'Blue'));

    expect(document.activeElement).toBe(tabsOf(el)[1]);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('does not advance when the click CLEARED the pick', () => {
    // Clicking the chosen label again un-picks it, leaving the tab empty.
    // Advancing there would carry the user away from a question they just
    // emptied — and straight past the thing Submit is still waiting for.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    click(buttonNamed(el, 'Blue'));
    click(tabsOf(el)[0]!);
    click(buttonNamed(el, 'Blue'));

    expect(el.textContent).toContain('Which color should the header be?');
    expect(el.textContent).toContain('Pick an option or type an answer');
  });

  it('does not advance a multi-select — one click is not the whole answer', () => {
    // Jumping away after the first of several intended picks would take the
    // remaining options off screen mid-answer.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              question: 'Which colors?',
              header: 'Colors',
              options: [{ label: 'Red' }, { label: 'Blue' }],
              multiSelect: true,
            },
            {
              question: 'Which font size?',
              header: 'Size',
              options: [{ label: 'Small' }, { label: 'Large' }],
              multiSelect: false,
            },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    click(buttonNamed(el, 'Red'));
    expect(el.textContent).toContain('Which colors?');
    expect(el.textContent).not.toContain('Which font size?');
  });

  it('offers Next question for a TYPED answer, which cannot advance itself', () => {
    // A pick has a click to hang the advance on; typing has none — Enter is
    // reserved for submitting a lone question. Without this control the only
    // way on from a typed answer is to notice the tab strip.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    typeInto(answerFieldOf(el), 'something teal');
    click(buttonNamed(el, 'Next question'));

    expect(el.textContent).toContain('Which font size?');
    expect(tabsOf(el)[1]!.getAttribute('aria-selected')).toBe('true');
  });

  it('withdraws Next question once every tab is answered', () => {
    // It points at unfinished work. With nothing left it would either no-op or
    // bounce the user backwards, and Submit is the only remaining action.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(buttonNamed(el, 'Next question')).toBeTruthy();
    click(buttonNamed(el, 'Blue'));
    click(buttonNamed(el, 'Large'));

    expect(
      [...el.querySelectorAll('button')].some(
        (b) => b.textContent === 'Next question',
      ),
    ).toBe(false);
    expect(buttonNamed(el, 'Submit answers').hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('an oversized or unfinished answer SAYS why Submit is disabled', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    // Unfinished: the blocked tabs are named, not left to be guessed.
    expect(el.textContent).toContain('Pick an option or type an answer');
    click(buttonNamed(el, 'Blue'));
    expect(el.textContent).toContain('1 of 2 answered');
    expect(el.textContent).not.toContain('still empty: Color');

    // The budget's PURPOSE, not its arithmetic: filling every tab right up to
    // its own maxLength must still produce a submission the daemon accepts.
    // Pinning the number instead would just restate the formula and say
    // nothing about whether the formula is right.
    //
    // Each tab's budget is its OWN: tab 1 already carries a picked "Blue",
    // which rides in the same answer and so is charged against the same share.
    const fillToBudget = (fill: string): number => {
      const input = answerFieldOf(el);
      expect(input.maxLength).toBeGreaterThan(0);
      typeInto(input, fill.repeat(input.maxLength));
      return input.maxLength;
    };
    // The click above auto-advanced onto Size, so that is the tab measured
    // first — the one carrying NO pick. Then back to Color, which holds "Blue".
    const sizeBudget = fillToBudget('y');
    click(tabsOf(el)[0]!);
    const colorBudget = fillToBudget('x');
    // The pick is charged: the tab holding "Blue" gets strictly less room.
    expect(colorBudget).toBeLessThan(sizeBudget);
    expect(el.textContent).not.toContain('is the most the agent can receive');
    expect(buttonNamed(el, 'Submit answers').hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('says so when the answer is too long, instead of greying Submit out in silence', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    // maxLength bounds TYPING, not a programmatic set — and the daemon drops an
    // oversized verdict on the floor, so the card must refuse it out loud.
    typeInto(answerFieldOf(el), 'x'.repeat(MAX_ANSWER_LENGTH));
    click(tabsOf(el)[1]!);
    typeInto(answerFieldOf(el), 'y'.repeat(MAX_ANSWER_LENGTH));
    expect(el.textContent).toContain('is the most the agent can receive');
    expect(buttonNamed(el, 'Submit answers').hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('a long agent-written QUESTION cannot eat the budget its answer needs', () => {
    // The question text is agent-written and unbounded, and it prefixes the
    // answer in the submission. Uncapped, a wordy question pushed the blob past
    // the wire limit before the user typed anything — killing Submit with a
    // message blaming an answer that was not the cause.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: 'q'.repeat(20_000), header: 'A', options: [] },
            { question: 'r'.repeat(20_000), header: 'B', options: [] },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).not.toContain('is the most the agent can receive');
    const budget = answerFieldOf(el).maxLength;
    typeInto(answerFieldOf(el), 'x'.repeat(budget));
    click(tabsOf(el)[1]!);
    typeInto(answerFieldOf(el), 'y'.repeat(budget));
    expect(buttonNamed(el, 'Submit answers').hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('labels a long question’s answer with its first 79 characters and an ellipsis (twin parser rule)', () => {
    // The daemon finds each answer by this exact label (`answersByQuestion`),
    // so a different cut here would strand a secret question's own value.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: `${'q'.repeat(90)}?`, header: 'A', options: [] },
            { question: 'Why?', header: 'B', options: [] },
          ],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    typeInto(answerFieldOf(el), 'first');
    click(tabsOf(el)[1]!);
    typeInto(answerFieldOf(el), 'second');
    click(buttonNamed(el, 'Submit answers'));
    expect(onRespond).toHaveBeenCalledWith(
      true,
      `${'q'.repeat(79)}…: first\nWhy?: second`,
    );
  });

  it('drops an oversized header, falling back to the question position (twin parser rule)', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: 'a', header: 'h'.repeat(65), options: [] },
            { question: 'b', header: 'h'.repeat(64), options: [] },
          ],
        })}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    // 65 > MAX_QUESTION_HEADER_LENGTH → dropped; 64 is at the inclusive bound.
    expect(tabsOf(el).map((t) => t.textContent)).toEqual([
      'Question 1',
      'h'.repeat(64),
    ]);
  });

  it('a settled multi-question card lists every question and offers no controls', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={true}
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    // Tabs would hide half the record: a settled card is a transcript row.
    expect(tabsOf(el)).toHaveLength(0);
    expect(
      answerButtonsOf(el).filter((button) => !button.disabled),
    ).toHaveLength(0);
    expect(el.querySelector('textarea')).toBeNull();
    expect(el.textContent).toContain('Which color should the header be?');
    expect(el.textContent).toContain('Which font size?');
    expect(verdictOf(el).dataset.outcome).toBe('yes');
  });

  it('tones a settled verdict by outcome — success for allowed, destructive for denied', () => {
    // Tool card: an approved verdict is toned success, not muted.
    const approved = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls' }}
        verdict={true}
        onRespond={vi.fn()}
      />,
    );
    openReceipt(approved);
    const approvedGlyph = verdictOf(approved).querySelector<HTMLElement>(
      '[data-slot="receipt-glyph"]',
    )!;
    expect(approvedGlyph.className).toContain('text-success');
    expect(approvedGlyph.className).not.toContain('text-muted-foreground');

    // Question card: a declined answer is toned destructive.
    const declined = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={false}
        onRespond={vi.fn()}
      />,
    );
    openFold(declined);
    const declinedGlyph = verdictOf(declined).querySelector<HTMLElement>(
      '[data-slot="receipt-glyph"]',
    )!;
    expect(declinedGlyph.className).toContain('text-destructive');
    expect(declinedGlyph.className).not.toContain('text-muted-foreground');
  });
});

describe('ApprovalCard — a screenshot pasted into the answer', () => {
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const PNG_BASE64 = Buffer.from(PNG_BYTES).toString('base64');

  const oneQuestion = {
    questions: [
      { question: 'Which of these looks right?', options: [{ label: 'A' }] },
    ],
  };

  /** Paste an image onto the answer field and wait until it is staged. */
  async function pasteImage(el: HTMLElement): Promise<void> {
    const field = answerFieldOf(el);
    const event = new Event('paste', { bubbles: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [new File([PNG_BYTES], 'shot.png', { type: 'image/png' })],
      },
    });
    await act(async () => {
      field.dispatchEvent(event);
    });
    // FileReader fires `load` on its own schedule, so wait on the observable
    // rather than a fixed tick.
    for (let attempt = 0; ; attempt++) {
      if (el.querySelector('[data-slot="staged-attachment"]')) {
        return;
      }
      if (attempt >= 100) {
        throw new Error('the pasted image never staged');
      }
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    }
  }

  it('hands the bytes back SEPARATELY, and says so in the answer', async () => {
    // The whole point of the third argument: the answer reaches the model as a
    // plain string inside the tool input (`updatedInput.response`, on every
    // question card), so the image cannot ride inside it. It goes out as its
    // own message — and the answer has to say so, or the model acts on the
    // words and meets the screenshot afterwards with no idea it was part of
    // the reply.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(oneQuestion)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    await pasteImage(el);
    typeInto(answerFieldOf(el), 'this one');
    act(() => {
      buttonNamed(el, 'Send answer').click();
    });

    expect(onRespond).toHaveBeenCalledTimes(1);
    const [allow, answer, images] = onRespond.mock.calls[0]!;
    expect(allow).toBe(true);
    expect(answer).toContain('this one');
    expect(answer).toContain('1 image attached');
    expect(images).toEqual([{ mediaType: 'image/png', data: PNG_BASE64 }]);
  });

  it('answering a lone question by CLICKING an option still sends the picture', async () => {
    // For a single non-multiSelect question the option click IS the submit, and
    // it used to pass no images at all — so `respondApproval`'s
    // `if (!images?.length) return;` dropped the staged screenshot and the card
    // settled with no way to resend. This is the one path that lost it, and it
    // is the same card state that `canSubmit` calls answerable.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(oneQuestion)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    await pasteImage(el);
    act(() => {
      buttonNamed(el, 'A').click();
    });

    expect(onRespond).toHaveBeenCalledTimes(1);
    const [allow, answer, images] = onRespond.mock.calls[0]!;
    expect(allow).toBe(true);
    expect(answer).toContain('A');
    expect(answer).toContain('1 image attached');
    expect(images).toEqual([{ mediaType: 'image/png', data: PNG_BASE64 }]);
  });

  it('reserves the image note out of the typing budget', async () => {
    // The note ("1 image attached — sent as the next message") is appended to
    // the answer on BOTH submit paths, and the answer-on-click path has no
    // Submit button to disable — so if the note were not charged here, a
    // full-length typed answer plus a paste would put the verdict past the wire
    // limit and the daemon would drop it with nothing said on the card.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(oneQuestion)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const before = answerFieldOf(el).maxLength;

    await pasteImage(el);

    const after = answerFieldOf(el).maxLength;
    expect(after).toBeLessThan(before);
    // Exactly the note's length, not merely "smaller" — a vaguer assertion
    // would pass on any unrelated shrinkage.
    expect(before - after).toBe(
      '\n(1 image attached — sent as the next message)'.length,
    );
  });

  it('a picture does NOT unlock Submit on a multi-question card', async () => {
    // One image cannot say which tab it belongs to, so it clears the empty-tab
    // gate for a LONE question only. Drop the `questions.length === 1` half of
    // that condition and this card submits with both tabs still empty — the
    // agent receives an answer to neither.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            { question: 'Which colour?', options: [{ label: 'Red' }] },
            { question: 'Which size?', options: [{ label: 'Small' }] },
          ],
        })}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    // Every tab but the last leads with Next question; Submit is not drawn yet.
    expect(buttonNamed(el, 'Next question')).toBeDefined();
    expect(buttonTexts(el)).not.toContain('Submit answers');

    await pasteImage(el);

    expect(buttonNamed(el, 'Next question')).toBeDefined();
    expect(buttonTexts(el)).not.toContain('Submit answers');
  });

  it('a picture alone ANSWERS a lone question', async () => {
    // "Which of these looks right?" is answered by the picture. Requiring a
    // typed word alongside it would leave the user with a staged screenshot
    // and a disabled button, which is the shape of the original complaint.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(oneQuestion)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(buttonNamed(el, 'Send answer').disabled).toBe(true);

    await pasteImage(el);

    expect(buttonNamed(el, 'Send answer').disabled).toBe(false);
  });

  it('sends NO third argument when nothing was pasted', async () => {
    // The arity is load-bearing: `respondApproval` starts a whole extra
    // message delivery on a non-empty third argument, and an empty array
    // passed here would post a message carrying nothing at all.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(oneQuestion)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    typeInto(answerFieldOf(el), 'no picture here');
    act(() => {
      buttonNamed(el, 'Send answer').click();
    });

    expect(onRespond).toHaveBeenCalledWith(true, 'no picture here');
  });
});

describe('ApprovalCard — a screenshot belongs to the TAB it was pasted into', () => {
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

  const threeQuestions = {
    questions: [
      { question: 'How was it launched?', header: 'Launch' },
      { question: 'What did you click?', header: 'Click' },
      { question: 'Does it repeat?', header: 'Repeat' },
    ],
  };

  /** Paste an image onto whichever answer field is on screen. */
  async function pasteImage(el: HTMLElement): Promise<void> {
    const field = answerFieldOf(el);
    const event = new Event('paste', { bubbles: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [new File([PNG_BYTES], 'shot.png', { type: 'image/png' })],
      },
    });
    await act(async () => {
      field.dispatchEvent(event);
    });
    for (let attempt = 0; ; attempt++) {
      if (el.querySelector('[data-slot="staged-attachment"]')) {
        return;
      }
      if (attempt >= 100) {
        throw new Error('the pasted image never staged');
      }
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    }
  }

  const thumbnails = (el: HTMLElement): number =>
    el.querySelectorAll('[data-slot="staged-attachment"]').length;

  it('shows the thumbnail on that tab ALONE', async () => {
    // The report: "when i attach photo to question - it should be attached to
    // tab where i inserted it, not to all". One `useAttachments` stages the
    // whole card, so before the owner tag the strip drew every image under
    // every question.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(threeQuestions)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    click(tabsOf(el)[1]!);
    await pasteImage(el);
    expect(thumbnails(el)).toBe(1);

    click(tabsOf(el)[0]!);
    expect(thumbnails(el)).toBe(0);
    click(tabsOf(el)[2]!);
    expect(thumbnails(el)).toBe(0);
    click(tabsOf(el)[1]!);
    expect(thumbnails(el)).toBe(1);
  });

  it('announces it on the LINE of the question it answers', async () => {
    // The submission is one labelled line per question, and this is what makes
    // the picture legible to the model: an image note appended once at the end
    // of the whole card says a screenshot is coming and nothing about which of
    // three questions it is about.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(threeQuestions)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    typeInto(answerFieldOf(el), 'from the Dock');
    click(tabsOf(el)[1]!);
    await pasteImage(el);
    click(tabsOf(el)[2]!);
    typeInto(answerFieldOf(el), 'once');

    click(buttonNamed(el, 'Submit answers'));

    const [, answer] = onRespond.mock.calls[0]!;
    const lines = String(answer).split('\n');
    expect(lines[0]).toBe('How was it launched?: from the Dock');
    expect(lines[1]).toBe('What did you click?: ');
    expect(lines[2]).toContain('1 image attached');
    expect(lines[3]).toBe('Does it repeat?: once');
  });

  it('counts an image-only tab as ANSWERED', async () => {
    // It could not before: the empty-tab gate had a carve-out for a LONE
    // question only, on the stated grounds that one image cannot say which tab
    // it belongs to. With an owner it can, so a tab answered with a picture is
    // an answered tab on every card.
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(threeQuestions)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    typeInto(answerFieldOf(el), 'from the Dock');
    click(tabsOf(el)[2]!);
    typeInto(answerFieldOf(el), 'once');
    click(tabsOf(el)[1]!);
    expect(buttonNamed(el, 'Submit answers').disabled).toBe(true);
    expect(el.textContent).toContain('2 of 3 answered');

    await pasteImage(el);

    expect(buttonNamed(el, 'Submit answers').disabled).toBe(false);
    expect(el.textContent).not.toContain('still empty');
  });
});

describe('ApprovalCard — Enter moves to the next question', () => {
  const twoQuestions = {
    questions: [
      { question: 'Which folder?', header: 'Folder' },
      { question: 'Which branch?', header: 'Branch' },
    ],
  };

  const pressEnter = (input: HTMLTextAreaElement): void => {
    act(() => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
  };

  it('advances instead of doing nothing', () => {
    // The report: "when i press enter - it should go to next tab
    // automatically". Picking an OPTION has advanced since the tabs were
    // introduced; typing did not, so a card of free-text questions was answered
    // by typing, reaching for the mouse, typing, reaching for the mouse again —
    // and Enter, the key the field itself invites, did nothing at all.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(twoQuestions)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    typeInto(answerFieldOf(el), '/tmp/a');
    pressEnter(answerFieldOf(el));

    expect(tabsOf(el)[1]!.getAttribute('aria-selected')).toBe('true');
    // …and it has not spent the one-shot verdict on a half-filled card.
    expect(onRespond).not.toHaveBeenCalled();
  });

  it('submits from the LAST tab still empty, under the button’s own gate', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(twoQuestions)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    typeInto(answerFieldOf(el), '/tmp/a');
    pressEnter(answerFieldOf(el));
    typeInto(answerFieldOf(el), 'main');
    pressEnter(answerFieldOf(el));

    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(String(onRespond.mock.calls[0]![1])).toBe(
      'Which folder?: /tmp/a\nWhich branch?: main',
    );
  });

  it('moves ON from an empty tab rather than submitting it blank', () => {
    // The verdict is one-shot, so the dangerous reading of "Enter submits" is
    // an Enter pressed on a tab the user has not filled in. `nextTab` is the
    // next EMPTY tab and never the current one, so there is always somewhere to
    // go while anything is unanswered — Submit stays the only way to finish.
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(twoQuestions)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    pressEnter(answerFieldOf(el));

    expect(onRespond).not.toHaveBeenCalled();
    expect(tabsOf(el)[1]!.getAttribute('aria-selected')).toBe('true');
  });

  it('leads a PROPOSAL with what the change does, not "asks to run a tool"', () => {
    // The tool tells the model its `summary` is shown as the card's heading.
    // It was collected, stored, and never rendered — a promise the interface
    // did not keep, found by looking at a real card.
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{
          file_path: 'processor.ts',
          old_string: 'const t = 30;',
          new_string: 'const t = 60;',
          summary: 'Raise the queue timeout from 30s to 60s',
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('Raise the queue timeout from 30s to 60s');
    // Approving this APPLIES a change; it is not a request to run something.
    expect(el.textContent).not.toContain('asks to run a tool');
    expect(el.textContent).toContain('const t = 60;');
  });

  it('draws an analysis’s project-instructions change as its changed lines under its own heading', () => {
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{
          summary: 'Change the instructions of project Billing',
          projectId: 'p-billing',
          project: 'Billing',
          diff: '@@ -1,2 +1,2 @@\n Keep cards small.\n-Use yarn.\n+Use pnpm.',
          old_string: 'Keep cards small.\nUse yarn.',
          new_string: 'Keep cards small.\nUse pnpm.',
          ids: ['P-1'],
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain(
      'Change the instructions of project Billing',
    );
    expect(el.textContent).not.toContain('asks to run a tool');
    expect(el.textContent).toContain('Carries out P-1');
    expect(el.querySelector('[data-slot="diff"]')).toBeNull();
    const lines = [
      ...el.querySelectorAll('[data-slot="unified-diff"] > div'),
    ].map((line) => line.textContent);
    expect(lines).toEqual([
      '@@ -1,2 +1,2 @@',
      ' Keep cards small.',
      '-Use yarn.',
      '+Use pnpm.',
    ]);
  });

  it('says beside Apply what a proposed change’s Apply saved', () => {
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{ diff: '@@ -1 +1 @@\n-a\n+b', new_string: 'b' }}
        verdict={true}
        answer="saved as revision 4"
        outcome="saved"
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('You approved');
    expect(verdictOf(el).textContent).toContain('saved as revision 4');
  });

  it('reads an Apply that could not be written as a refused verdict, saying not saved', () => {
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{ diff: '@@ -1 +1 @@\n-a\n+b', new_string: 'b' }}
        verdict={true}
        answer="the project has been deleted"
        outcome="not-saved"
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('no');
    expect(verdictOf(el).textContent).toContain(
      'Not saved — the project has been deleted',
    );
  });

  it('still names a proposal when the agent wrote no summary', () => {
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{ file_path: 'a.ts', new_string: 'x' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('Agent proposes a change');
  });

  it('leaves every OTHER tool’s heading alone, summary or not', () => {
    // Scoped to the tool name rather than to any input carrying a `summary`
    // key: the word is generic, and this line replaces the whole heading.
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls', summary: 'not mine' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    // The HEADING is what this pins — the raw-JSON body below it still prints
    // every argument verbatim, `summary` included, exactly as it always has.
    expect(el.querySelector('[data-slot="row-text"]')?.textContent).toBe(
      'Agent wants to run a command',
    );
  });

  it('shows an old propose_patch approval as a plain tool request, with no diff', () => {
    // A row written before the tool was removed still reaches this card. It
    // must render the generic body, not a change nobody can apply from here.
    const el = render(
      <ApprovalCard
        toolName="propose_patch"
        input={{
          file_path: 'a.ts',
          old_string: 'const t = 30;',
          new_string: 'const t = 60;',
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.querySelector('[data-slot="row-text"]')?.textContent).toBe(
      'Agent wants to run a tool',
    );
    expect(el.querySelector('[data-slot="diff"]')).toBeNull();
    expect(el.querySelector('[data-slot="unified-diff"]')).toBeNull();
    expect(el.textContent).toContain('const t = 60;');
  });
});

describe('ApprovalCard — hazardous-character warning', () => {
  // Built from numeric codepoints, never typed literally: the repo's
  // pre-commit hook refuses any staged .ts/.tsx whose blob git classifies as
  // binary (a NUL in the first 8000 bytes), and a bidi override sitting
  // literally in this file would itself reorder the source around it.
  const RIGHT_TO_LEFT_OVERRIDE = String.fromCodePoint(0x202e);
  const ZERO_WIDTH_SPACE = String.fromCodePoint(0x200b);
  const CYRILLIC_A = String.fromCodePoint(0x0430); // visually "a"

  it('warns and gates Approve on a bidi override, and leaves Deny free', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `rm -rf ${RIGHT_TO_LEFT_OVERRIDE}tmp` }}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    // The BANNER never renders the character itself — it would reorder the
    // warning around it. `inputPreview`'s own `<pre>` is a separate element
    // that legitimately shows the raw byte (it exists to show bytes
    // verbatim), so the assertion is scoped to the banner alone.
    const banner = el.querySelector('[data-slot="hazard-warning"]')!;
    expect(banner.textContent).toContain('U+202E');
    expect(banner.textContent).not.toContain(RIGHT_TO_LEFT_OVERRIDE);

    const approve = buttonNamed(el, 'Approve');
    const deny = buttonNamed(el, 'Deny');
    expect(approve.disabled).toBe(true);
    expect(deny.disabled).toBe(false);

    click(deny);
    expect(onRespond).toHaveBeenLastCalledWith(false);
  });

  it('names one character ONCE, though the overlapping scans see it twice', () => {
    // A patch's `new_string` is read inside the input's JSON and again from the
    // diff body, so one override produces two hits at two offsets. The row
    // carries no offset, so undeduplicated they render as the identical
    // sentence twice and read as two separate hazards.
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{
          file_path: '/x.ts',
          old_string: 'const a = 1;',
          new_string: `const a = 2;${RIGHT_TO_LEFT_OVERRIDE} // safe`,
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    const banner = el.querySelector('[data-slot="hazard-warning"]')!;
    const rows = banner.textContent?.split('U+202E').length ?? 0;
    expect(rows - 1).toBe(1);
  });

  it('scans the TOOL NAME, which names what is about to run', () => {
    // `toolName` is a sibling prop, not part of `input`, and the badge renders
    // it. For an MCP tool the name comes from a third-party server's own
    // `tools/list`, so it is exactly as untrusted as the arguments.
    const el = render(
      <ApprovalCard
        toolName={`Bash${RIGHT_TO_LEFT_OVERRIDE}`}
        input={{ command: 'ls' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    const banner = el.querySelector('[data-slot="hazard-warning"]');
    expect(banner?.textContent).toContain('U+202E');
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);
  });

  it('scans the DIFF body, which the patch arm renders RAW', () => {
    // The compact JSON escapes C0 controls, and the diff arm prints
    // `new_string` verbatim — so an escape character is displayed but would be
    // invisible to a scan of the JSON alone. This is the arm where a hidden
    // character matters most.
    const ESCAPE = String.fromCodePoint(0x1b);
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{
          file_path: '/x.ts',
          old_string: 'const a = 1;',
          new_string: `const a = 2;${ESCAPE}[31m`,
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    const banner = el.querySelector('[data-slot="hazard-warning"]');
    expect(banner?.textContent).toContain('U+001B');
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);
  });

  it('does not FABRICATE a look-alike hit at a line join in the diff', () => {
    // The diff is re-scanned with `\n\t\r` neutralized, and REMOVING them glues
    // the lines either side into one token: a Cyrillic comment above an
    // unindented Latin line became the single word `Проверкаexport`, which is a
    // genuine mixed-script token and was reported as a look-alike hazard —
    // naming plain `U+0065` as the danger. The same join happened between
    // `oldText` and `newText`, which were concatenated with nothing between
    // them at all. Both are separated by a space, which is `\p{Zs}` and so in
    // none of the three classes: a real hazard still reaches the detector while
    // the separator invents none.
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{
          file_path: '/x.ts',
          old_string: '// Проверка\nexport function foo() {}',
          new_string: '// Проверка\nexport function bar() {}',
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    expect(el.querySelector('[data-slot="hazard-warning"]')).toBeNull();
    expect(buttonNamed(el, 'Approve').disabled).toBe(false);
  });

  it('stays quiet on an ordinary MULTI-LINE command', () => {
    // The one case the compact-vs-pretty scan choice exists for. Newlines and
    // tabs are `\p{Cc}`, so scanning the PRETTY-printed preview — or the input's
    // value strings directly — would put the red banner and the acknowledgement
    // toggle on every multi-line patch and shell script the agent ever
    // proposes, which is how a gate stops being read and starts being ticked.
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'set -e\nrm -rf /tmp/x\necho done\n' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    expect(el.querySelector('[data-slot="hazard-warning"]')).toBeNull();
    expect(buttonNamed(el, 'Approve').disabled).toBe(false);
  });

  it('unlocks Approve once the acknowledgement switch is ticked', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `echo ${ZERO_WIDTH_SPACE}hidden` }}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);

    const ack = el.querySelector<HTMLButtonElement>('[role="switch"]')!;
    click(ack);
    expect(buttonNamed(el, 'Approve').disabled).toBe(false);

    click(buttonNamed(el, 'Approve'));
    expect(onRespond).toHaveBeenLastCalledWith(true);
  });

  it('does not gate Approve on a mixedScript-only hit, and offers no acknowledgement control', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `p${CYRILLIC_A}ypal --version` }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('U+0430');
    expect(buttonNamed(el, 'Approve').disabled).toBe(false);
    expect(el.querySelector('[role="switch"]')).toBeNull();
  });

  it('shows no warning at all for plain input', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls -la' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).not.toContain('U+');
    expect(buttonNamed(el, 'Approve').disabled).toBe(false);
  });

  it('warns above a rendered DIFF too, not only above raw JSON', () => {
    // The banner sits OUTSIDE the diff/pre ternary, so a hazard hiding in an
    // Edit's `new_string` must gate exactly as one in a plain tool call does.
    const el = render(
      <ApprovalCard
        toolName="Edit"
        input={{
          file_path: '/proj/a.txt',
          old_string: 'before',
          new_string: `after${RIGHT_TO_LEFT_OVERRIDE}`,
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('U+202E');
    expect(el.querySelector('[data-slot="diff"]')).not.toBeNull();
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);
  });

  it('resets the acknowledgement when the same card starts describing different content', () => {
    // A user who ticked once must not arrive pre-ticked for a different,
    // genuinely dangerous input — exercised here as a prop update on the SAME
    // component instance, not a fresh mount.
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `rm -rf ${RIGHT_TO_LEFT_OVERRIDE}a` }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    click(el.querySelector<HTMLButtonElement>('[role="switch"]')!);
    expect(buttonNamed(el, 'Approve').disabled).toBe(false);

    act(() => {
      root!.render(
        <ApprovalCard
          toolName="Bash"
          input={{ command: `rm -rf ${RIGHT_TO_LEFT_OVERRIDE}b` }}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
    });
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);
  });

  describe('question card fold', () => {
    beforeEach(() => {
      localStorage.clear();
    });
    afterEach(() => {
      localStorage.clear();
      vi.restoreAllMocks();
    });

    const QUESTION_INPUT = {
      questions: [
        {
          question: 'Which color should the header be?',
          header: 'Color',
          options: [{ label: 'Red' }, { label: 'Blue' }],
          multiSelect: false,
        },
      ],
    };

    it('folds to its header and a summary line, and opens again', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      const toggle = toggleOf(el);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(el.querySelector('textarea')).not.toBeNull();

      click(toggle);
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('false');
      // The body is gone: no options, no field, no Answer/Decline.
      expect(el.querySelector('textarea')).toBeNull();
      expect(answerControlsOf(el)).toHaveLength(0);
      const summary = el.querySelector('[data-slot="question-card-summary"]');
      expect(summary?.textContent).toBe('Which color should the header be?');

      click(toggleOf(el));
      expect(el.querySelector('textarea')).not.toBeNull();
      expect(buttonNamed(el, 'Decline')).toBeDefined();
    });

    it('points its chevron DOWN while folded and UP while open', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      const chevron = (): Element | null =>
        el.querySelector('[data-slot="question-card-chevron"]');

      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('true');
      expect(chevron()?.getAttribute('data-state')).toBe('open');
      click(toggleOf(el));
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('false');
      expect(chevron()?.getAttribute('data-state')).toBe('closed');
    });

    it('keeps a half-typed answer across a fold — folding only hides the body', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      typeInto(answerFieldOf(el), 'Teal, to match the logo');
      click(toggleOf(el));
      click(toggleOf(el));
      expect(answerFieldOf(el).value).toBe('Teal, to match the logo');
    });

    it('a folded multi-question card says how far the answers have got', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({
            questions: [
              { question: 'Which color?', options: [{ label: 'Red' }] },
              { question: 'Which **size**?', options: [{ label: 'S' }] },
            ],
          })}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      click(buttonNamed(el, 'Red'));
      // Picking advanced to the second tab, so that is the question named —
      // as plain text, never with its markdown markers.
      click(toggleOf(el));
      expect(
        el.querySelector('[data-slot="question-card-summary"]')?.textContent,
      ).toBe('1 of 2 answered · Which size?');
    });

    it('a folded settled card still shows the answer that was sent', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={true}
          answer={'Blue\nthe lighter one'}
          onRespond={vi.fn()}
        />,
      );
      expect(
        el.querySelector('[data-slot="question-card-summary"]')?.textContent,
      ).toBe('✓ answered · Blue\nthe lighter one');
    });

    it('a folded settled card puts the whole answer in its body, held to three lines', () => {
      const answer =
        'Make the header blue. Use the lighter one, and keep the logo border as it is.';
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={true}
          answer={answer}
          onRespond={vi.fn()}
        />,
      );
      const summary = el.querySelector<HTMLElement>(
        '[data-slot="question-card-summary"]',
      );
      expect(summary?.textContent).toBe(`✓ answered · ${answer}`);
      expect(
        summary?.closest('[data-slot="transcript-card-body"]'),
      ).not.toBeNull();
      expect(
        summary?.closest('[data-slot="transcript-card-header"]'),
      ).toBeNull();
      expect(summary?.className).toContain('line-clamp-3');
      expect(summary?.className).toContain('text-success');
    });

    it('a folded settled card keeps its title in the header, and the answer out of it', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={true}
          answer="Blue"
          onRespond={vi.fn()}
        />,
      );
      const header = el.querySelector<HTMLElement>(
        '[data-slot="transcript-card-header"]',
      );
      expect(
        el.querySelector('[data-slot="question-card-title"]')?.textContent,
      ).toBe('Agent asks');
      expect(header?.textContent).not.toContain('answered');
      expect(
        header?.querySelector('[data-slot="question-card-chevron"]'),
      ).not.toBeNull();
    });

    it('Show more opens a long answer in full and leaves the card folded', () => {
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(
        120,
      );
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
        40,
      );
      const answer = 'The header should be blue, in the lighter tone. '
        .repeat(3)
        .trim();
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={true}
          answer={answer}
          onRespond={vi.fn()}
        />,
      );
      const more = el.querySelector<HTMLButtonElement>(
        '[data-slot="transcript-card-body"] button',
      );
      expect(more?.textContent).toContain('Show more');

      click(more!);

      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('false');
      const summary = el.querySelector<HTMLElement>(
        '[data-slot="question-card-summary"]',
      );
      expect(summary?.className).not.toContain('line-clamp-3');
      expect(summary?.textContent).toBe(`✓ answered · ${answer}`);
    });

    it('an answered card folds to its summary, and a press opens the card with its verdict', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={true}
          answer="Blue"
          onRespond={vi.fn()}
        />,
      );
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('false');
      expect(
        el.querySelector('[data-slot="question-card-summary"]')?.textContent,
      ).toBe('✓ answered · Blue');
      expect(
        el.querySelector('[data-slot="question-card-summary"]')?.className,
      ).toContain('text-success');
      expect(answerControlsOf(el)).toHaveLength(0);
      expect(el.querySelector('[data-slot="card-verdict"]')).toBeNull();
      expect(el.textContent).not.toContain('Red');

      openFold(el);
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('true');
      expect(el.textContent).toContain('Which color should the header be?');
      expect(verdictOf(el).dataset.outcome).toBe('yes');
      expect(verdictOf(el).textContent).toContain('You answered');
      expect(verdictOf(el).textContent).toContain('Blue');
    });

    it('a declined card folds to its summary naming the question it declined, and a press opens its verdict', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={false}
          onRespond={vi.fn()}
        />,
      );
      const summary = el.querySelector<HTMLElement>(
        '[data-slot="question-card-summary"]',
      );
      expect(summary?.textContent).toBe('✗ declined');
      expect(summary?.className).toContain('text-destructive');
      expect(
        summary?.closest('[data-slot="transcript-card-body"]'),
      ).not.toBeNull();
      expect(
        summary?.closest('[data-slot="transcript-card-header"]'),
      ).toBeNull();
      expect(summary?.title).toContain('Which color should the header be?');
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('false');

      openFold(el);
      expect(verdictOf(el).dataset.outcome).toBe('no');
      expect(verdictOf(el).textContent).toContain('You declined');
    });

    it('a folded settled multi-question card names its first question and how many follow', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({
            questions: [
              { question: 'Which color?', options: [{ label: 'Red' }] },
              { question: 'Which **size**?', options: [{ label: 'S' }] },
            ],
          })}
          verdict={false}
          onRespond={vi.fn()}
        />,
      );
      expect(
        el.querySelector<HTMLElement>('[data-slot="question-card-summary"]')
          ?.title,
      ).toContain('Which color? (+1 more)');
    });

    it('a pending card answered while it is open folds to its summary', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('true');

      act(() => {
        root!.render(
          <ApprovalCard
            toolName="AskUserQuestion"
            {...cardRow(QUESTION_INPUT)}
            verdict={true}
            answer="Blue"
            onRespond={vi.fn()}
          />,
        );
      });
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('false');
      expect(
        el.querySelector('[data-slot="question-card-summary"]')?.textContent,
      ).toBe('✓ answered · Blue');
    });

    it('a card the user folded and reopened while pending folds once answered, and a press after the answer opens it', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={null}
          requestId="req-open-press"
          onRespond={vi.fn()}
        />,
      );
      click(toggleOf(el));
      click(toggleOf(el));

      act(() => {
        root!.render(
          <ApprovalCard
            toolName="AskUserQuestion"
            {...cardRow(QUESTION_INPUT)}
            verdict={true}
            answer="Blue"
            requestId="req-open-press"
            onRespond={vi.fn()}
          />,
        );
      });
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('false');
      click(toggleOf(el));
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('true');
      expect(verdictOf(el).dataset.outcome).toBe('yes');
    });

    it('a press on an answered question card is remembered in its thread across a remount', () => {
      const card = (
        <ThreadUiMemoryContext.Provider value="thread-question-fold">
          <ApprovalCard
            toolName="AskUserQuestion"
            {...cardRow(QUESTION_INPUT)}
            verdict={true}
            answer="Blue"
            requestId="req-remembered"
            onRespond={vi.fn()}
          />
        </ThreadUiMemoryContext.Provider>
      );
      const el = render(card);
      openFold(el);
      expect(toggleOf(el).getAttribute('aria-expanded')).toBe('true');

      act(() => {
        root!.unmount();
      });
      container!.remove();
      const remounted = render(card);
      expect(toggleOf(remounted).getAttribute('aria-expanded')).toBe('true');
    });

    it('an expanded answered card shows the options it offered, the one picked marked and inert', () => {
      const onRespond = vi.fn();
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={true}
          answer="Blue"
          onRespond={onRespond}
        />,
      );
      openFold(el);
      expect(buttonNamed(el, 'Blue').getAttribute('aria-pressed')).toBe('true');
      expect(buttonNamed(el, 'Red').getAttribute('aria-pressed')).toBe('false');
      expect(buttonNamed(el, 'Red').disabled).toBe(true);
      click(buttonNamed(el, 'Red'));
      expect(onRespond).not.toHaveBeenCalled();
    });

    it('an answered multi-select card marks exactly the labels picked, not the typed qualifier', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({
            questions: [
              {
                question: 'Which parts?',
                options: [
                  { label: 'Red' },
                  { label: 'Blue' },
                  { label: 'Green' },
                ],
                multiSelect: true,
              },
            ],
          })}
          verdict={true}
          answer="Red, Green, the lighter one"
          onRespond={vi.fn()}
        />,
      );
      openFold(el);
      expect(pressedLabelsOf(el)).toEqual(['Red', 'Green']);
    });

    it("an answered multi-question card marks each question's own picks", () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({
            questions: [
              {
                question: 'Which color?',
                header: 'Color',
                options: [{ label: 'Red' }, { label: 'Blue' }],
                multiSelect: false,
              },
              {
                question: 'Which sizes?',
                header: 'Size',
                options: [{ label: 'S' }, { label: 'M' }],
                multiSelect: true,
              },
            ],
          })}
          verdict={true}
          answer={'Which color?: Blue\nWhich sizes?: S, M'}
          onRespond={vi.fn()}
        />,
      );
      openFold(el);
      expect(pressedLabelsOf(el)).toEqual(['Blue', 'S', 'M']);
    });

    it('a declined card shows its options with nothing marked', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(QUESTION_INPUT)}
          verdict={false}
          onRespond={vi.fn()}
        />,
      );
      openFold(el);
      expect(buttonNamed(el, 'Red')).toBeDefined();
      expect(buttonNamed(el, 'Blue')).toBeDefined();
      expect(pressedLabelsOf(el)).toEqual([]);
    });

    it('a secret question marks none of its options', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({
            questions: [
              {
                question: 'Paste the token',
                options: [{ label: 'Red' }, { label: 'Blue' }],
                secret: true,
              },
            ],
          })}
          verdict={true}
          answer="Blue"
          onRespond={vi.fn()}
        />,
      );
      openFold(el);
      expect(buttonNamed(el, 'Blue')).toBeDefined();
      expect(pressedLabelsOf(el)).toEqual([]);
    });

    it('a question with no options draws no option list', () => {
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({
            questions: [{ question: 'Anything else?', options: [] }],
          })}
          verdict={true}
          answer="Nothing"
          onRespond={vi.fn()}
        />,
      );
      openFold(el);
      expect(verdictOf(el).textContent).toContain('Nothing');
      expect(el.querySelector('[role="group"]')).toBeNull();
    });
  });
});

describe('pickedLabelsOf', () => {
  const asked = (question: string, options: string[], secret = false) => ({
    question,
    header: null,
    options,
    details: options.map(() => null),
    previews: [],
    multiSelect: true,
    secret,
  });

  it('marks the one label an answer spells out whole', () => {
    expect(pickedLabelsOf([asked('Q', ['Red', 'Blue'])], 'Blue', 0)).toEqual([
      'Blue',
    ]);
  });

  it('marks each label of a multi-pick answer, and not the typed qualifier', () => {
    expect(
      pickedLabelsOf(
        [asked('Q', ['Red', 'Blue', 'Green'])],
        'Red, Green, the lighter one',
        0,
      ),
    ).toEqual(['Red', 'Green']);
  });

  it('does not cut a label holding ", " into its parts, so a shorter label beside it is not marked', () => {
    expect(
      pickedLabelsOf([asked('Q', ['Red', 'Red, dark'])], 'Red, dark', 0),
    ).toEqual(['Red, dark']);
  });

  it('marks a label holding ", " when it is the pick', () => {
    expect(
      pickedLabelsOf([asked('Q', ['Red, dark', 'Blue'])], 'Red, dark', 0),
    ).toEqual(['Red, dark']);
  });

  it('marks nothing from part of a label', () => {
    expect(pickedLabelsOf([asked('Q', ['Red, dark'])], 'Red', 0)).toEqual([]);
  });

  it('ignores the image note an answer carries, of any count', () => {
    for (const count of [1, 3]) {
      expect(
        pickedLabelsOf(
          [asked('Q', ['Red', 'Blue'])],
          `Blue${imagesAttachedNote(count)}`,
          0,
        ),
      ).toEqual(['Blue']);
    }
  });

  it("reads one question's own line of a multi-question answer", () => {
    const questions = [
      asked('Which color?', ['Red', 'Blue']),
      asked('Which size?', ['S', 'M']),
    ];
    const answer = 'Which color?: Blue\nWhich size?: S';
    expect(pickedLabelsOf(questions, answer, 0)).toEqual(['Blue']);
    expect(pickedLabelsOf(questions, answer, 1)).toEqual(['S']);
  });

  it('keeps an image note on its own line out of a multi-question answer', () => {
    const questions = [
      asked('Which color?', ['Red', 'Blue']),
      asked('Which size?', ['S', 'M']),
    ];
    const answer = `Which color?: Red${imagesAttachedNote(2)}\nWhich size?: M`;
    expect(pickedLabelsOf(questions, answer, 0)).toEqual(['Red']);
    expect(pickedLabelsOf(questions, answer, 1)).toEqual(['M']);
  });

  it('marks nothing for a secret question, a null answer or a missing line', () => {
    expect(pickedLabelsOf([asked('Q', ['Red'], true)], 'Red', 0)).toEqual([]);
    expect(pickedLabelsOf([asked('Q', ['Red'])], null, 0)).toEqual([]);
    expect(
      pickedLabelsOf([asked('Q1', ['Red']), asked('Q2', ['S'])], 'Q1: Red', 1),
    ).toEqual([]);
  });
});

describe("ApprovalCard — the agent's remembering options", () => {
  const SESSION = {
    id: 'session',
    label: 'Allow for this session',
    allow: true,
    scope: 'session',
  };

  it("warns on geniro's gallery that remembering covers every later download, and only there", () => {
    const warning =
      'Remembering this lets every later gallery download pictures';
    for (const toolName of [
      'mcp__geniro-1a2b3c4d__show_gallery',
      'geniro-1a2b3c4d-show_gallery: show_gallery',
      // codex's name for a geniro call it cannot pin to one tool
      'mcp__geniro-1a2b3c4d',
    ]) {
      const el = render(
        <ApprovalCard
          toolName={toolName}
          input={{ images: ['https://cdn.example/a.png'] }}
          options={[SESSION]}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      expect(el.textContent).toContain(warning);
    }
    const monitor = render(
      <ApprovalCard
        toolName="mcp__geniro-1a2b3c4d__monitor"
        input={{ command: 'gh run watch 1' }}
        options={[SESSION]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(monitor.textContent).not.toContain(warning);
    const noRemember = render(
      <ApprovalCard
        toolName="mcp__geniro-1a2b3c4d__show_gallery"
        input={{ images: ['https://cdn.example/a.png'] }}
        options={[]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(noRemember.textContent).not.toContain(warning);
  });

  it("warns on geniro's monitor that remembering covers every later command, and only there", () => {
    const warning = 'Remembering this approves every command a monitor runs';
    for (const toolName of [
      'mcp__geniro-1a2b3c4d__monitor',
      'geniro-1a2b3c4d-monitor: monitor',
      // codex's name for a geniro call it cannot pin to one tool
      'mcp__geniro-1a2b3c4d',
    ]) {
      const el = render(
        <ApprovalCard
          toolName={toolName}
          input={{ command: 'gh run watch 1' }}
          options={[SESSION]}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      expect(el.textContent).toContain(warning);
    }
    const bash = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'npm test' }}
        options={[SESSION]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(bash.textContent).not.toContain(warning);
    const noRemember = render(
      <ApprovalCard
        toolName="mcp__geniro-1a2b3c4d__monitor"
        input={{ command: 'gh run watch 1' }}
        options={[]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(noRemember.textContent).not.toContain(warning);
  });

  it('draws each offered option between Approve and Deny, and sends its id when pressed', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'npm test' }}
        options={[SESSION]}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(
      [...el.querySelectorAll('button')]
        .filter((button) => button.textContent !== 'Show raw')
        .map((button) => button.textContent),
    ).toEqual(['Approve', 'Allow for this session', 'Deny']);

    click(buttonNamed(el, 'Allow for this session'));
    expect(onRespond).toHaveBeenLastCalledWith(
      true,
      undefined,
      undefined,
      'session',
    );
    // One-shot, like Approve: the card freezes until the verdict round-trips.
    expect(el.textContent).toContain('Sending…');
    expect(buttonNamed(el, 'Approve')).toBeUndefined();
  });

  it('keeps Approve a one-time answer that names no option', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'npm test' }}
        options={[SESSION]}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    click(buttonNamed(el, 'Approve'));
    expect(onRespond).toHaveBeenLastCalledWith(true);
  });

  it('says on a settled card how long the answer lasts', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'npm test' }}
        options={[SESSION]}
        verdict={true}
        verdictOption="Allow for this session"
        onRespond={() => {}}
      />,
    );
    openReceipt(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('You approved');
    expect(verdictOf(el).textContent).toContain('Allow for this session');
    expect(buttonNamed(el, 'Allow for this session')).toBeUndefined();
  });

  it('drops an option it cannot read rather than drawing a guessed one', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'npm test' }}
        options={[
          { ...SESSION, scope: 'forever' },
          { ...SESSION, id: '' },
          { ...SESSION, allow: 'yes' },
          { ...SESSION, label: '   ' },
          'junk',
          { ...SESSION, id: 'always', label: 'Always allow', scope: 'always' },
        ]}
        verdict={null}
        onRespond={() => {}}
      />,
    );
    expect(
      [...el.querySelectorAll('button')]
        .filter((button) => button.textContent !== 'Show raw')
        .map((button) => button.textContent),
    ).toEqual(['Approve', 'Always allow', 'Deny']);
  });

  it('gates an allowing option on the hazard tick exactly as Approve', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `rm -rf ${String.fromCodePoint(0x202e)}tmp` }}
        options={[SESSION]}
        verdict={null}
        onRespond={() => {}}
      />,
    );
    expect(buttonNamed(el, 'Approve').disabled).toBe(true);
    expect(buttonNamed(el, 'Allow for this session').disabled).toBe(true);
    expect(buttonNamed(el, 'Deny').disabled).toBe(false);
  });

  it('offers no options on a question card — a question is answered, not remembered', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow({
          questions: [
            {
              question: 'Which?',
              header: null,
              options: [{ label: 'A' }, { label: 'B' }],
              multiSelect: false,
            },
          ],
        })}
        options={[SESSION]}
        verdict={null}
        onRespond={() => {}}
      />,
    );
    expect(buttonNamed(el, 'Allow for this session')).toBeUndefined();
  });
});

describe("a question the thread asked, on the thread's own card", () => {
  const QUESTIONS = [
    {
      question: 'Which cache should I clear?',
      header: 'Cache',
      options: [{ label: 'Redis', description: 'the shared one' }],
      multiSelect: false,
    },
  ];
  const PLAN = {
    artifactId: 'plan',
    version: 1,
    title: 'Plan',
    summary: null,
    key: 'k',
  };
  const NOTES = {
    artifactId: 'notes',
    version: 1,
    title: 'Notes',
    summary: null,
    key: 'k2',
  };

  async function flush(): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  }

  it('draws its pages as compact cards, and no page content, while the question is open', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN]),
    });
    const el = render(
      <ThreadContextReaderContext.Provider value={reader}>
        <ApprovalCard
          toolName="AskUserQuestion"
          input={{ questions: QUESTIONS }}
          questions={QUESTIONS}
          verdict={null}
          onRespond={vi.fn()}
          runId="thread-1"
          attached={{
            attachments: [
              {
                kind: 'artifact',
                artifactId: 'plan',
                title: 'Plan',
                version: 1,
              },
            ],
          }}
        />
      </ThreadContextReaderContext.Provider>,
    );
    await flush();

    expect(
      el.querySelectorAll('[data-slot="question-attachment"] button'),
    ).toHaveLength(1);
    expect(el.querySelector('iframe')).toBeNull();
  });

  it("draws the thread's own question's page once, between its header and the question, with no link in the header", async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN]),
    });
    const el = render(
      <ThreadContextReaderContext.Provider value={reader}>
        <ApprovalCard
          toolName="AskUserQuestion"
          input={{ questions: QUESTIONS }}
          questions={QUESTIONS}
          verdict={null}
          onRespond={vi.fn()}
          runId="thread-1"
          attached={{
            attachments: [
              {
                kind: 'artifact',
                artifactId: 'plan',
                title: 'Plan',
                version: 1,
              },
            ],
          }}
        />
      </ThreadContextReaderContext.Provider>,
    );
    await flush();

    const header = el.querySelector('[data-slot="question-card-title"]')!;
    const pages = el.querySelectorAll('[data-slot="question-attachment"]');
    const field = el.querySelector('textarea, input')!;
    expect(
      el.querySelector('[data-slot="question-pages-head-link"]'),
    ).toBeNull();
    expect(pages).toHaveLength(1);
    expect(
      header.compareDocumentPosition(pages[0]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      pages[0]!.compareDocumentPosition(field) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    act(() =>
      el
        .querySelector<HTMLButtonElement>('[data-slot="question-card-toggle"]')!
        .click(),
    );
    expect(
      el.querySelectorAll('[data-slot="question-attachment"]'),
    ).toHaveLength(1);
    expect(
      el
        .querySelector('[data-slot="question-card"]')
        ?.getAttribute('data-collapsed'),
    ).toBe('true');
  });

  it('draws no page for a question written before attachments existed', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN]),
    });
    const el = render(
      <ThreadContextReaderContext.Provider value={reader}>
        <ApprovalCard
          toolName="AskUserQuestion"
          input={{ questions: QUESTIONS }}
          questions={QUESTIONS}
          verdict={null}
          onRespond={vi.fn()}
          runId="thread-1"
        />
      </ThreadContextReaderContext.Provider>,
    );
    await flush();

    expect(
      el.querySelectorAll('[data-slot="question-attachment"] button'),
    ).toHaveLength(0);
  });

  it('draws a compact card for each page a question row attached, in the order the question names them', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN, NOTES]),
    });
    const el = render(
      <ThreadContextReaderContext.Provider value={reader}>
        <ApprovalCard
          toolName="ask_user_question"
          input={{ questions: QUESTIONS }}
          questions={QUESTIONS}
          verdict={null}
          onRespond={vi.fn()}
          runId="thread-1"
          attached={{
            attachments: [
              {
                kind: 'artifact',
                artifactId: 'notes',
                title: 'Notes',
                version: 1,
              },
              {
                kind: 'artifact',
                artifactId: 'plan',
                title: 'Plan',
                version: 1,
              },
            ],
          }}
        />
      </ThreadContextReaderContext.Provider>,
    );
    await flush();

    const chips = [
      ...el.querySelectorAll<HTMLElement>(
        '[data-slot="question-attachment"] button',
      ),
    ];
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Notes, version 1',
      'Plan, version 1',
    ]);
    expect(el.querySelector('iframe')).toBeNull();
  });

  it('keeps the page cards of an answered question once it is folded', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN, NOTES]),
    });
    const el = render(
      <ThreadContextReaderContext.Provider value={reader}>
        <ApprovalCard
          toolName="ask_user_question"
          input={{ questions: QUESTIONS }}
          questions={QUESTIONS}
          verdict={true}
          answer="Redis"
          onRespond={vi.fn()}
          runId="thread-1"
          attached={{
            attachments: [
              {
                kind: 'artifact',
                artifactId: 'plan',
                title: 'Plan',
                version: 1,
              },
              {
                kind: 'artifact',
                artifactId: 'notes',
                title: 'Notes',
                version: 1,
              },
            ],
          }}
        />
      </ThreadContextReaderContext.Provider>,
    );
    await flush();

    expect(
      el
        .querySelector('[data-slot="question-card-toggle"]')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');
    const chips = [
      ...el.querySelectorAll<HTMLElement>(
        '[data-slot="question-attachment"] button',
      ),
    ];
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Plan, version 1',
      'Notes, version 1',
    ]);
  });
});

describe('ApprovalCard in the gallery layout', () => {
  const ONE_QUESTION = {
    questions: [
      {
        question: 'Which color should the header be?',
        header: 'Color',
        options: [{ label: 'Red' }, { label: 'Blue' }],
        multiSelect: false,
      },
    ],
  };

  it('draws the question actions in the footer bar, the refusal last and pushed to its far end, with no age of its own', () => {
    const el = render(
      <CardLayoutProvider value="gallery">
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(ONE_QUESTION)}
          verdict={null}
          onRespond={vi.fn()}
        />
      </CardLayoutProvider>,
    );
    const footer = el.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('gallery');
    const actions = [...footer.querySelectorAll('button')];
    expect(actions.map((b) => b.textContent)).toEqual([
      'Send answer',
      'Decline',
    ]);
    expect(actions[1]!.className).toContain('ml-auto');
    expect(footer.lastElementChild).toBe(actions[1]);
    expect(
      footer.querySelector('[data-slot="transcript-card-age"]'),
    ).toBeNull();
  });

  it('draws no fold control on an answered question, where the chat keeps one', () => {
    const el = render(
      <CardLayoutProvider value="gallery">
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(ONE_QUESTION)}
          verdict={true}
          answer="Red"
          onRespond={vi.fn()}
        />
      </CardLayoutProvider>,
    );
    expect(el.querySelector('[data-slot="question-card-toggle"]')).toBeNull();
  });

  it('keeps the chat look: a fold control, and the refusal pushed to the far end of the footer', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(ONE_QUESTION)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(
      el.querySelector('[data-slot="question-card-toggle"]'),
    ).not.toBeNull();
    const footer = el.querySelector<HTMLElement>(
      '[data-slot="transcript-card-footer"]',
    )!;
    expect(footer.dataset.layout).toBe('chat');
    expect(buttonNamed(el, 'Decline').className).toContain('ml-auto');
  });
});

describe('ApprovalCard docked above the composer', () => {
  const ONE_QUESTION = {
    questions: [
      {
        question: 'Which color should the header be?',
        header: 'Color',
        options: [{ label: 'Red' }, { label: 'Blue' }],
        multiSelect: false,
      },
    ],
  };
  const hintOf = (el: HTMLElement): HTMLElement =>
    [
      ...el.querySelectorAll<HTMLElement>(
        '[data-slot="transcript-card-footer"] span',
      ),
    ].find((span) => span.textContent === 'Pick an option or type an answer')!;

  it('keeps its footer one row, the hint giving way with an ellipsis and its full text in the tooltip', () => {
    const el = render(
      <CardLayoutProvider value="docked">
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(ONE_QUESTION)}
          verdict={null}
          onRespond={vi.fn()}
        />
      </CardLayoutProvider>,
    );
    const hint = hintOf(el);
    expect(hint.className).toContain('truncate');
    expect(hint.className).toContain('min-w-0');
    expect(hint.className).toContain('flex-1');
    expect(hint.title).toBe('Pick an option or type an answer');
  });

  it('lets the hint wrap in the chat, where the card has no height to keep', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(ONE_QUESTION)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const hint = hintOf(el);
    expect(hint.className).not.toContain('truncate');
    expect(hint.hasAttribute('title')).toBe(false);
  });
});

describe('ApprovalCard answer row and receipt', () => {
  const TWO_QUESTIONS = {
    questions: [
      {
        question: 'Which color should the header be?',
        header: 'Color',
        options: [{ label: 'Red' }, { label: 'Blue' }],
        multiSelect: false,
      },
      {
        question: 'Which font size?',
        header: 'Size',
        options: [{ label: 'Small' }, { label: 'Large' }],
        multiSelect: false,
      },
    ],
  };

  it('keeps Next question disabled until the tab on screen has an answer', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(TWO_QUESTIONS)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(buttonNamed(el, 'Next question').disabled).toBe(true);
    expect(el.textContent).toContain('Pick an option or type an answer');

    typeInto(answerFieldOf(el), 'something teal');

    expect(buttonNamed(el, 'Next question').disabled).toBe(false);
    expect(el.textContent).toContain('1 of 2 answered');
  });

  it('draws Show raw in the answer row beside Deny, not on a line of its own', () => {
    const el = render(
      <ApprovalCard
        toolName="mcp__linear__create_issue"
        input={{ team: 'Atlas', title: 'Retry worker mints a new key' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(buttonNamed(el, 'Show raw').parentElement).toBe(
      buttonNamed(el, 'Deny').parentElement,
    );
  });

  it('draws Deny in crimson text on the desk and as a toned button on a phone', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'pnpm db:migrate --env staging' }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const deny = buttonNamed(el, 'Deny').className;
    expect(deny).toContain('text-destructive');
    expect(deny).toContain('max-sm:bg-accent');
    expect(deny).toContain('max-sm:text-foreground');
  });

  it('names the verb and the file in the receipt of a denied edit', () => {
    const el = render(
      <ApprovalCard
        toolName="Edit"
        input={{
          file_path: 'src/auth/redirect.ts',
          old_string: 'return redirect(req.url);',
          new_string: 'return redirect(target);',
        }}
        verdict={false}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('You denied');
    expect(el.textContent).toContain('edit src/auth/redirect.ts');
  });
});

describe('ApprovalCard settles a proposed change to one line', () => {
  it('folds a settled save_project_instructions change to its summary; one press shows its diff and verdict', () => {
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{ diff: '@@ -1 +1 @@\n-a\n+b', new_string: 'b' }}
        verdict={true}
        answer="saved as revision 4"
        outcome="saved"
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).not.toContain('@@ -1 +1 @@');
    expect(el.querySelector('[data-slot="card-verdict"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('You approved');
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('saved as revision 4');
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).not.toContain('save_project_instructions');
    pressFold(el);
    expect(el.textContent).toContain('@@ -1 +1 @@');
    expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    pressFold(el);
    expect(el.textContent).not.toContain('@@ -1 +1 @@');
  });

  it('says a declined proposed change was declined, not denied', () => {
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{ diff: '@@ -1 +1 @@\n-a\n+b', new_string: 'b' }}
        verdict={false}
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).textContent).toContain('You declined');
    expect(verdictOf(el).textContent).not.toContain('You denied');
  });

  it('says Saved on an approved change whose verdict row carries no words of its own', () => {
    const el = render(
      <ApprovalCard
        toolName="save_project_instructions"
        input={{ diff: '@@ -1 +1 @@\n-a\n+b', new_string: 'b' }}
        verdict={true}
        outcome="saved"
        onRespond={vi.fn()}
      />,
    );
    openFold(el);
    expect(verdictOf(el).textContent).toContain('You approved');
    expect(verdictOf(el).textContent).toContain('Saved');
  });

  it('keeps a settled plain tool permission a closed receipt until it is pressed', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: 'ls' }}
        verdict={true}
        onRespond={vi.fn()}
      />,
    );
    expect(
      el
        .querySelector('[data-slot="receipt"] button')
        ?.getAttribute('aria-expanded'),
    ).toBe('false');
    expect(el.querySelector('[data-slot="card-verdict"]')).toBeNull();
    openReceipt(el);
    expect(verdictOf(el).dataset.outcome).toBe('yes');
  });
});

describe('ApprovalCard — a move of MCP servers', () => {
  const moveInput = {
    resource: 'mcp_server',
    action: 'import',
    name: 'linear',
    summary: 'Move MCP server linear into Geniro',
    primary: 'Move into Geniro',
    rows: [{ label: 'Server', value: 'linear' }],
    macOnly: true,
    option: {
      answer: 'copy-keys',
      label: 'Copy keys from the CLI config',
      detail: 'Its keys are copied into Geniro too.',
    },
  };

  beforeEach(() => {
    remote.phone = false;
  });

  const tickOf = (el: HTMLElement): HTMLButtonElement | null =>
    el.querySelector<HTMLButtonElement>('[role="checkbox"]');

  it('draws the copy-keys tick unticked', () => {
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(tickOf(el)?.textContent).toContain('Copy keys from the CLI config');
    expect(tickOf(el)?.getAttribute('aria-checked')).toBe('false');
  });

  it('draws the copy-keys tick as a 40px row on a phone', () => {
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const names = tickOf(el)!.className.split(/\s+/);
    expect(names).toContain('max-sm:min-h-touch');
    expect(names).not.toContain('max-sm:after:h-touch');
  });

  it('draws no tick on a move that offers no option', () => {
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={{ ...moveInput, option: undefined }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(tickOf(el)).toBeNull();
  });

  it('sends no answer with the primary press while the tick is off', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    click(buttonNamed(el, 'Move into Geniro'));
    expect(onRespond).toHaveBeenLastCalledWith(true);
  });

  it('sends the copy-keys answer with the primary press once the tick is on', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    click(tickOf(el)!);
    click(buttonNamed(el, 'Move into Geniro'));
    expect(onRespond).toHaveBeenLastCalledWith(true, 'copy-keys');
  });

  it('sends no answer with Decline, even with the tick on', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    click(tickOf(el)!);
    click(buttonNamed(el, 'Decline'));
    expect(onRespond).toHaveBeenLastCalledWith(false);
  });

  it('withholds the primary from a phone, which says the Mac presses it', () => {
    remote.phone = true;
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('Waits for the Mac');
    expect(buttonNamed(el, 'Move into Geniro')).toBeUndefined();
    expect(tickOf(el)?.disabled).toBe(true);
    expect(buttonNamed(el, 'Decline')).toBeDefined();
  });

  it('offers the primary on the Mac, with the tick enabled', () => {
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).not.toContain('Waits for the Mac');
    expect(buttonNamed(el, 'Move into Geniro')).toBeDefined();
    expect(tickOf(el)?.disabled).toBe(false);
  });

  it('draws no tick once the card is answered', () => {
    const el = render(
      <ApprovalCard
        toolName="move_mcp_servers"
        input={moveInput}
        verdict={true}
        onRespond={vi.fn()}
      />,
    );
    pressFold(el);
    expect(
      el.querySelector('[data-slot="resource-change-body"]'),
    ).not.toBeNull();
    expect(tickOf(el)).toBeNull();
  });
});

describe("ApprovalCard — Geniro's gateway options", () => {
  it('draws the two remembering options a Geniro server call offers as buttons', () => {
    const el = render(
      <ApprovalCard
        toolName="mcp__geniro_linear__create_issue"
        input={{ title: 'Fix the login' }}
        options={[
          {
            id: 'geniro:mcp-tool',
            label: 'Allow this tool in this chat',
            allow: true,
            scope: 'session',
          },
          {
            id: 'geniro:mcp-server',
            label: 'Allow linear in this chat',
            allow: true,
            scope: 'session',
          },
        ]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    const labels = [...el.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).toContain('Allow this tool in this chat');
    expect(labels).toContain('Allow linear in this chat');
  });

  it('lets the options wrap, stack on a phone and cut a long server name, so Deny stays on the card', () => {
    const el = render(
      <ApprovalCard
        toolName="mcp__geniro_a-very-long-registry-server-name__run"
        input={{}}
        options={[
          {
            id: 'geniro:mcp-server',
            label: 'Allow a-very-long-registry-server-name in this chat',
            allow: true,
            scope: 'session',
          },
        ]}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );

    const row = el.querySelector('[data-slot="verdict-options"]');
    expect(row?.className).toContain('flex-wrap');
    expect(row?.className).toContain('max-sm:flex-col');
    const option = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Allow a-very-long'),
    );
    expect(option?.className).toContain('max-w-full');
    expect(option?.querySelector('span')?.className).toContain('truncate');
  });
});
