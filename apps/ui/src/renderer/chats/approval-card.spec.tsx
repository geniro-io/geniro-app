// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { confirmInDialog } from '../__tests__/confirm-in-dialog';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  answerButtonsOf,
  openFold,
  openReceipt,
  pressFold,
  settledLineOf,
  verdictOf,
} from '../__tests__/receipt';
import { CardLayoutProvider } from '../components/transcript-card';
import { FolderHostContext, folderHostOf } from '../folder-host';
import { ApprovalCard, pickedLabelsOf } from './approval-card';
import { ThreadContextReaderContext } from './thread-question-context';
import { ThreadUiMemoryContext } from './thread-ui-memory';
import { FileUploadContext } from './use-file-attach';

const remote = vi.hoisted(() => ({ phone: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isRemoteRuntime: () => remote.phone,
  isGuestDevice: () => remote.phone,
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

beforeEach(() => {
  window.geniro = createPreloadStub();
});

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

const toggleOf = (el: HTMLElement): HTMLButtonElement =>
  el.querySelector<HTMLButtonElement>('[data-slot="question-card-toggle"]')!;

const click = (node: HTMLElement): void => {
  act(() => {
    node.click();
  });
};

const scrollBoxOf = (preview: Element): HTMLElement =>
  preview.querySelector<HTMLElement>('.overflow-y-auto')!;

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
    const approve = buttons.find((b) => b.textContent === 'Allow')!;
    const deny = buttons.find((b) => b.textContent === 'Don’t allow')!;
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
      [...el.querySelectorAll('button')].find((b) => b.textContent === 'Allow'),
    ).toBeUndefined();
  });

  it('wraps the tool’s name and the title at any width, where one line would cut them', () => {
    const el = render(
      <ApprovalCard
        toolName="linear-create_issue: create_issue_with_a_long_name"
        input={null}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const header = el.querySelector('[data-slot="transcript-card-header"]')!;
    const title = header.querySelector('[data-slot="row-text"]')!;
    expect(title.classList).toContain('whitespace-normal');
    expect(title.parentElement!.classList).toContain('flex-wrap');
    expect(
      header.querySelector('[data-slot="tag"] > span')!.classList,
    ).toContain('whitespace-normal');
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
        (b) => b.textContent === 'Allow',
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
        (b) => b.textContent === 'Allow',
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

  it('stays answered while the row of an answer the daemon confirmed is late', async () => {
    vi.useFakeTimers();
    try {
      const onRespond = vi.fn(() => Promise.resolve());
      const el = render(
        <ApprovalCard
          toolName="Write"
          input={{ file_path: 'a.txt' }}
          verdict={null}
          onRespond={onRespond}
        />,
      );
      await act(async () => {
        [...el.querySelectorAll('button')]
          .find((b) => b.textContent === 'Allow')!
          .click();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      expect(el.textContent).toContain('Sending…');
      expect(
        [...el.querySelectorAll('button')].some(
          (b) => b.textContent === 'Allow',
        ),
      ).toBe(false);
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
    expect(
      el.querySelector<HTMLElement>(
        '[data-slot="edit-file"] [data-slot="path-text"]',
      )?.dataset.full,
    ).toBe('/proj/stamp.txt');
    expect(el.textContent).not.toContain('"old_string"');
  });

  it('opens who asked, the tool and the raw input behind Show details on a diff card', () => {
    const el = render(
      <ApprovalCard
        toolName="Edit"
        input={{
          file_path: 'src/a.ts',
          old_string: 'const a = 1;',
          new_string: 'const a = 2;',
        }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const details = (): Element | null =>
      el.querySelector('[data-slot="permission-details"]');
    expect(details()).toBeNull();

    click(buttonNamed(el, 'Show details'));
    expect(details()?.textContent).toContain('Asked by the agent · Edit');
    expect(el.textContent).toContain('"old_string": "const a = 1;"');
    expect(el.querySelector('[data-slot="diff"]')).toBeNull();

    click(buttonNamed(el, 'Hide details'));
    expect(details()).toBeNull();
    expect(el.querySelector('[data-slot="diff"]')).not.toBeNull();
  });

  it.each([
    { title: 'rows', input: { team: 'MARK' } },
    { title: 'raw', input: { team: { name: 'MARK' } } },
    { title: 'a command', input: { command: 'echo MARK' } },
  ])(
    'shows the arguments once with the details open: drawn as $title',
    ({ input }) => {
      const el = render(
        <ApprovalCard
          toolName="linear-create_issue: create_issue"
          input={input}
          verdict={null}
          onRespond={vi.fn()}
        />,
      );
      const shown = (): number => el.textContent.split('MARK').length - 1;
      expect(shown()).toBe(1);

      click(buttonNamed(el, 'Show details'));
      expect(shown()).toBe(1);
      expect(el.querySelector('pre')?.textContent).toBe(
        JSON.stringify(input, null, 2),
      );

      click(buttonNamed(el, 'Hide details'));
      expect(shown()).toBe(1);
    },
  );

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

  it('says why a call shows no arguments, and names the whole call behind Show details', () => {
    const el = render(
      <ApprovalCard
        toolName="linear-create_issue: create_issue"
        input={null}
        inputNote="Geniro could not read the arguments Cursor sent."
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.querySelector('[data-slot="input-note"]')?.textContent).toBe(
      'Geniro could not read the arguments Cursor sent.',
    );

    click(buttonNamed(el, 'Show details'));
    const details = el.querySelector('[data-slot="permission-details"]');
    expect(details?.textContent).toContain('linear-create_issue: create_issue');
    expect(details?.querySelector('pre')).toBeNull();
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
    expect(verdictOf(el).textContent).toContain('You didn’t allow');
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

  /** A free-text question that is NOT secret — the ordinary half of a mixed card. */
  const regionQuestion = {
    question: 'Which region should it deploy to?',
    header: null,
    multiSelect: false,
    options: [],
  };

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
      [...el.querySelectorAll('button')].find((b) => b.textContent === 'Skip'),
    ).toBeUndefined();
    expect(el.textContent).toContain('Sending…');
    expect(onRespond).toHaveBeenCalledTimes(1);
  });

  it('question card: Skip denies while the card is still pending', () => {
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
        .find((b) => b.textContent === 'Skip')!
        .click();
    });
    expect(onRespond).toHaveBeenLastCalledWith(false);
  });

  it('question card: Skip over a typed answer asks before dropping it', async () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(QUESTION_INPUT)}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    typeInto(answerFieldOf(el), 'keep the old redirect');
    const skip = (): HTMLButtonElement =>
      [...el.querySelectorAll('button')].find((b) => b.textContent === 'Skip')!;

    act(() => skip().click());
    expect(onRespond).not.toHaveBeenCalled();
    act(() => confirmInDialog('Cancel').click());
    expect(onRespond).not.toHaveBeenCalled();
    expect(answerFieldOf(el).value).toBe('keep the old redirect');

    act(() => skip().click());
    await act(async () => {
      confirmInDialog('Skip').click();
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
    expect(settled.textContent).toContain('You answered');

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

  it('question card: a SKIPPED card puts no words in the user’s mouth', () => {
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

    expect(verdictOf(el).textContent).toContain('You skipped');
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

    click(buttonNamed(el, 'Send answers'));
    expect(onRespond).toHaveBeenCalledWith(
      true,
      'Which color should the header be?: Red\nWhich font size?: Large',
    );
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
    expect(buttonNamed(el, 'Next')).toBeDefined();
    expect(buttonTexts(el)).not.toContain('Send answers');
    typeInto(answerFieldOf(el), 'Teal');
    click(tabsOf(el)[1]!);
    typeInto(answerFieldOf(el), 'It matches the logo');

    const submit = buttonNamed(el, 'Send answers');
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

    click(buttonNamed(el, 'Send answers'));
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
    click(buttonNamed(el, 'Send answers'));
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

    click(buttonNamed(el, 'Send answer'));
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

  it('an oversized or unfinished answer SAYS why sending is disabled', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(MULTI_QUESTION_INPUT)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(buttonNamed(el, 'Next').title).toBe(
      'Pick an option or type an answer',
    );
    click(buttonNamed(el, 'Blue'));
    expect(el.textContent).toContain('2 of 2');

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
    expect(buttonNamed(el, 'Send answers').hasAttribute('disabled')).toBe(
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
    expect(buttonNamed(el, 'Send answers').hasAttribute('disabled')).toBe(true);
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
    expect(buttonNamed(el, 'Send answers').hasAttribute('disabled')).toBe(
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
    click(buttonNamed(el, 'Send answers'));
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
});

describe('ApprovalCard — a screenshot pasted into the answer', () => {
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const PNG_BASE64 = Buffer.from(PNG_BYTES).toString('base64');

  const oneQuestion = {
    questions: [
      { question: 'Which of these looks right?', options: [{ label: 'A' }] },
    ],
  };

  function pasteUnread(el: HTMLElement): void {
    const event = new Event('paste', { bubbles: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [new File([PNG_BYTES], 'shot.png', { type: 'image/png' })],
      },
    });
    act(() => {
      answerFieldOf(el).dispatchEvent(event);
    });
  }

  it('waits for a picture still being read when an option is pressed, and sends it with the answer', async () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(oneQuestion)}
        verdict={null}
        onRespond={onRespond}
      />,
    );

    pasteUnread(el);
    act(() => buttonNamed(el, 'A').click());
    expect(onRespond).not.toHaveBeenCalled();
    expect(buttonNamed(el, 'Send answer').getAttribute('aria-busy')).toBe(
      'true',
    );

    await vi.waitFor(() => expect(onRespond).toHaveBeenCalledTimes(1));
    expect(onRespond).toHaveBeenCalledWith(
      true,
      'A\n(1 image attached — see the next message)',
      [{ mediaType: 'image/png', data: PNG_BASE64 }],
      undefined,
      'A\n(1 image attached)',
    );
  });

  it('sends no answer when the picture pasted into it could not be read, and says so', async () => {
    const read = vi
      .spyOn(FileReader.prototype, 'readAsDataURL')
      .mockImplementation(function (this: FileReader) {
        queueMicrotask(() => {
          this.onerror?.(
            new ProgressEvent('error') as ProgressEvent<FileReader>,
          );
        });
      });
    try {
      const onRespond = vi.fn();
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow(oneQuestion)}
          verdict={null}
          onRespond={onRespond}
        />,
      );

      pasteUnread(el);
      act(() => buttonNamed(el, 'A').click());

      await vi.waitFor(() =>
        expect(el.textContent).toContain('could not read the file'),
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(onRespond).not.toHaveBeenCalled();
      expect(buttonNamed(el, 'A').disabled).toBe(false);
    } finally {
      read.mockRestore();
    }
  });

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

  it.each(
    ['(1 image attached)', '(1 image attached — see the next message)'].flatMap(
      (quote) => [
        { quote, from: 'typed', typed: quote, press: 'Send answer' },
        { quote, from: 'typed and an option', typed: quote, press: 'A' },
        { quote, from: 'an option', typed: '', press: quote },
      ],
    ),
  )(
    'words the answer for one message with its picture too, leaving “$quote” from $from alone',
    async ({ quote, typed, press }) => {
      const onRespond = vi.fn();
      const el = render(
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({
            questions: [
              {
                question: 'Which looks right?',
                options: [{ label: 'A' }, { label: quote }],
              },
            ],
          })}
          verdict={null}
          onRespond={onRespond}
        />,
      );
      if (typed !== '') {
        typeInto(answerFieldOf(el), typed);
      }
      await pasteImage(el);

      click(buttonNamed(el, press));

      const words = press === 'A' ? `A, ${quote}` : quote;
      const [, answer, , , unsentAnswer] = onRespond.mock.calls[0]!;
      expect(answer).toBe(
        `${words}\n(1 image attached — see the next message)`,
      );
      expect(unsentAnswer).toBe(`${words}\n(1 image attached)`);
    },
  );

  it('reserves the image note out of the typing budget', async () => {
    // The note ("1 image attached — see the next message") is appended to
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
      '\n(1 image attached — see the next message)'.length,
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
    expect(buttonNamed(el, 'Next')).toBeDefined();
    expect(buttonTexts(el)).not.toContain('Send answers');

    await pasteImage(el);

    expect(buttonNamed(el, 'Next')).toBeDefined();
    expect(buttonTexts(el)).not.toContain('Send answers');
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
});

it('uploads a file pasted into the answer of a chat on a server, and the answer waits for it', async () => {
  const uploaded = Promise.withResolvers<string>();
  const onRespond = vi.fn();
  const el = render(
    <FolderHostContext.Provider value={folderHostOf({ id: 'dev' })}>
      <FileUploadContext.Provider value={() => uploaded.promise}>
        <ApprovalCard
          toolName="AskUserQuestion"
          {...cardRow({ questions: [{ question: 'Which log?' }] })}
          verdict={null}
          onRespond={onRespond}
        />
      </FileUploadContext.Provider>
    </FolderHostContext.Provider>,
  );
  typeInto(answerFieldOf(el), 'This one:');
  const event = new Event('paste', { bubbles: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { files: [new File(['x'], 'app.log', { type: 'text/plain' })] },
  });
  await act(async () => {
    answerFieldOf(el).dispatchEvent(event);
  });
  click(
    [...el.querySelectorAll('button')].find(
      (button) => button.textContent === 'Send answer',
    )!,
  );
  expect(onRespond).not.toHaveBeenCalled();

  await act(async () => uploaded.resolve('/data/chat-uploads/1/app.log'));

  expect(onRespond.mock.calls[0]?.[1]).toBe(
    'This one:\n/data/chat-uploads/1/app.log',
  );
});

it.each([
  { field: 'a masked', secret: true, uploads: 0 },
  { field: 'an ordinary', secret: false, uploads: 1 },
])(
  'uploads $uploads file(s) pasted into $field answer of a chat on a server',
  async ({ secret, uploads }) => {
    const upload = vi.fn(async () => '/data/chat-uploads/1/key.pem');
    const el = render(
      <FolderHostContext.Provider value={folderHostOf({ id: 'dev' })}>
        <FileUploadContext.Provider value={upload}>
          <ApprovalCard
            toolName="AskUserQuestion"
            {...cardRow({
              questions: [{ question: 'The key?', ...(secret && { secret }) }],
            })}
            verdict={null}
            onRespond={vi.fn()}
          />
        </FileUploadContext.Provider>
      </FolderHostContext.Provider>,
    );
    const field = el.querySelector<HTMLElement>(
      '[data-slot="answer-field"] :is(input, textarea)',
    )!;
    const event = new Event('paste', { bubbles: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { files: [new File(['x'], 'key.pem', { type: 'text/plain' })] },
    });

    await act(async () => {
      field.dispatchEvent(event);
    });

    expect(upload).toHaveBeenCalledTimes(uploads);
  },
);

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

    click(buttonNamed(el, 'Send answers'));

    const [, answer, , , unsentAnswer] = onRespond.mock.calls[0]!;
    const lines = String(answer).split('\n');
    expect(String(unsentAnswer).split('\n')).toEqual(
      lines.with(2, '(1 image attached)'),
    );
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
    expect(buttonNamed(el, 'Send answers').disabled).toBe(true);

    await pasteImage(el);

    expect(buttonNamed(el, 'Send answers').disabled).toBe(false);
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

  it('warns and gates Allow on a bidi override, and leaves the refusal free', () => {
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

    const approve = buttonNamed(el, 'Allow');
    const deny = buttonNamed(el, 'Don’t allow');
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
    expect(buttonNamed(el, 'Allow').disabled).toBe(true);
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
    expect(buttonNamed(el, 'Allow').disabled).toBe(false);
  });

  it('unlocks Allow once the acknowledgement switch is ticked', () => {
    const onRespond = vi.fn();
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `echo ${ZERO_WIDTH_SPACE}hidden` }}
        verdict={null}
        onRespond={onRespond}
      />,
    );
    expect(buttonNamed(el, 'Allow').disabled).toBe(true);

    const ack = el.querySelector<HTMLButtonElement>('[role="switch"]')!;
    click(ack);
    expect(buttonNamed(el, 'Allow').disabled).toBe(false);

    click(buttonNamed(el, 'Allow'));
    expect(onRespond).toHaveBeenLastCalledWith(true);
  });

  it('does not gate Allow on a mixedScript-only hit, and offers no acknowledgement control', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `p${CYRILLIC_A}ypal --version` }}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(el.textContent).toContain('U+0430');
    expect(buttonNamed(el, 'Allow').disabled).toBe(false);
    expect(el.querySelector('[role="switch"]')).toBeNull();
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
    expect(buttonNamed(el, 'Allow').disabled).toBe(true);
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
    expect(buttonNamed(el, 'Allow').disabled).toBe(false);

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
    expect(buttonNamed(el, 'Allow').disabled).toBe(true);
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
      expect(buttonNamed(el, 'Skip')).toBeDefined();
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
      expect(settledLineOf(el)).toBe('You answered · Blue');
      expect(
        el.querySelector('[data-slot="receipt-glyph"]')?.className,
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

  it('reads the picks of an answer that names its pictures in two notes', () => {
    expect(
      pickedLabelsOf(
        [asked('Q', ['Red', 'Blue'])],
        'Red, Blue\n(1 image attached — see the next message)\n(2 more images attached — see the next message)',
        0,
      ),
    ).toEqual(['Red', 'Blue']);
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

  it('draws each offered option between Allow and the refusal, and sends its id when pressed', () => {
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
        .filter((button) => button.textContent !== 'Show details')
        .map((button) => button.textContent),
    ).toEqual(['Allow', 'Allow in this chat', 'Don’t allow']);

    click(buttonNamed(el, 'Allow in this chat'));
    expect(onRespond).toHaveBeenLastCalledWith(
      true,
      undefined,
      undefined,
      'session',
    );
    // One-shot, like Approve: the card freezes until the verdict round-trips.
    expect(el.textContent).toContain('Sending…');
    expect(buttonNamed(el, 'Allow')).toBeUndefined();
  });

  it('keeps Allow a one-time answer that names no option', () => {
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
    click(buttonNamed(el, 'Allow'));
    expect(onRespond).toHaveBeenLastCalledWith(true);
  });

  it('answers no when Don’t allow or an option that refuses is pressed', () => {
    const refuse = {
      ...SESSION,
      id: 'reject-always',
      label: 'Always refuse',
      allow: false,
    };
    const press = (name: string): ReturnType<typeof vi.fn> => {
      const onRespond = vi.fn();
      const el = render(
        <ApprovalCard
          toolName="Bash"
          input={{ command: 'npm test' }}
          options={[refuse]}
          verdict={null}
          onRespond={onRespond}
        />,
      );
      click(buttonNamed(el, name));
      return onRespond;
    };
    expect(press('Don’t allow')).toHaveBeenLastCalledWith(false);
    expect(press('Always refuse')).toHaveBeenLastCalledWith(
      false,
      undefined,
      undefined,
      'reject-always',
    );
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
        .filter((button) => button.textContent !== 'Show details')
        .map((button) => button.textContent),
    ).toEqual(['Allow', 'Always allow', 'Don’t allow']);
  });

  it('gates an allowing option on the hazard tick exactly as Allow', () => {
    const el = render(
      <ApprovalCard
        toolName="Bash"
        input={{ command: `rm -rf ${String.fromCodePoint(0x202e)}tmp` }}
        options={[SESSION]}
        verdict={null}
        onRespond={() => {}}
      />,
    );
    expect(buttonNamed(el, 'Allow').disabled).toBe(true);
    expect(buttonNamed(el, 'Allow in this chat').disabled).toBe(true);
    expect(buttonNamed(el, 'Don’t allow').disabled).toBe(false);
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
    expect(buttonNamed(el, 'Allow in this chat')).toBeUndefined();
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

  it('holds its page in one block with the answer, and is a plain line without one or skipped', async () => {
    const reader = stubThreadContextReader(() => Promise.resolve([]), {
      artifacts: () => Promise.resolve([PLAN]),
    });
    const draw = async (
      pages: number,
      verdict = true,
    ): Promise<HTMLElement> => {
      const el = render(
        <ThreadContextReaderContext.Provider value={reader}>
          <ApprovalCard
            toolName="ask_user_question"
            input={{ questions: QUESTIONS }}
            questions={QUESTIONS}
            verdict={verdict}
            answer={verdict ? 'Yes' : null}
            onRespond={vi.fn()}
            runId="thread-1"
            attached={{
              attachments: [
                {
                  kind: 'artifact' as const,
                  artifactId: 'plan',
                  title: 'Plan',
                  version: 1,
                },
              ].slice(0, pages),
            }}
          />
        </ThreadContextReaderContext.Provider>,
      );
      await flush();
      return el.querySelector<HTMLElement>('[data-slot="question-card"]')!;
    };

    const withPage = await draw(1);
    expect(
      withPage.querySelectorAll('[data-slot="question-attachment"]'),
    ).toHaveLength(1);
    expect(withPage.className).not.toContain('bg-transparent');

    expect((await draw(0)).className).toContain('bg-transparent');

    const skipped = await draw(1, false);
    expect(skipped.className).toContain('bg-transparent');
    expect(
      skipped.querySelector('[data-slot="question-attachment"]'),
    ).toBeNull();
    pressFold(skipped);
    await flush();
    expect(
      skipped.querySelectorAll('[data-slot="question-attachment"]'),
    ).toHaveLength(1);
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

  it('keeps Next disabled until the tab on screen has an answer', () => {
    const el = render(
      <ApprovalCard
        toolName="AskUserQuestion"
        {...cardRow(TWO_QUESTIONS)}
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    expect(buttonNamed(el, 'Next').disabled).toBe(true);

    typeInto(answerFieldOf(el), 'something teal');

    expect(buttonNamed(el, 'Next').disabled).toBe(false);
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
    expect(settledLineOf(el)).toContain('You approved');
    expect(settledLineOf(el)).toContain('saved as revision 4');
    expect(settledLineOf(el)).not.toContain('save_project_instructions');
    pressFold(el);
    expect(el.textContent).toContain('@@ -1 +1 @@');
    expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    pressFold(el);
    expect(el.textContent).not.toContain('@@ -1 +1 @@');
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
});

describe("ApprovalCard — Geniro's gateway options", () => {
  it('lets the options wrap, stack on a phone and cut a long server name, so the refusal stays on the card', () => {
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
