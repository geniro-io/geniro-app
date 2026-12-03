// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import {
  applySettingsDeepPatch,
  DEFAULT_SETTINGS,
  type GeniroApi,
  type SearchModelState,
  type Settings,
  type SettingsDeepPatch,
} from '../../shared/contracts';
import { type RemoteAccessState, TUNNEL_OFF } from '../../shared/remote';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { AGENTS_SETTINGS } from '../settings/catalog/agents';
import { GENERAL_SETTINGS } from '../settings/catalog/general';
import { INSTRUCTIONS_SETTINGS } from '../settings/catalog/instructions';
import { KNOWLEDGE_SETTINGS } from '../settings/catalog/knowledge';
import { MEMORY_SETTINGS } from '../settings/catalog/memory';
import { REMOTE_ACCESS_SETTINGS } from '../settings/catalog/remote-access';
import { SEARCH_SETTINGS } from '../settings/catalog/search';
import { SHARING_SETTINGS } from '../settings/catalog/sharing';
import { THEME_OPTIONS } from '../theme/theme-choice';
import { OnboardingSettings } from './onboarding-settings';
import type { SettingsWriteQueue } from './step-row';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const GROUPS = [
  {
    title: 'Memory and learning',
    entries: [
      MEMORY_SETTINGS.sharedMemory,
      MEMORY_SETTINGS.agentNotes,
      MEMORY_SETTINGS.nativeMemoryOff,
      KNOWLEDGE_SETTINGS.agentKnowledge,
      MEMORY_SETTINGS.reflections,
    ],
  },
  { title: 'Search', entries: [SEARCH_SETTINGS.searchByMeaning] },
  {
    title: 'While agents work',
    entries: [
      GENERAL_SETTINGS.notifications,
      AGENTS_SETTINGS.preventSleep,
      GENERAL_SETTINGS.resourceAlerts,
    ],
  },
  {
    title: 'Access and sharing',
    entries: [
      REMOTE_ACCESS_SETTINGS.remoteAccess,
      SHARING_SETTINGS.agentsShare,
      GENERAL_SETTINGS.checkForUpdates,
    ],
  },
  {
    title: 'How agents answer you',
    entries: [
      INSTRUCTIONS_SETTINGS.replyLanguage,
      INSTRUCTIONS_SETTINGS.customInstructions,
    ],
  },
  { title: 'Appearance', entries: [GENERAL_SETTINGS.theme] },
  {
    title: 'Housekeeping',
    entries: [AGENTS_SETTINGS.keepIdleAgent, GENERAL_SETTINGS.archivedChats],
  },
];

let container: HTMLDivElement;
let root: Root | null;
let settings: Settings;
let patchSettings: Mock<(patch: SettingsDeepPatch) => Promise<Settings>>;
let enqueue: Mock<SettingsWriteQueue>;
let onError: Mock<(message: string) => void>;

function stubMatchMedia(): void {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  });
}

function install(overrides: Partial<GeniroApi> = {}): void {
  window.geniro = createPreloadStub({
    getSettings: () => Promise.resolve(settings),
    patchSettings,
    ...overrides,
  });
}

async function mount(): Promise<void> {
  container = document.createElement('div');
  document.body.appendChild(container);
  const mounted = createRoot(container);
  root = mounted;
  await act(async () => {
    mounted.render(<OnboardingSettings enqueue={enqueue} onError={onError} />);
  });
}

function rowOf(id: string): HTMLElement {
  const row = container.querySelector<HTMLElement>(
    `[data-slot="onboarding-setting"][data-setting-id="${id}"]`,
  );
  if (!row) {
    throw new Error(`row not found: ${id}`);
  }
  return row;
}

function switchById(id: string): HTMLButtonElement {
  const control = container.querySelector<HTMLButtonElement>(`#${id}`);
  if (!control) {
    throw new Error(`switch not found: ${id}`);
  }
  return control;
}

function controlsOf(id: string): HTMLButtonElement[] {
  return [...rowOf(id).querySelectorAll<HTMLButtonElement>('button')].filter(
    (button) => button.textContent !== 'Why?',
  );
}

function buttonIn(
  row: HTMLElement,
  text: string,
): HTMLButtonElement | undefined {
  return [...row.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === text,
  );
}

async function click(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

async function typeInto(
  field: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setValue = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  await act(async () => {
    setValue.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function blur(field: HTMLElement): Promise<void> {
  await act(async () => {
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

async function pickOption(
  trigger: Element | null,
  label: string,
): Promise<void> {
  if (!trigger) {
    throw new Error('select trigger not found');
  }
  await click(trigger as HTMLElement);
  const option = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((item) => item.textContent?.trim() === label);
  if (!option) {
    throw new Error(`option not found: ${label}`);
  }
  await click(option);
}

function searchState(
  overrides: Partial<SearchModelState> = {},
): SearchModelState {
  return {
    phase: 'off',
    receivedBytes: 0,
    totalBytes: 0,
    reason: null,
    systemVersion: null,
    modelBytes: 0,
    ...overrides,
  };
}

function remoteState(
  overrides: Partial<RemoteAccessState> = {},
): RemoteAccessState {
  return {
    enabled: false,
    listening: false,
    port: null,
    hostUrl: null,
    addressUrl: null,
    pairingCode: null,
    pairingCodeExpiresAt: null,
    devices: [],
    unavailableReason: null,
    tunnel: TUNNEL_OFF,
    ...overrides,
  };
}

beforeEach(() => {
  stubMatchMedia();
  settings = {
    ...DEFAULT_SETTINGS,
    memory: {
      ...DEFAULT_SETTINGS.memory,
      enabled: true,
      nativeMemoryOff: false,
      agentWrites: 'active',
    },
    knowledge: { ...DEFAULT_SETTINGS.knowledge, enabled: true },
    resourceAlerts: { ...DEFAULT_SETTINGS.resourceAlerts, enabled: true },
    sharing: { ...DEFAULT_SETTINGS.sharing, agentsMayShare: false },
    notificationsEnabled: true,
    preventSleepWhileWorking: false,
    checkForUpdates: true,
    lessons: { ...DEFAULT_SETTINGS.lessons, mode: 'auto' },
    replyLanguage: '',
    customInstructions: '',
    keptSessionIdleMinutes: 60,
    archiveRetentionDays: 7,
  };
  patchSettings = vi.fn((patch: SettingsDeepPatch) =>
    Promise.resolve(applySettingsDeepPatch(settings, patch)),
  );
  enqueue = vi.fn((write: () => Promise<Settings>) => write());
  onError = vi.fn<(message: string) => void>();
  install();
});

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount());
    root = null;
  }
  container.remove();
});

describe('OnboardingSettings', () => {
  it('shows the 17 settings in seven groups, each under its catalog label', async () => {
    await mount();

    const groups = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-slot="settings-group"]',
      ),
    ];
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(
      GROUPS.map((group) => group.title),
    );
    groups.forEach((group, at) => {
      const rows = [
        ...group.querySelectorAll<HTMLElement>(
          '[data-slot="onboarding-setting"]',
        ),
      ];
      const entries = GROUPS[at]!.entries;
      expect(rows.map((row) => row.getAttribute('data-setting-id'))).toEqual(
        entries.map((entry) => entry.id),
      );
      expect(
        rows.map((row) => row.querySelector('label')?.textContent),
      ).toEqual(entries.map((entry) => entry.label));
    });
    expect(
      container.querySelectorAll('[data-slot="onboarding-setting"]'),
    ).toHaveLength(17);
  });

  it('Why? opens the catalog hint under its row', async () => {
    await mount();
    const row = rowOf(MEMORY_SETTINGS.sharedMemory.id);
    const why = buttonIn(row, 'Why?')!;
    const expand = row.querySelector('[data-slot="expand"]');
    expect(expand?.getAttribute('data-state')).toBe('closed');

    await click(why);

    expect(why.getAttribute('aria-expanded')).toBe('true');
    expect(expand?.getAttribute('data-state')).toBe('open');
    expect(expand?.textContent).toContain(
      MEMORY_SETTINGS.sharedMemory.hint.split('\n\n')[0],
    );
  });

  it("Shared memory off disables Agent notes and Each CLI's own memory off, and on brings them back", async () => {
    await mount();

    await click(switchById('onboarding-memory-enabled'));
    expect(patchSettings).toHaveBeenLastCalledWith({
      memory: { enabled: false },
    });
    for (const entry of [
      MEMORY_SETTINGS.agentNotes,
      MEMORY_SETTINGS.nativeMemoryOff,
    ]) {
      const controls = controlsOf(entry.id);
      expect(controls.length).toBeGreaterThan(0);
      expect(controls.every((control) => control.disabled)).toBe(true);
    }

    await click(switchById('onboarding-memory-enabled'));
    expect(patchSettings).toHaveBeenLastCalledWith({
      memory: { enabled: true },
    });
    for (const entry of [
      MEMORY_SETTINGS.agentNotes,
      MEMORY_SETTINGS.nativeMemoryOff,
    ]) {
      expect(controlsOf(entry.id).some((control) => control.disabled)).toBe(
        false,
      );
    }
  });

  it('sends each switch its own patch through enqueue to patchSettings', async () => {
    await mount();
    const cases: [string, SettingsDeepPatch][] = [
      ['onboarding-notifications', { notificationsEnabled: false }],
      ['onboarding-prevent-sleep', { preventSleepWhileWorking: true }],
      ['onboarding-resource-alerts', { resourceAlerts: { enabled: false } }],
      ['onboarding-knowledge-enabled', { knowledge: { enabled: false } }],
      ['onboarding-agents-share', { sharing: { agentsMayShare: true } }],
      ['onboarding-check-updates', { checkForUpdates: false }],
      ['onboarding-remote-access', { remoteAccessEnabled: true }],
      ['onboarding-memory-native-off', { memory: { nativeMemoryOff: true } }],
    ];

    for (const [id, patch] of cases) {
      await click(switchById(id));
      expect(patchSettings).toHaveBeenLastCalledWith(patch);
    }
    expect(enqueue).toHaveBeenCalledTimes(cases.length);
  });

  it('writes a theme choice through updateSettings, on the same queue', async () => {
    const updateSettings = vi.fn((patch: Partial<Settings>) =>
      Promise.resolve({ ...settings, ...patch }),
    );
    install({ updateSettings });
    const next = THEME_OPTIONS.find((option) => option.id !== settings.theme)!;
    await mount();

    const theme = rowOf(GENERAL_SETTINGS.theme.id);
    await click(buttonIn(theme, next.label)!);

    expect(updateSettings).toHaveBeenCalledWith({ theme: next.id });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(patchSettings).not.toHaveBeenCalled();
  });

  it('switches search by meaning through setSearchByMeaning, never the settings patch', async () => {
    const setSearchByMeaning = vi.fn(() =>
      Promise.resolve(searchState({ phase: 'downloading' })),
    );
    install({ setSearchByMeaning });
    await mount();

    await click(switchById('onboarding-search-enabled'));

    expect(setSearchByMeaning).toHaveBeenCalledWith(true);
    expect(patchSettings).not.toHaveBeenCalled();
  });

  it('shows a download with its progress, and Cancel stops it', async () => {
    const cancelSearchModelDownload = vi.fn(() =>
      Promise.resolve(searchState({ phase: 'off' })),
    );
    install({
      getSearchModelState: () =>
        Promise.resolve(
          searchState({
            phase: 'downloading',
            receivedBytes: 5_000_000,
            totalBytes: 50_000_000,
          }),
        ),
      cancelSearchModelDownload,
    });
    await mount();
    const row = rowOf(SEARCH_SETTINGS.searchByMeaning.id);

    expect(row.textContent).toContain(
      'Downloading the search model · 5 of 50 MB',
    );
    expect(
      switchById('onboarding-search-enabled').getAttribute('aria-checked'),
    ).toBe('true');

    await click(buttonIn(row, 'Cancel')!);

    expect(cancelSearchModelDownload).toHaveBeenCalledTimes(1);
    expect(buttonIn(row, 'Cancel')).toBeUndefined();
  });

  it('shows the macOS 14 note and a disabled switch where search by meaning is unsupported', async () => {
    install({
      getSearchModelState: () =>
        Promise.resolve(
          searchState({ phase: 'unsupported', systemVersion: '13.6' }),
        ),
    });
    await mount();

    expect(rowOf(SEARCH_SETTINGS.searchByMeaning.id).textContent).toContain(
      'Needs macOS 14 or later. This Mac runs macOS 13.6 — search keeps matching words.',
    );
    expect(switchById('onboarding-search-enabled').disabled).toBe(true);
  });

  it('shows the reason the listener could not start under Remote access', async () => {
    install({
      getRemoteAccess: () =>
        Promise.resolve(
          remoteState({
            enabled: true,
            listening: false,
            unavailableReason: 'port busy',
          }),
        ),
    });
    await mount();

    expect(rowOf(REMOTE_ACCESS_SETTINGS.remoteAccess.id).textContent).toContain(
      'port busy',
    );
  });

  it('rolls a refused switch back to what the settings read returns, and reports the error', async () => {
    install({
      patchSettings: vi.fn(() => Promise.reject(new Error('refused'))),
      getSettings: vi
        .fn<() => Promise<Settings>>()
        .mockResolvedValueOnce(settings)
        .mockResolvedValue({ ...settings, preventSleepWhileWorking: true }),
    });
    await mount();
    expect(
      switchById('onboarding-notifications').getAttribute('aria-checked'),
    ).toBe('true');

    await click(switchById('onboarding-notifications'));

    expect(
      switchById('onboarding-notifications').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      switchById('onboarding-prevent-sleep').getAttribute('aria-checked'),
    ).toBe('true');
    expect(onError).toHaveBeenCalledWith('refused');
  });

  it("applies only the newest write's answer, so a late answer to an older write is dropped", async () => {
    const afterFirst = applySettingsDeepPatch(settings, {
      notificationsEnabled: false,
    });
    const afterBoth = applySettingsDeepPatch(afterFirst, {
      preventSleepWhileWorking: true,
    });
    let answerFirst: (saved: Settings) => void = () => undefined;
    install({
      patchSettings: vi
        .fn<(patch: SettingsDeepPatch) => Promise<Settings>>()
        .mockReturnValueOnce(
          new Promise<Settings>((resolve) => {
            answerFirst = resolve;
          }),
        )
        .mockResolvedValueOnce(afterBoth),
    });
    await mount();

    await click(switchById('onboarding-notifications'));
    await click(switchById('onboarding-prevent-sleep'));
    await act(async () => {
      answerFirst(afterFirst);
    });

    expect(
      switchById('onboarding-prevent-sleep').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      switchById('onboarding-notifications').getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('writes Agent notes as a memory patch', async () => {
    await mount();

    await click(
      buttonIn(rowOf(MEMORY_SETTINGS.agentNotes.id), 'Wait for my review')!,
    );

    expect(patchSettings).toHaveBeenLastCalledWith({
      memory: { agentWrites: 'pending' },
    });
  });

  it('writes the reflections choice as a lessons patch', async () => {
    await mount();

    await pickOption(container.querySelector('#onboarding-reflections'), 'Off');

    expect(patchSettings).toHaveBeenLastCalledWith({
      lessons: { mode: 'off' },
    });
  });

  it('trims the reply language before saving it, and shows the saved value', async () => {
    await mount();
    const field = container.querySelector<HTMLInputElement>(
      '#onboarding-reply-language',
    )!;

    await typeInto(field, '  Russian ');
    await blur(field);

    expect(patchSettings).toHaveBeenLastCalledWith({
      replyLanguage: 'Russian',
    });
    expect(field.value).toBe('Russian');
  });

  it('saves custom instructions on blur', async () => {
    await mount();
    const field = container.querySelector<HTMLTextAreaElement>(
      '#onboarding-custom-instructions',
    )!;

    await typeInto(field, 'Prefer small diffs. Answer briefly.');
    await blur(field);

    expect(patchSettings).toHaveBeenLastCalledWith({
      customInstructions: 'Prefer small diffs. Answer briefly.',
    });
  });

  it('steps the idle minutes up by five and saves the next value', async () => {
    await mount();

    await click(
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Increase Minutes to keep an idle agent running"]',
      )!,
    );

    expect(patchSettings).toHaveBeenLastCalledWith({
      keptSessionIdleMinutes: 65,
    });
  });

  it('saves a delete period, and Keep for ever saves null', async () => {
    await mount();
    const trigger = container.querySelector('#onboarding-archive-retention');

    await pickOption(trigger, 'Delete after 30 days');
    expect(patchSettings).toHaveBeenLastCalledWith({
      archiveRetentionDays: 30,
    });

    await pickOption(trigger, 'Keep for ever');
    expect(patchSettings).toHaveBeenLastCalledWith({
      archiveRetentionDays: null,
    });
  });
});
