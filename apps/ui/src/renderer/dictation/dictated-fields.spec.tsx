// @vitest-environment jsdom
import { act } from 'react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import {
  DEFAULT_SETTINGS,
  DEFAULT_VOICE_INPUT,
  type SpeechModelState,
  type VoiceInputSettings,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { runtime } from '../__tests__/remote-runtime';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { ApprovalCard } from '../chats/approval-card';
import { forgetQuestionDrafts } from '../chats/question-draft';
import { forgetQueuedEdits } from '../chats/queued-edits';
import { QueuedStrip } from '../chats/queued-strip';
import { ScheduleEditor } from '../scheduled/schedule-editor';
import { newDraft } from '../scheduled/schedule-model';
import { aTask } from '../tasks/__tests__/fixtures';
import { NewTaskDialog } from '../tasks/new-task-dialog';
import { TaskDetail } from '../tasks/task-detail';
import { descriptionDrafts } from '../tasks/use-description-editor';
import { DictationHost } from './dictation-host';
import type * as recorderModule from './recorder';
import { DICTATION_SAMPLE_RATE, type RecorderEvents } from './recorder';
import { readVoiceInput } from './voice-input';
import { dictation } from './window-dictation';

const fakes = vi.hoisted(() => ({
  events: null as RecorderEvents | null,
  transcribe: vi.fn(),
  hear: vi.fn(),
  seconds: 0,
}));

vi.mock('../remote/remote-session', async (importOriginal) =>
  (await import('../__tests__/remote-runtime')).remoteSessionAsRuntime(
    importOriginal,
  ),
);
vi.mock('./recorder', async (importOriginal) => {
  const actual = await importOriginal<typeof recorderModule>();
  return {
    ...actual,
    startRecorder: async (
      _microphoneId: string | null,
      events: RecorderEvents,
    ) => {
      fakes.events = events;
      const until = (): number => fakes.seconds * actual.DICTATION_SAMPLE_RATE;
      return {
        heardSince: (sample: number) => new Int16Array(until() - sample),
        finish: async () => new Int16Array(until()),
        discard: () => undefined,
      };
    },
  };
});
vi.mock('./transcribe', () => ({
  prepareSpeech: () => Promise.resolve(),
  transcribeRecording: fakes.transcribe,
  hearRecording: fakes.hear,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mount = mountIntoDocument();
/** What sends, saves or creates from the field under test. */
const saved = vi.fn<() => void>();
const noop = (): void => undefined;

const buttonNamed = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll('button')].find(
    (one) =>
      one.getAttribute('aria-label') === name ||
      one.textContent.trim() === name,
  );
const press = (name: string): void => act(() => buttonNamed(name)!.click());

interface DictatedField {
  element: React.JSX.Element;
  /** What the user presses before the field is there. */
  open?: () => void;
  selector: string;
  before: string;
  /** The button beside the field that waits for the words. */
  submit?: string;
}

const newTask = (
  <NewTaskDialog
    open
    onClose={saved}
    onCreate={saved}
    context={{
      project: {
        projectId: 'p1',
        target: null,
        folder: '/repo',
        createWorktree: true,
      },
      teams: [],
      cliDetections: null,
      agentsApi: null,
      capabilitiesApi: null,
    }}
  />
);
const schedule = (
  <ScheduleEditor
    title="New schedule"
    initial={{
      ...newDraft('p1', new Date('2026-01-01T08:00:00')),
      name: 'Nightly',
      prompt: 'Run the check',
    }}
    projects={[{ id: 'p1', name: 'Atlas' }]}
    teams={[]}
    agents={[]}
    cliDetections={null}
    settings={{ apis: null, recentConfigDirs: {}, configProfiles: [] }}
    onSave={async () => {
      saved();
    }}
    onClose={saved}
  />
);

const FIELDS: Record<string, DictatedField> = {
  'the answer to an agent’s question': {
    element: (
      <ApprovalCard
        toolName="AskUserQuestion"
        input={{}}
        questions={[
          {
            question: 'Which color?',
            header: 'Color',
            options: [{ label: 'Red' }, { label: 'Blue' }],
          },
        ]}
        runId="r1"
        requestId="q1"
        verdict={null}
        onRespond={saved}
      />
    ),
    selector: 'textarea',
    before: '',
    submit: 'Send answer',
  },
  'a queued message being edited': {
    element: (
      <QueuedStrip
        owner="r1"
        paused={false}
        turnInFlight
        messages={[{ id: 'm1', text: 'Then push', images: [] }]}
        steerUnavailableReason={null}
        onEdit={saved}
        onRemove={saved}
        onSteer={saved}
        onReorder={noop}
      />
    ),
    open: () => press('Edit queued message 1'),
    selector: 'textarea[aria-label="Edit queued message 1"]',
    before: 'Then push',
  },
  'a new card’s description': {
    element: newTask,
    selector: '#new-task-description',
    before: '',
    submit: 'Create task',
  },
  'a card’s description': {
    element: (
      <TaskDetail
        task={aTask({ title: 'Wire the board', description: 'Keep this' })}
        onClose={saved}
        onSave={saved}
        projectTaskKey={null}
      />
    ),
    open: () =>
      act(() =>
        document
          .querySelector<HTMLElement>('[data-slot="task-description"]')!
          .click(),
      ),
    selector: '#task-description',
    before: 'Keep this',
  },
  'the prompt of a schedule': {
    element: schedule,
    selector: '#schedule-prompt',
    before: 'Run the check',
    submit: 'Save',
  },
  'the same prompt in its own window': {
    element: schedule,
    open: () => press('Expand What to do'),
    selector: '[data-slot="md-editor"] textarea, .w-md-editor textarea',
    before: 'Run the check',
  },
};

const MICROPHONE = 'Dictate (⌘D)';
const SPOKEN = 'сделай commit';

const flush = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

const key = async (
  target: EventTarget,
  init: KeyboardEventInit,
  type = 'keydown',
): Promise<void> => {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }),
    );
  });
  await flush();
};
const ENTER = { key: 'Enter', code: 'Enter' };
const ESCAPE = { key: 'Escape', code: 'Escape' };

let clock = 0;
const field = ({ selector }: DictatedField): HTMLTextAreaElement => {
  const found = [...document.querySelectorAll<HTMLTextAreaElement>(selector)];
  return found.at(-1)!;
};

async function show(
  { element, open }: DictatedField,
  settings: Partial<VoiceInputSettings> = {},
): Promise<void> {
  window.geniro = createPreloadStub({
    getSettings: () =>
      Promise.resolve({
        ...DEFAULT_SETTINGS,
        voiceInput: { ...DEFAULT_VOICE_INPUT, mode: 'on', ...settings },
      }),
    getSpeechModelState: () =>
      Promise.resolve<SpeechModelState>({
        phase: 'ready',
        receivedBytes: 0,
        totalBytes: 1,
        reason: null,
        modelBytes: 1,
        leftoverBytes: 0,
        update: null,
      }),
  });
  await readVoiceInput();
  mount(
    <>
      <DictationHost onOpenVoiceSettings={noop} />
      {element}
    </>,
  );
  await flush();
  open?.();
  await flush();
}

/** ⌘D at the end of the field's text, and then {@link hearSpeech}. */
async function speakInto(dictated: DictatedField): Promise<void> {
  const { length } = dictated.before;
  field(dictated).focus();
  field(dictated).setSelectionRange(length, length);
  await key(field(dictated), { key: 'd', code: 'KeyD', metaKey: true });
  await key(field(dictated), { key: 'd', code: 'KeyD' }, 'keyup');
  await hearSpeech();
}

/** Two seconds of speech, and silence up to the tenth second. */
async function hearSpeech(): Promise<void> {
  const heard = async (seconds: number, answer: unknown): Promise<void> => {
    fakes.seconds = seconds;
    fakes.hear.mockResolvedValueOnce(answer);
    clock += 20_000;
    act(() => fakes.events!.onLevel(0.5, seconds));
    await flush();
  };
  const rate = DICTATION_SAMPLE_RATE;
  await heard(3, {
    settled: SPOKEN,
    tail: '',
    settledSamples: rate,
    spokenSamples: 2 * rate,
    missed: false,
  });
  await heard(10, {
    settled: '',
    tail: '',
    settledSamples: 0,
    spokenSamples: null,
    missed: false,
  });
}

const spokenAfter = (before: string): string =>
  before === '' ? SPOKEN : `${before} ${SPOKEN}`;

beforeEach(() => {
  stubResizeObserver();
  runtime.remote = false;
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.spyOn(Event.prototype, 'timeStamp', 'get').mockReturnValue(1);
  dictation.cancel();
  saved.mockReset();
  fakes.hear.mockReset();
  fakes.transcribe.mockReset();
  fakes.transcribe.mockResolvedValue({ text: '', missed: false });
  document.execCommand = vi.fn(() => false);
});

afterEach(() => {
  vi.restoreAllMocks();
  descriptionDrafts.clear();
  forgetQuestionDrafts('r1');
  forgetQueuedEdits('r1');
});

describe.each(Object.entries(FIELDS))('%s', (_name, dictated) => {
  it('takes the words ⌘D records; neither a pause nor Enter sends or saves them', async () => {
    await show(dictated, { sendAfterPause: true });
    expect(field(dictated).value).toBe(dictated.before);
    await speakInto(dictated);
    expect(dictation.state.get().active?.phase).toBe('recording');
    if (dictated.submit !== undefined) {
      expect(buttonNamed(dictated.submit)!.disabled).toBe(true);
    }

    await key(field(dictated), ENTER);
    expect(dictation.state.get().active).toBeNull();
    expect(field(dictated).value).toBe(spokenAfter(dictated.before));
    expect(saved).not.toHaveBeenCalled();
  });

  it('Escape takes back what was dictated and closes nothing', async () => {
    await show(dictated);
    await speakInto(dictated);
    expect(field(dictated).value).toBe(spokenAfter(dictated.before));
    await key(field(dictated), ESCAPE);
    expect(dictation.state.get().active).toBeNull();
    expect(field(dictated).value).toBe(dictated.before);
    expect(saved).not.toHaveBeenCalled();
  });

  it('has a microphone on the Mac', async () => {
    await show(dictated);
    expect(buttonNamed(MICROPHONE)).toBeDefined();
  });

  it.each<[where: string, set: () => Partial<VoiceInputSettings>]>([
    [
      'on a paired phone',
      () => {
        runtime.remote = true;
        return {};
      },
    ],
    ['with voice input off', () => ({ mode: 'off' })],
  ])('is a plain field %s', async (_where, set) => {
    await show(dictated, set());
    expect(field(dictated).value).toBe(dictated.before);
    expect(buttonNamed(MICROPHONE)).toBeUndefined();
  });
});

it('Escape from another control of the dialog cancels the dictation and leaves the dialog open', async () => {
  const dictated = FIELDS['a new card’s description']!;
  await show(dictated);
  await speakInto(dictated);
  const title = document.querySelector<HTMLElement>('#new-task-title')!;
  title.focus();
  await key(title, ESCAPE);
  expect(dictation.state.get().active).toBeNull();
  expect(field(dictated).value).toBe('');
  expect(saved).not.toHaveBeenCalled();
});

describe('a queued message, which opens with its text selected', () => {
  const dictated = FIELDS['a queued message being edited']!;
  const speakOverSelection = async (): Promise<void> => {
    await key(field(dictated), { key: 'd', code: 'KeyD', metaKey: true });
    await key(field(dictated), { key: 'd', code: 'KeyD' }, 'keyup');
    await hearSpeech();
    await key(field(dictated), ENTER);
  };

  it('keeps its text: the words go after it', async () => {
    await show(dictated);
    expect(field(dictated).selectionEnd).toBe(dictated.before.length);
    await key(field(dictated), { key: 'Meta', code: 'MetaLeft' });
    await speakOverSelection();
    expect(field(dictated).value).toBe(spokenAfter(dictated.before));
  });

  it.each<[how: string, select: () => Promise<void>]>([
    [
      '⌘A',
      () => key(field(dictated), { key: 'a', code: 'KeyA', metaKey: true }),
    ],
    [
      'the mouse',
      async () => {
        act(() => {
          field(dictated).dispatchEvent(
            new MouseEvent('pointerdown', { bubbles: true, button: 0 }),
          );
        });
        await flush();
      },
    ],
  ])(
    'gives it up to the words once the user selected it with %s',
    async (_how, select) => {
      await show(dictated);
      await select();
      field(dictated).select();
      await speakOverSelection();
      expect(field(dictated).value).toBe(SPOKEN);
    },
  );
});

describe('an answer', () => {
  const dictated = FIELDS['the answer to an agent’s question']!;
  const boxOf = (slot: string): HTMLElement =>
    document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;

  it('keeps a recording that went under the text there to its end', async () => {
    let textWidth = 900;
    const controls = (): Element => boxOf('dictated-field').lastElementChild!;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(32);
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this === controls() && textWidth > 600 ? 32 : 0;
      },
    );
    const text = (): Element => boxOf('dictated-field').firstElementChild!;
    await show(dictated);
    await speakInto(dictated);
    textWidth = 500;
    await hearSpeech();
    expect(text().classList).toContain('basis-full');
    await key(field(dictated), ESCAPE);
    expect(text().classList).not.toContain('basis-full');
  });

  it('shows the whole recording above the card’s pinned buttons, wherever the caret stands', async () => {
    const rect = (top: number, height: number): DOMRect =>
      ({ top, height, bottom: top + height }) as DOMRect;
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
      function (this: Element) {
        return this.matches('[data-slot="pinned-request-cards"]') ? 200 : 0;
      },
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element): DOMRect {
        const scrolled = boxOf('pinned-request-cards').scrollTop;
        switch (this.getAttribute('data-slot')) {
          case 'pinned-request-cards':
            return rect(0, 200);
          case 'transcript-card-footer':
            return rect(160, 40);
          case 'dictated-field':
            return rect(90 - scrolled, 80);
          case 'textarea':
            return rect(90 - scrolled, 46);
          default:
            return rect(0, 0);
        }
      },
    );
    await show({
      ...dictated,
      element: <div data-slot="pinned-request-cards">{dictated.element}</div>,
    });
    await speakInto(dictated);

    expect(
      boxOf('dictated-field').getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(200 - 40);
  });
});

describe('a recording under a long text', () => {
  it.each([
    ['a card’s description', 'field-actions'],
    ['a new card’s description', 'dictated-field'],
  ])('is brought on screen as it starts, in %s', async (name, slot) => {
    const shown = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      if (this.querySelector('[data-slot="dictation-row"]') !== null) {
        shown(this.closest(`[data-slot="${slot}"]`) !== null);
      }
    };
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });
    await show(FIELDS[name]!);
    expect(shown).not.toHaveBeenCalled();
    await speakInto(FIELDS[name]!);
    expect(shown).toHaveBeenCalledWith(true);
  });
});

describe('the actions under a field', () => {
  it('keep their room while the recording stands over them, so the field does not move', async () => {
    const dictated = FIELDS['a queued message being edited']!;
    await show(dictated);
    const actions = (): Element =>
      document.querySelector('[data-slot="field-actions"]')!;
    const idle = actions().textContent;
    await speakInto(dictated);

    expect(
      actions().querySelector('[data-slot="dictation-row"]'),
    ).not.toBeNull();
    expect(actions().querySelector('.invisible')!.textContent).toBe(idle);
  });
});
