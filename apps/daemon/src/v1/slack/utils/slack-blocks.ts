import type { CardQuestion } from '../../agents/adapters/adapter.types';
import type { PressAction, TriggerView } from '../../triggers/triggers.types';
import { clip, escapeSlack, withoutMentions } from './slack-text';

/** Slack's own limits for a block. */
const SECTION_MAX = 3000;
const LABEL_MAX = 75;
const BUTTONS_MAX = 25;
const OPTIONS_MAX = 100;
const BLOCKS_MAX = 50;
/** Slack allows 12,000 characters of Markdown in one message. */
const ANSWER_MAX = 11_500;
const REQUEST_MAX = 2900;
const PREVIEW_MAX = 150;
/** Together they stay within one section. */
const STEPS_MAX = 25;
const STEP_MAX = 110;

const ACTION = /^geniro:(allow|deny|run|skip|stop|send|pick)(?::(\d{1,3}))?$/;
const QUESTION_BLOCK = 'question:';
const SELECT = 'geniro:select';

export interface SlackMessage {
  /** What a notification shows. */
  text: string;
  blocks: object[];
}

export function slackMessage(view: TriggerView): SlackMessage {
  switch (view.kind) {
    case 'note':
      return message(view.text, [section(view.text)]);
    case 'answer': {
      const text = withoutMentions(view.text);
      return message(view.text, [{ type: 'markdown', text }]);
    }
    case 'permission':
      return message(`The agent asks to use ${view.toolName}`, [
        section(`The agent asks to use ${view.toolName}:`),
        {
          type: 'rich_text',
          elements: [
            {
              type: 'rich_text_preformatted',
              elements: [{ type: 'text', text: view.request }],
            },
          ],
        },
        actions([
          button('Allow', 'geniro:allow', view.cardId, 'primary'),
          button('Deny', 'geniro:deny', view.cardId, 'danger'),
        ]),
      ]);
    case 'stale':
      return message('A message waited more than ten minutes', [
        section(
          `This was not run in time: “${clip(view.text, 300)}”\nRun it now?`,
        ),
        actions([
          button('Run', 'geniro:run', view.cardId, 'primary'),
          button('Skip', 'geniro:skip', view.cardId),
        ]),
      ]);
    case 'question':
      return message(
        `The agent asks: ${view.questions[0]?.question ?? ''}`,
        questionBlocks(view.cardId, view.questions),
      );
    case 'stopped':
      return message(`Stopped. ${view.text}`, [
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `Stopped by <@${escapeSlack(view.by)}>. ${escapeSlack(view.text)}`,
          },
        },
      ]);
    case 'progress':
      return progressMessage(view);
  }
}

const STATE_WORDS = {
  working: 'Working…',
  waiting: 'Waiting for your answer',
} as const;

const STEP_SIGN = { open: '☐', current: '▸', done: '☑' } as const;

/** The agent's steps by their names alone, those that do not fit counted; the state and Stop only where Slack shows none of its own. */
function progressMessage({
  steps,
  state,
  stopId,
}: Extract<TriggerView, { kind: 'progress' }>): SlackMessage {
  const lines = steps.map(
    (step) =>
      `${STEP_SIGN[step.state]} ${clip(step.title.replace(/\s+/g, ' ').trim(), STEP_MAX)}`,
  );
  const shown = lines.slice(0, STEPS_MAX);
  const words = [
    ...(state === null ? [] : [STATE_WORDS[state]]),
    ...shown,
    ...(lines.length > shown.length
      ? [`… and ${lines.length - shown.length} more`]
      : []),
  ].join('\n');
  const done = steps.filter((step) => step.state === 'done').length;
  return message(
    steps.length === 0
      ? STATE_WORDS[state ?? 'working']
      : `${done} of ${steps.length} steps done`,
    [
      section(words),
      ...(stopId === null
        ? []
        : [actions([button('Stop', 'geniro:stop', stopId, 'danger')])]),
    ],
  );
}

/** Whether the view can be shown whole, and pressed where it asks; a request is never cut. */
export function fitsSlack(view: TriggerView): boolean {
  if (view.kind === 'permission') {
    return view.request.length <= REQUEST_MAX && view.toolName.length <= 200;
  }
  if (view.kind === 'answer') {
    return withoutMentions(view.text).length <= ANSWER_MAX;
  }
  if (view.kind !== 'question') {
    return true;
  }
  const most = asksOnce(view.questions) ? BUTTONS_MAX : OPTIONS_MAX;
  return (
    view.questions.length < BLOCKS_MAX &&
    view.questions.every(
      (question) =>
        question.options.length <= most &&
        questionText(question).length <= SECTION_MAX,
    )
  );
}

/** What a press on one of the buttons above says; null for anything else, a choice not sent yet included. */
export function pressOf(
  actionId: string,
  values: Record<string, Record<string, unknown>>,
): PressAction | null {
  const [, kind, option] = ACTION.exec(actionId) ?? [];
  switch (kind) {
    case 'allow':
    case 'deny':
    case 'run':
    case 'skip':
    case 'stop':
      return { kind };
    case 'pick':
      return { kind: 'answer', picks: [[Number(option)]] };
    case 'send':
      return { kind: 'answer', picks: picksOf(values) };
    default:
      return null;
  }
}

function questionBlocks(
  cardId: string,
  questions: readonly CardQuestion[],
): object[] {
  if (!asksOnce(questions)) {
    return [
      ...questions.map((question, index) => ({
        ...section(questionText(question)),
        block_id: `${QUESTION_BLOCK}${index}`,
        accessory: {
          type: question.multiSelect ? 'multi_static_select' : 'static_select',
          action_id: SELECT,
          placeholder: plain('Choose'),
          options: question.options.map(({ label }, value) => ({
            text: plain(clip(label, LABEL_MAX)),
            value: String(value),
          })),
        },
      })),
      actions([button('Send answers', 'geniro:send', cardId, 'primary')]),
    ];
  }
  const [question] = questions;
  return [
    section(questionText(question!)),
    ...(question!.options.length === 0
      ? []
      : [
          actions(
            question!.options.map(({ label }, index) =>
              button(label, `geniro:pick:${index}`, cardId),
            ),
          ),
        ]),
    {
      type: 'context',
      elements: [
        plain(
          `${question!.options.length === 0 ? 'Answer' : 'Or answer'} in this thread in your own words.`,
        ),
      ],
    },
  ];
}

/** One question with one answer: its options are buttons, and a press is the answer. */
function asksOnce(questions: readonly CardQuestion[]): boolean {
  return (
    questions.length === 1 &&
    (!questions[0]!.multiSelect || questions[0]!.options.length === 0)
  );
}

function questionText({ question, options }: CardQuestion): string {
  const told = options.some(
    ({ label, description }) =>
      description !== null || label.length > LABEL_MAX,
  );
  return told
    ? `${question}\n\n${options.map(({ label, description }) => `• ${label}${description === null ? '' : ` — ${description}`}`).join('\n')}`
    : question;
}

function picksOf(values: Record<string, Record<string, unknown>>): number[][] {
  const picks: number[][] = [];
  for (const [block, state] of Object.entries(values)) {
    if (!block.startsWith(QUESTION_BLOCK)) {
      continue;
    }
    const chosen = state[SELECT] as
      | {
          selected_option?: { value?: unknown } | null;
          selected_options?: { value?: unknown }[];
        }
      | undefined;
    picks[Number(block.slice(QUESTION_BLOCK.length))] = [
      ...(chosen?.selected_options ?? []),
      ...(chosen?.selected_option ? [chosen.selected_option] : []),
    ].map(({ value }) => Number(value));
  }
  return Array.from(picks, (pick) => pick ?? []);
}

function message(text: string, blocks: object[]): SlackMessage {
  return { text: escapeSlack(clip(text, PREVIEW_MAX)), blocks };
}

function plain(text: string): object {
  return { type: 'plain_text', text, emoji: false };
}

function section(text: string): object {
  return { type: 'section', text: plain(clip(text, SECTION_MAX)) };
}

function actions(elements: object[]): object {
  return { type: 'actions', elements };
}

function button(
  label: string,
  actionId: string,
  value: string,
  style?: 'primary' | 'danger',
): object {
  return {
    type: 'button',
    text: plain(clip(label, LABEL_MAX)),
    action_id: actionId,
    value,
    ...(style === undefined ? {} : { style }),
  };
}
