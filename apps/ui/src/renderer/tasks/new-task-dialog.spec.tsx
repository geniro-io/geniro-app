// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import { withVocabulary } from '../__tests__/agent-vocabulary-api';
import { press, settingRow, valueRow } from '../__tests__/model-chip';
import { mountRoots } from '../__tests__/mount-into-document';
import { dayCell } from '../__tests__/picker-dom';
import type * as remoteRemoteSessionModule from '../remote/remote-session';
import {
  type NewTaskAttachments,
  NewTaskDialog,
  type NewTaskInput,
  useProjectGoneUnderDialog,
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

beforeEach(() => {
  window.geniro = createPreloadStub();
});

afterEach(() => {
  runtime.remote = false;
});

const openRoot = mountRoots();

/** A board whose project names nobody, in a folder, with nothing else pinned. */
const context = (over: Partial<TaskFieldsContext> = {}): TaskFieldsContext => ({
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
  ...over,
});

type CreateHandler = (
  input: NewTaskInput,
  attachments: NewTaskAttachments,
  plan: boolean,
) => void;

function open(over: Partial<React.ComponentProps<typeof NewTaskDialog>> = {}): {
  onCreate: ReturnType<typeof vi.fn<CreateHandler>>;
} {
  const onCreate = vi.fn<CreateHandler>();
  ({ root } = openRoot());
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

/** Points the open card at claude, which is what brings the model chip in. */
const pickClaude = (): void => {
  openAgentChip();
  act(() => {
    [
      ...document.body.querySelectorAll<HTMLElement>(
        '[data-slot="composer-panel-row"]',
      ),
    ]
      .find((row) => row.textContent?.trim() === 'claude')!
      .click();
  });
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

const openAgentChip = (): void => {
  const chip = document.body.querySelector(
    '[aria-label^="Agent: "]',
  ) as HTMLButtonElement;
  act(() => {
    chip.click();
  });
};

const openFromAdd = (name: string): void => {
  openChip('Add');
  act(() => {
    [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((node) => node.textContent?.startsWith(name))!
      .click();
  });
};

const submit = (): void => {
  const button = [...document.body.querySelectorAll('button')].find(
    (node) => node.textContent === 'Create task',
  ) as HTMLButtonElement;
  act(() => {
    button.click();
  });
};

describe('a project deleted while the dialog is open', () => {
  const ATLAS = { id: 'p1', name: 'Atlas' };
  const BOREALIS = { id: 'p2', name: 'Borealis' };

  function watch(): {
    show: (
      open: boolean,
      current: typeof ATLAS | null,
      projects: readonly (typeof ATLAS)[],
    ) => void;
    read: () => string | null;
    settle: () => void;
  } {
    const { root: probe } = openRoot();
    let held: ReturnType<typeof useProjectGoneUnderDialog>;
    function Probe(props: {
      open: boolean;
      current: typeof ATLAS | null;
      projects: readonly (typeof ATLAS)[];
    }): null {
      held = useProjectGoneUnderDialog(
        props.open,
        props.current,
        props.projects,
      );
      return null;
    }
    return {
      show: (open, current, projects) => {
        act(() => {
          probe.render(
            <Probe open={open} current={current} projects={projects} />,
          );
        });
      },
      read: () => held.gone,
      settle: () => {
        act(() => held.settle());
      },
    };
  }

  it('names the project that went, never one the user switched away from', () => {
    const probe = watch();
    probe.show(true, ATLAS, [ATLAS, BOREALIS]);
    probe.show(true, BOREALIS, [ATLAS, BOREALIS]);
    expect(probe.read()).toBeNull();

    probe.show(true, ATLAS, [ATLAS]);

    expect(probe.read()).toBe('Borealis');
  });

  it('stays until a project is picked, and forgets it once the dialog closes', () => {
    const probe = watch();
    probe.show(true, BOREALIS, [ATLAS, BOREALIS]);
    probe.show(true, ATLAS, [ATLAS]);
    probe.settle();
    expect(probe.read()).toBeNull();
    probe.show(false, ATLAS, [ATLAS]);
    probe.show(true, BOREALIS, [ATLAS, BOREALIS]);
    probe.show(true, ATLAS, [ATLAS]);
    probe.show(false, ATLAS, [ATLAS]);
    probe.show(true, ATLAS, [ATLAS]);

    expect(probe.read()).toBeNull();
  });
});

describe('the properties a draft carries', () => {
  it('creates the card in the project the user picks, where the board shows several', () => {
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

    const project = document.body.querySelector(
      '[data-menu-trigger][aria-label="Project"]',
    ) as HTMLButtonElement;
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
    ({ root } = openRoot());
    draw('a');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    pickClaude();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    openChip('Model and its settings');
    press(settingRow('Account'));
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

  it('drops a team of one project when the card moves to another', () => {
    const teams = [{ slug: 'atlas-crew', name: 'Atlas crew', projectId: 'a' }];
    const onCreate = vi.fn<CreateHandler>();
    const draw = (projectId: string): void => {
      act(() => {
        root!.render(
          <NewTaskDialog
            open
            onClose={vi.fn()}
            onCreate={onCreate}
            context={context({
              teams,
              project: {
                projectId,
                target: null,
                folder: '/repo',
                createWorktree: true,
              },
            })}
          />,
        );
      });
    };
    ({ root } = openRoot());
    draw('a');
    openAgentChip();
    act(() => {
      [
        ...document.body.querySelectorAll<HTMLElement>(
          '[data-slot="composer-panel-row"]',
        ),
      ]
        .find((row) => row.textContent?.includes('Atlas crew'))!
        .click();
    });

    draw('b');
    typeTitle('Lands in Borealis');
    submit();

    const sent = onCreate.mock.calls[0]?.[0] as NewTaskInput;
    expect(sent.title).toBe('Lands in Borealis');
    expect(sent.teamSlug).toBeUndefined();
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

    pickClaude();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    openChip('Model and its settings');
    press(settingRow('Account'));
    press(valueRow('Claude work'));

    typeTitle('Works as the work profile');
    submit();

    const sent = onCreate.mock.calls[0]?.[0] as NewTaskInput;
    expect(sent.configDir).toBe('/profiles/claude-work');
  });

  it('forgets an abandoned draft on the next open', () => {
    // Hidden rather than remounted, so Escape and a backdrop click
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
});

/** Picks one row of the chip's picker. */
const pickOption = (chip: string, option: string): void => {
  openChip(chip);
  act(() => {
    [...document.body.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((node) => node.textContent?.includes(option))!
      .click();
  });
};

const clickButton = (words: string): void => {
  act(() => {
    [...document.body.querySelectorAll('button')]
      .find((node) => node.textContent === words)!
      .click();
  });
};

describe('what the create route is sent for a type, an epic and a wait', () => {
  const epic = { id: 'e1', title: 'Ship the board', number: 3 };

  it('sends the type picked, the epic it was opened in and the card it waits for', () => {
    const { onCreate } = open({
      parent: epic,
      epics: [epic],
      blockerCandidates: [
        { id: 't9', number: 9, title: 'Schema first', status: 'todo' },
      ],
    });
    pickOption('Type', 'Bug');
    openFromAdd('Starts after');
    act(() => {
      [...document.body.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((node) => node.textContent?.includes('Schema first'))!
        .click();
    });
    typeTitle('Fix the drop');
    submit();

    expect(onCreate.mock.calls[0]![0]).toMatchObject({
      type: 'bug',
      parentId: 'e1',
      blockedBy: ['t9'],
    });
    expect(onCreate.mock.calls[0]![2]).toBe(false);
  });

  it.each([
    ['Create and plan', true],
    ['Create', false],
  ])(
    'makes an epic with %s, in the backlog and in no other epic',
    (words, plan) => {
      const { onCreate } = open({
        type: 'epic',
        parent: epic,
        status: 'in_progress',
      });
      typeTitle('A bigger goal');
      clickButton(words);

      const [input, , planned] = onCreate.mock.calls[0]!;
      expect(input).toMatchObject({ type: 'epic', status: 'backlog' });
      expect(input.parentId).toBeUndefined();
      expect(planned).toBe(plan);
    },
  );

  it('keeps the draft and says why when the create is refused', async () => {
    const onCreate = vi.fn(async () => {
      throw new Error('the project is archived');
    });
    open({ onCreate });
    typeTitle('Half a thought');

    await act(async () => {
      submit();
    });

    expect(document.body.textContent).toContain('the project is archived');
    expect(
      document.body.querySelector<HTMLInputElement>('#new-task-title')!.value,
    ).toBe('Half a thought');
  });
});

describe('a new task with everything set', () => {
  it('sends every property the user picked, and the file', async () => {
    window.geniro = createPreloadStub({
      pickTaskFiles: vi.fn(async () => ['/docs/spec.pdf']),
      pickProjectFolder: vi.fn(async () => '/repo/packages/web'),
    });
    const epic = { id: 'e1', title: 'Ship the board', number: 3 };
    const agentsApi = withVocabulary({
      listAgentModels: async () => [
        { id: 'opus', label: 'Opus', source: 'cli' as const },
      ],
      listAgentEfforts: async () => ({
        efforts: [{ id: 'high', label: 'High effort' }],
        unavailableReason: null,
      }),
      listAgentContextWindows: async () => ({
        windows: [{ id: '1m', label: '1M' }],
        unavailableReason: null,
        unavailableKind: null,
      }),
      listAgentModelParameters: async () => ({
        parameters: [
          {
            id: 'fast',
            label: 'Fast mode',
            values: [
              { id: 'off', label: 'Off' },
              { id: 'on', label: 'On' },
            ],
            current: null,
          },
        ],
        unavailableReason: null,
      }),
    }) as unknown as TaskFieldsContext['agentsApi'];
    const capabilitiesApi = {
      getCapabilities: async () => ({
        configDirs: [{ agent: 'claude', unavailableReason: null }],
        interactiveTerminals: [],
        approvals: [{ agent: 'claude', modes: ['ask', 'auto'], probe: null }],
        followUps: [],
      }),
    } as unknown as TaskFieldsContext['capabilitiesApi'];
    const { onCreate } = open({
      epics: [epic],
      blockerCandidates: [
        { id: 't9', number: 9, title: 'Schema first', status: 'todo' },
      ],
      context: context({
        agentsApi,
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
    const settle = (): Promise<void> =>
      act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
    const pickRow = async (words: string): Promise<void> => {
      await act(async () => {
        [
          ...document.body.querySelectorAll<HTMLElement>(
            '[role^="menuitem"], [role="option"]',
          ),
        ]
          .find((node) => node.textContent?.startsWith(words))!
          .click();
      });
    };
    await settle();

    typeTitle('Everything set');
    act(() => {
      const area = document.body.querySelector<HTMLTextAreaElement>(
        '#new-task-description',
      )!;
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(area, 'All of it');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    pickOption('Type', 'Bug');
    pickOption('Status', 'To do');
    pickClaude();
    await settle();
    for (const [setting, value] of [
      ['Account', 'Claude work'],
      ['Model', 'Opus'],
      ['Thinking', 'High effort'],
      ['Context window', '1M'],
      ['Fast mode', 'On'],
    ] as const) {
      if (document.body.querySelector('[role="listbox"]') === null) {
        openChip('Model and its settings');
      }
      press(settingRow(setting));
      press(valueRow(value));
      await settle();
    }
    openChip('Model and its settings');

    openFromAdd('Priority');
    await pickRow('High');
    openFromAdd('Labels');
    const label = document.body.querySelector<HTMLInputElement>(
      'input[aria-label="Add labels…"]',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(label, 'web');
      label.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      label.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
    openChip('Add');
    openFromAdd('Due date');
    const now = new Date();
    act(() => {
      dayCell(new Date(now.getFullYear(), now.getMonth(), 15)).click();
    });
    openFromAdd('Initiative');
    await pickRow('Ship the board');
    openFromAdd('Starts after');
    act(() => {
      [...document.body.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((node) => node.textContent?.includes('Schema first'))!
        .click();
    });
    openChip('Add');
    openFromAdd('Files');
    await act(async () => {
      [...document.body.querySelectorAll('button')]
        .find((node) => node.textContent === 'Attach files')!
        .click();
    });
    openChip('Add');
    openFromAdd('Works in');
    await pickRow('Project folder');
    await pickRow('Choose another folder');
    openChip('Add');
    openFromAdd('Permissions');
    await pickRow('Don’t ask');
    submit();

    const month = String(now.getMonth() + 1).padStart(2, '0');
    expect(onCreate.mock.calls[0]!.slice(0, 2)).toEqual([
      {
        title: 'Everything set',
        description: 'All of it',
        type: 'bug',
        status: 'todo',
        priority: 'high',
        labels: ['web'],
        dueDate: `${now.getFullYear()}-${month}-15`,
        parentId: 'e1',
        blockedBy: ['t9'],
        agentKind: 'claude',
        configDir: '/profiles/claude-work',
        model: 'opus',
        effort: 'high',
        contextWindow: '1m',
        modelParameters: { fast: 'on' },
        approval: 'auto',
        folder: '/repo/packages/web',
        createWorktree: false,
      },
      { images: [], files: ['/docs/spec.pdf'], uploads: [] },
    ]);
  });
});

describe('a file pasted into a new card’s description', () => {
  const before = document.execCommand;
  afterEach(() => {
    document.execCommand = before;
  });

  const write = (text: string): void => {
    const field = document.body.querySelector<HTMLTextAreaElement>(
      '#new-task-description',
    )!;
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it.each([
    ['still names it', 'Read /docs/plan.pdf', ['/docs/plan.pdf']],
    ['no longer names it', 'Read nothing', []],
  ])(
    'creates the card with the file only while its text %s',
    async (_case, text, files) => {
      window.geniro = createPreloadStub({
        filePath: () => '/docs/plan.pdf',
      });
      const { onCreate } = open();
      typeTitle('Read the plan');
      document.execCommand = vi.fn((_command, _ui, value) => {
        write(String(value));
        return true;
      });
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', {
        value: { files: [new File(['x'], 'plan.pdf')] },
      });
      act(() => {
        document.body
          .querySelector('#new-task-description')!
          .dispatchEvent(paste);
      });
      write(text);

      await act(async () => submit());

      expect(onCreate.mock.calls[0]![1].files).toEqual(files);
    },
  );
});

describe('a new task on a phone', () => {
  const real = window.matchMedia;
  afterEach(() => {
    window.matchMedia = real;
  });
  const phoneSized = (): void => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  };

  it('keeps Add, the type, the status and the agent in a row that never scrolls, whatever was added', () => {
    phoneSized();
    open({
      context: context({
        project: {
          projectId: 'p1',
          target: 'claude',
          folder: '/repo',
          createWorktree: true,
        },
      }),
    });
    openFromAdd('Priority');
    act(() => {
      [
        ...document.body.querySelectorAll<HTMLElement>(
          '[role^="menuitem"], [role="option"]',
        ),
      ]
        .find((node) => node.textContent?.startsWith('High'))!
        .click();
    });

    const namesIn = (slot: string): (string | null)[] =>
      [
        ...document.body.querySelectorAll(
          `[data-slot="${slot}"] [data-menu-trigger]`,
        ),
      ].map((node) => node.getAttribute('aria-label'));
    expect(namesIn('task-property-chips-base')).toEqual([
      'Add',
      'Type',
      'Status',
      expect.stringMatching(/^Agent: /),
    ]);
    expect(namesIn('task-property-chips-added')).toEqual([
      'Model and its settings',
      'Priority: High',
    ]);
    expect(
      document.body.querySelector('[data-slot="task-property-chips-base"]')!
        .className,
    ).not.toContain('overflow-x-auto');
  });

  it.each([
    ['task', 'Create', false],
    ['epic', 'Plan it', true],
  ] as const)(
    'creates a %s from the button in its title',
    (type, words, plan) => {
      phoneSized();
      const { onCreate } = open({ type });
      typeTitle('From the phone');
      clickButton(words);

      expect(onCreate.mock.calls[0]![0].title).toBe('From the phone');
      expect(onCreate.mock.calls[0]![2]).toBe(plan);
    },
  );
});

describe('a draft the daemon could not store', () => {
  it('holds Create while the description is over the limit, keeping all of it, and takes no longer title than fits', () => {
    const { onCreate } = open();
    const area = document.body.querySelector<HTMLTextAreaElement>(
      '#new-task-description',
    )!;
    const typeDescription = (text: string): void => {
      act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          'value',
        )!.set!.call(area, text);
        area.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    typeTitle('Long brief');
    typeDescription('x'.repeat(20_001));
    submit();

    expect(onCreate).not.toHaveBeenCalled();
    expect(area.value).toHaveLength(20_001);
    expect(document.body.textContent).toContain(
      'The description is 1 characters over the 20,000 limit.',
    );

    typeDescription('x'.repeat(20_000));
    submit();
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(
      document.body.querySelector<HTMLInputElement>('#new-task-title')!
        .maxLength,
    ).toBe(200);
  });
});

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

    expect(description().value).toBe('![shot.png](staged-image:1)');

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

    typeTitle('No screenshot after all');
    submit();

    expect(onCreate.mock.calls[0]![1].images).toEqual([]);
  });

  it('hands picked files over with the card', async () => {
    window.geniro = createPreloadStub({
      pickTaskFiles: vi.fn(async () => ['/docs/spec.pdf']),
    });
    const { onCreate } = open();

    openFromAdd('Files');
    const attach = [
      ...document.body.querySelectorAll(
        '[data-slot="task-attachments"] button',
      ),
    ].find((node) => node.textContent === 'Attach files') as HTMLButtonElement;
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
    ({ root } = openRoot());
    render(true);

    openFromAdd('Files');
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
    openFromAdd('Files');
    expect(
      document.body.querySelector('[data-slot="task-attachments-list"]'),
    ).toBeNull();
    typeTitle('Second');
    submit();

    expect(onCreate.mock.calls[1]![1].uploads).toEqual([]);
  });
});

const EXITS = [
  {
    exit: '✕',
    leave: () =>
      document
        .querySelector<HTMLElement>('[data-slot="dialog-close"]')!
        .click(),
  },
  {
    exit: 'Escape',
    leave: () =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
  },
  {
    exit: 'a press outside',
    leave: () =>
      document.querySelector<HTMLElement>('[role="dialog"]')!.click(),
  },
];

const asked = (): boolean =>
  document.body.textContent.includes('Leave without saving?');

const answer = (name: string): void => {
  act(() => {
    [...document.body.querySelectorAll('button')]
      .find((button) => button.textContent.trim() === name)!
      .click();
  });
};

const typeDescription = (text: string): void => {
  const field = document.body.querySelector<HTMLTextAreaElement>(
    '#new-task-description',
  )!;
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe.each(EXITS)('NewTaskDialog — leaving through $exit', ({ leave }) => {
  it('asks before it drops a typed title, keeps it on Keep editing and closes on Leave', () => {
    const onClose = vi.fn();
    open({ onClose });
    typeTitle('Half a thought');

    act(leave);
    expect(asked()).toBe(true);
    answer('Keep editing');
    expect(asked()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    expect(
      document.body.querySelector<HTMLInputElement>('#new-task-title')!.value,
    ).toBe('Half a thought');

    act(leave);
    answer('Leave');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks about a description typed with no title', () => {
    const onClose = vi.fn();
    open({ onClose });
    typeDescription('Why it matters');

    act(leave);

    expect(asked()).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes at once where what was typed is erased again', () => {
    const onClose = vi.fn();
    open({ onClose });
    typeTitle('Gone');
    typeTitle('');
    typeDescription('Gone too');
    typeDescription('  ');

    act(leave);

    expect(asked()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
