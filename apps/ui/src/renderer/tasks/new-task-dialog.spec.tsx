// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { press, settingRow, valueRow } from '../__tests__/model-chip';
import type * as remoteRemoteSessionModule from '../remote/remote-session';
import {
  type NewTaskAttachments,
  NewTaskDialog,
  type NewTaskInput,
} from './new-task-dialog';
import type { TaskFieldsContext } from './task-fields';

// jsdom has no preload bridge, so the runtime check reads every spec as a
// PHONE — whose Attach button uploads bytes rather than opening the Mac's
// picker. These specs are about the desktop's path-based flow, except the one
// that switches this to a phone on purpose.
const runtime = vi.hoisted(() => ({ remote: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteRemoteSessionModule>()),
  isRemoteRuntime: () => runtime.remote,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
  runtime.remote = false;
});

/** A board pointed at claude, in a folder, with nothing else pinned. */
const context = (over: Partial<TaskFieldsContext> = {}): TaskFieldsContext => ({
  project: {
    target: 'claude',
    runConfig: {
      model: null,
      effort: null,
      modelParameters: {},
      approval: null,
    },
    folder: '/repo',
  },
  teams: [],
  cliDetections: null,
  agentsApi: null,
  capabilitiesApi: null,
  ...over,
});

type CreateHandler = (
  input: NewTaskInput,
  attachments: NewTaskAttachments,
) => void;

function open(over: Partial<React.ComponentProps<typeof NewTaskDialog>> = {}): {
  onCreate: ReturnType<typeof vi.fn<CreateHandler>>;
} {
  const onCreate = vi.fn<CreateHandler>();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(
      <NewTaskDialog
        open
        onClose={vi.fn()}
        onCreate={onCreate}
        context={context()}
        {...over}
      />,
    );
  });
  return { onCreate };
}

const typeTitle = (text: string): void => {
  const title = document.body.querySelector(
    '#new-task-title',
  ) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  act(() => {
    setter?.call(title, text);
    title.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

/** One property row, found the way a reader finds it: by the name beside it. */
const row = (name: string): HTMLElement => {
  const label = [
    ...document.body.querySelectorAll('[data-slot="new-task"] span'),
  ].find((node) => node.textContent === name);
  return label?.parentElement as HTMLElement;
};

/** Opens a chip's own panel: the chip is the trigger, found by its name. */
const openChip = (name: string): void => {
  const chip = document.body.querySelector(
    `[aria-label="${name}"]`,
  ) as HTMLButtonElement;
  act(() => {
    chip.click();
  });
};

const submit = (): void => {
  const button = [...document.body.querySelectorAll('button')].find(
    (node) => node.textContent === 'Add task',
  ) as HTMLButtonElement;
  act(() => {
    button.click();
  });
};

describe('the properties a draft carries', () => {
  it('draws the card’s properties as one row of chips', () => {
    // The report in one assertion: the dialog was a title, a description and a
    // folder path, so a card could not be given a status, a priority, a due
    // date, labels or an agent until it existed. Named rows, because the names
    // ARE the form — `PropertyRow` renders each one beside its control.
    open();

    const chips = document.body.querySelector(
      '[data-slot="task-property-chips"]',
    ) as HTMLElement;
    expect(
      [...chips.querySelectorAll('[aria-label]')].map((node) =>
        node.getAttribute('aria-label'),
      ),
    ).toEqual(['Status', 'Priority', 'Due', 'Labels', 'Attach']);
    expect(
      document.body.querySelector('button[aria-label="Runs as"]'),
    ).not.toBeNull();
  });

  it('puts the description after the properties and the run configuration', () => {
    open();

    const chips = document.body.querySelector(
      '[data-slot="task-property-chips"]',
    )!;
    const runsAs = document.body.querySelector('button[aria-label="Runs as"]')!;
    const description = document.body.querySelector('#new-task-description')!;
    expect(
      chips.compareDocumentPosition(description) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      runsAs.compareDocumentPosition(description) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('offers the projects a card can land in, first in the row, where the board shows several', () => {
    const onChange = vi.fn();
    open({
      projectName: 'Atlas',
      projectChoice: {
        projects: [
          { id: 'p1', name: 'Atlas' },
          { id: 'p2', name: 'Borealis' },
        ],
        projectId: 'p1',
        onChange,
      },
    });

    const chips = document.body.querySelector(
      '[data-slot="task-property-chips"]',
    ) as HTMLElement;
    const project = chips.querySelector(
      '[data-menu-trigger][aria-label="Project"]',
    ) as HTMLButtonElement;
    expect(chips.querySelector('[data-menu-trigger]')).toBe(project);
    expect(project.textContent).toContain('Atlas');

    act(() => {
      project.click();
    });
    const borealis = [
      ...document.body.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((node) => node.textContent?.includes('Borealis'));
    act(() => {
      borealis?.click();
    });
    expect(onChange).toHaveBeenCalledWith('p2');
  });

  it('drops a profile picked under one project when the card moves to another', async () => {
    const capabilitiesApi = {
      getCapabilities: vi.fn(async () => ({
        configDirs: [{ agent: 'claude', unavailableReason: null }],
        interactiveTerminals: [],
        approvals: [],
        followUps: [],
      })),
    } as unknown as TaskFieldsContext['capabilitiesApi'];
    const onCreate = vi.fn<CreateHandler>();
    const draw = (projectId: string): void => {
      act(() => {
        root!.render(
          <NewTaskDialog
            open
            onClose={vi.fn()}
            onCreate={onCreate}
            context={context({
              capabilitiesApi,
              configProfiles: [
                {
                  id: 'p1',
                  name: 'Claude work',
                  dir: '/profiles/claude-work',
                  color: 'blue',
                  agent: 'claude',
                },
              ],
            })}
            projectName={projectId === 'a' ? 'Atlas' : 'Borealis'}
            projectChoice={{
              projects: [
                { id: 'a', name: 'Atlas' },
                { id: 'b', name: 'Borealis' },
              ],
              projectId,
              onChange: draw,
            }}
          />,
        );
      });
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    draw('a');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    openChip('Runs as');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    openChip('Model and its settings');
    press(settingRow('Profile'));
    press(valueRow('Claude work'));
    act(() => {
      (
        document.body.querySelector(
          '[data-menu-trigger][aria-label="Project"]',
        ) as HTMLButtonElement
      ).click();
    });
    act(() => {
      [...document.body.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((option) => option.textContent?.includes('Borealis'))
        ?.click();
    });

    typeTitle('Lands in Borealis');
    submit();

    const sent = onCreate.mock.calls[0]?.[0] as NewTaskInput;
    expect(sent.title).toBe('Lands in Borealis');
    expect(sent.configDir).toBeUndefined();
  });

  it('names the project once: in the chip where it can be picked, else in the footer', () => {
    open({
      projectName: 'Atlas',
      projectChoice: {
        projects: [{ id: 'p1', name: 'Atlas' }],
        projectId: 'p1',
        onChange: vi.fn(),
      },
    });
    expect(
      document.body.querySelector('[data-slot="new-task-project"]'),
    ).toBeNull();

    act(() => root?.unmount());
    container?.remove();
    open({ projectName: 'Atlas' });
    expect(
      document.body.querySelector('[data-slot="new-task-project"]')
        ?.textContent,
    ).toBe('Atlas');
  });

  it('offers no project chip on one project’s board', () => {
    open({ projectName: 'Atlas' });

    expect(document.body.querySelector('[aria-label="Project"]')).toBeNull();
  });

  it('starts in the column whose + was pressed', () => {
    open({ status: 'in_review' });

    const trigger = document.body.querySelector(
      '[data-menu-trigger][aria-label="Status"]',
    ) as HTMLButtonElement;
    expect(trigger.textContent).toContain('In review');
  });

  it('shows the project’s agent, and sends none of its own', () => {
    // A draft that names nothing inherits, exactly as a saved card does — so
    // the row states the project's answer, and create is sent no `agentKind`,
    // which is what makes the project the default. The group's own hint says
    // "from the project", so the row carries no tag of its own.
    const { onCreate } = open();

    // The ROW, not the page: the composer's own chips say more elsewhere.
    openChip('Runs as');
    expect(row('Agent').textContent).toContain('claude');
    expect(row('Agent').textContent).not.toContain('project');

    typeTitle('Inherits everything');
    submit();

    const sent = onCreate.mock.calls[0]?.[0] as NewTaskInput;
    expect('agentKind' in sent).toBe(false);
    expect('teamSlug' in sent).toBe(false);
    expect('folder' in sent).toBe(false);
  });

  it('offers the user’s named profiles and sends the one picked', async () => {
    const capabilitiesApi = {
      getCapabilities: vi.fn(async () => ({
        configDirs: [{ agent: 'claude', unavailableReason: null }],
        interactiveTerminals: [],
        approvals: [],
        followUps: [],
      })),
    } as unknown as TaskFieldsContext['capabilitiesApi'];
    const { onCreate } = open({
      context: context({
        capabilitiesApi,
        configProfiles: [
          {
            id: 'p1',
            name: 'Claude work',
            dir: '/profiles/claude-work',
            color: 'blue',
            agent: 'claude',
          },
        ],
      }),
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    openChip('Runs as');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    openChip('Model and its settings');
    press(settingRow('Profile'));
    press(valueRow('Claude work'));

    typeTitle('Runs as the work profile');
    submit();

    const sent = onCreate.mock.calls[0]?.[0] as NewTaskInput;
    expect(sent.configDir).toBe('/profiles/claude-work');
  });

  it('refuses to create a card with no title', () => {
    open();

    const button = [...document.body.querySelectorAll('button')].find(
      (node) => node.textContent === 'Add task',
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('forgets an abandoned draft on the next open', () => {
    // Visibility-toggled rather than remounted, so Escape and a backdrop click
    // leave the draft standing unless opening clears it.
    open();
    typeTitle('Half a thought');

    act(() => {
      root!.render(
        <NewTaskDialog
          open={false}
          onClose={vi.fn()}
          onCreate={vi.fn()}
          context={context()}
        />,
      );
    });
    act(() => {
      root!.render(
        <NewTaskDialog
          open
          onClose={vi.fn()}
          onCreate={vi.fn()}
          context={context()}
        />,
      );
    });

    expect(
      (document.body.querySelector('#new-task-title') as HTMLInputElement)
        .value,
    ).toBe('');
  });

  it('keeps the draft when Escape closes the expanded description editor', () => {
    // The ⤢ editor is a dialog opened OVER this one. One Escape closing both
    // would throw the whole draft away on backing out of the big editor.
    const onClose = vi.fn();
    open({ onClose });
    typeTitle('Half a thought');

    const expand = document.body.querySelector(
      'button[aria-label="Expand Description"]',
    ) as HTMLButtonElement;
    act(() => {
      expand.click();
    });
    const dialogs = (): number =>
      document.body.querySelectorAll('[role="dialog"]').length;
    expect(dialogs()).toBe(2);

    act(() => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(dialogs()).toBe(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(
      (document.body.querySelector('#new-task-title') as HTMLInputElement)
        .value,
    ).toBe('Half a thought');
  });

  it('abandons a label on Escape without closing the dialog', () => {
    const onClose = vi.fn();
    open({ onClose });
    typeTitle('Half a thought');

    openChip('Labels');
    const addLabel = [...document.body.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === 'Label',
    ) as HTMLButtonElement;
    act(() => {
      addLabel.click();
    });
    const field = document.body.querySelector(
      'input[aria-label="New label"]',
    ) as HTMLInputElement;
    act(() => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    expect(onClose).not.toHaveBeenCalled();
    expect(
      document.body.querySelector('input[aria-label="New label"]'),
    ).toBeNull();
  });
});

/**
 * What a draft can hold that the create route cannot take.
 *
 * REPORTED as "i cant add images to task when i just create task - only when
 * edit". Both a picture and a file are bound to a card by its id, so the
 * dialog stages them and hands them over beside the card's fields.
 */
describe('what a draft stages for the card it becomes', () => {
  const description = (): HTMLTextAreaElement =>
    document.body.querySelector('#new-task-description') as HTMLTextAreaElement;

  /** Write the field the way typing does — the controlled value reads `input`. */
  const setDescription = (text: string): void => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )?.set;
    act(() => {
      setter?.call(description(), text);
      description().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  /**
   * jsdom has no `execCommand`; this one does what the browser's does here —
   * writes the text into the focused field and fires `input`.
   */
  const installInsertText = (): void => {
    document.execCommand = (_command: string, _ui: boolean, text: string) => {
      const field = document.activeElement as HTMLTextAreaElement;
      setDescription(field.value + text);
      return true;
    };
  };

  const pasteScreenshot = (): void => {
    const shot = new File([new Uint8Array([1, 2, 3])], 'shot.png', {
      type: 'image/png',
    });
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { files: [shot], types: ['Files'] },
    });
    description().focus();
    act(() => {
      description().dispatchEvent(event);
    });
  };

  it('stages a pasted screenshot where it was pasted, and hands it over with the card', () => {
    installInsertText();
    const { onCreate } = open();

    pasteScreenshot();

    // The reference is in the text at once, and the dialog says what it is.
    expect(description().value).toBe('![shot.png](staged-image:1)');
    expect(
      document.body.querySelector('[data-slot="new-task-staged"]')?.textContent,
    ).toContain('1 picture is attached when the task is created');

    typeTitle('With a screenshot');
    submit();

    const [input, staged] = onCreate.mock.calls[0]!;
    expect(input.description).toBe('![shot.png](staged-image:1)');
    expect(staged.images.map((image) => image.ref)).toEqual(['staged-image:1']);
  });

  it('drops a picture whose reference was deleted before Add', () => {
    // Deleting the reference is how a user takes a pasted picture back out,
    // and a picture nobody asked for must not be written to disk.
    installInsertText();
    const { onCreate } = open();

    pasteScreenshot();
    setDescription('Changed my mind');
    expect(
      document.body.querySelector('[data-slot="new-task-staged"]'),
    ).toBeNull();

    typeTitle('No screenshot after all');
    submit();

    expect(onCreate.mock.calls[0]![1].images).toEqual([]);
  });

  it('stages picked files on the panel’s own Files row', async () => {
    window.geniro = createPreloadStub({
      pickTaskFiles: vi.fn(async () => ['/docs/spec.pdf']),
    });
    const { onCreate } = open();

    openChip('Attach');
    const attach = [
      ...document.body.querySelectorAll(
        '[data-slot="task-attachments"] button',
      ),
    ].find((node) => node.textContent === 'Attach') as HTMLButtonElement;
    await act(async () => {
      attach.click();
    });

    expect(
      document.body.querySelector('[data-slot="task-attachment"]')?.textContent,
    ).toContain('spec.pdf');

    typeTitle('With a file');
    submit();

    expect(onCreate.mock.calls[0]![1]).toEqual({
      images: [],
      files: ['/docs/spec.pdf'],
      uploads: [],
    });
  });

  it('does not carry a phone upload staged for one task over to the next', () => {
    // The dialog is hidden rather than unmounted between tasks, so whatever
    // the reset on open misses rides along with the NEXT card — here a file a
    // phone picked for the first one, uploaded a second time onto another.
    runtime.remote = true;
    const onCreate = vi.fn<CreateHandler>();
    const render = (isOpen: boolean): void => {
      act(() => {
        root!.render(
          <NewTaskDialog
            open={isOpen}
            onClose={vi.fn()}
            onCreate={onCreate}
            context={context()}
          />,
        );
      });
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    render(true);

    openChip('Attach');
    const upload = document.body.querySelector(
      '[data-slot="task-attachments-upload"]',
    ) as HTMLInputElement;
    const picked = new File(['x'], 'phone.png', { type: 'image/png' });
    Object.defineProperty(upload, 'files', {
      value: [picked],
      configurable: true,
    });
    act(() => {
      upload.dispatchEvent(new Event('change', { bubbles: true }));
    });
    typeTitle('First');
    submit();
    expect(onCreate.mock.calls[0]![1].uploads).toEqual([picked]);

    render(false);
    render(true);
    openChip('Attach');
    expect(
      document.body.querySelector('[data-slot="task-attachments-list"]'),
    ).toBeNull();
    typeTitle('Second');
    submit();

    expect(onCreate.mock.calls[1]![1].uploads).toEqual([]);
  });
});
