// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  SettingsChange,
  SettingsChangeResult,
} from '../../shared/contracts';
import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { withVocabulary } from '../__tests__/agent-vocabulary-api';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { openFold, pressFold, verdictOf } from '../__tests__/receipt';
import { AgentIdentityContext } from '../agent-identity';
import type { DaemonApis } from '../daemon-api';
import type { VerdictAck } from '../daemon-client';
import { setThemePreference } from '../theme/apply-theme';
import { AgentsApiContext } from './agents-api-context';
import { ApprovalCard } from './approval-card';
import {
  applySettingsWhenAcked,
  resourceCardOf,
  type ResourceCardSettingsApply,
  resourceHeaderOf,
  resourceWaitsForMac,
  settingsApplyOfRow,
  type SettingsApplyPort,
} from './resource-change-card';

const remote = vi.hoisted(() => ({ phone: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isRemoteRuntime: () => remote.phone,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
});

const render = mountIntoDocument();

beforeEach(() => {
  remote.phone = false;
  window.geniro = createPreloadStub();
  // jsdom ships no matchMedia, and a saved theme repaints through it.
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
});

const createInput = {
  resource: 'project',
  action: 'create',
  name: 'Atlas',
  summary: 'Create project Atlas — ~/code/atlas',
  primary: 'Create project',
  rows: [
    { label: 'Name', value: 'Atlas' },
    { label: 'Default folder', value: '~/code/atlas' },
  ],
};

const changeInput = {
  resource: 'project',
  action: 'change',
  name: 'Atlas',
  summary: '2 changes to project Atlas',
  primary: 'Save changes',
  changes: [
    {
      label: 'Default agent or team',
      was: 'claude · sonnet',
      becomes: 'Dev Team',
      tag: 'changed',
    },
    { label: 'Group', was: null, becomes: 'Client work', tag: 'added' },
  ],
};

const deleteInput = {
  resource: 'project',
  action: 'delete',
  name: 'Atlas',
  summary: 'Delete project Atlas',
  primary: 'Delete project',
  consequences: [
    { kind: 'deleted', label: '12 cards on its board' },
    {
      kind: 'kept',
      label: '4 chats',
      detail: 'stay, no longer linked to the project',
    },
  ],
};

const importInput = {
  resource: 'team',
  action: 'import',
  name: 'Dev Team',
  summary: 'Import team Dev Team',
  primary: 'Import',
  path: '/Users/me/dev-team.team.yaml',
  members: [
    {
      name: 'Dmitri',
      agent: 'codex',
      model: 'gpt-5-codex',
      approval: 'Auto edits',
      runsUnasked: true,
      profile: 'Work',
      mcpServers: ['linear'],
    },
  ],
};

const exportInput = {
  resource: 'team',
  action: 'export',
  name: 'Dev Team',
  summary: 'Export team Dev Team',
  primary: 'Export',
  path: '/Users/me/Desktop/dev-team.team.yaml',
  notices: ['A file is already there, and exporting replaces it.'],
};

const settings: ResourceCardSettingsApply = {
  patch: { theme: 'dark', replyLanguage: 'English' },
  expected: { theme: 'light', replyLanguage: 'Russian' },
  macOnly: [],
};

const settingsInput = {
  resource: 'settings',
  action: 'change',
  name: 'Settings',
  summary: '2 settings changes',
  primary: 'Apply',
  changes: [
    {
      label: 'Theme',
      was: 'light',
      becomes: 'dark',
      tag: 'changed',
      vocabulary: 'theme',
    },
    {
      label: 'Reply language',
      was: 'Russian',
      becomes: 'English',
      tag: 'changed',
    },
  ],
  settings,
};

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

function renderCard(
  toolName: string,
  input: unknown,
  props: Partial<React.ComponentProps<typeof ApprovalCard>> = {},
): { el: HTMLDivElement; onRespond: ReturnType<typeof vi.fn> } {
  const onRespond = vi.fn();
  const el = render(
    <ApprovalCard
      toolName={toolName}
      input={input}
      requester="claude"
      verdict={null}
      requestId="req-1"
      onRespond={onRespond}
      {...props}
    />,
  );
  return { el, onRespond };
}

function buttonNamed(
  el: HTMLElement,
  label: string,
): HTMLButtonElement | undefined {
  return Array.from(el.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === label,
  );
}

function press(button: HTMLButtonElement | undefined): void {
  if (button === undefined) {
    throw new Error('the button is not on the card');
  }
  act(() => {
    button.click();
  });
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('resourceCardOf', () => {
  it('reads a card with its action and its primary label', () => {
    expect(resourceCardOf(createInput)).toMatchObject({
      resource: 'project',
      action: 'create',
      name: 'Atlas',
      primary: 'Create project',
    });
  });

  it('reads a knowledge document card and names it so in its header', () => {
    const card = resourceCardOf({
      ...createInput,
      resource: 'knowledge',
      action: 'change',
      name: 'release-checklist',
      primary: 'Move',
    });
    expect(card).toMatchObject({ resource: 'knowledge', primary: 'Move' });
    expect(resourceHeaderOf('claude', card!).title).toBe(
      'claude proposes changes to knowledge document release-checklist',
    );
  });

  it('refuses an input with an unknown action or no primary label', () => {
    expect(resourceCardOf({ ...createInput, action: 'rename' })).toBeNull();
    expect(resourceCardOf({ ...createInput, primary: undefined })).toBeNull();
  });

  it('reads the Mac-only flag, and only a literal true sets it', () => {
    expect(resourceCardOf(moveInput)?.macOnly).toBe(true);
    expect(resourceCardOf({ ...moveInput, macOnly: undefined })?.macOnly).toBe(
      false,
    );
    expect(resourceCardOf({ ...moveInput, macOnly: 'true' })?.macOnly).toBe(
      false,
    );
  });

  it('reads the opt-in tick, and drops one with no answer or no label', () => {
    expect(resourceCardOf(moveInput)?.option).toEqual({
      answer: 'copy-keys',
      label: 'Copy keys from the CLI config',
      detail: 'Its keys are copied into Geniro too.',
    });
    expect(
      resourceCardOf({ ...moveInput, option: { label: 'Copy keys' } })?.option,
    ).toBeNull();
    expect(
      resourceCardOf({ ...moveInput, option: { answer: 'copy-keys' } })?.option,
    ).toBeNull();
    expect(
      resourceCardOf({ ...moveInput, option: undefined })?.option,
    ).toBeNull();
  });

  it('reads a tick with no detail line as a null detail', () => {
    expect(
      resourceCardOf({
        ...moveInput,
        option: { answer: 'copy-keys', label: 'Copy keys' },
      })?.option,
    ).toEqual({ answer: 'copy-keys', label: 'Copy keys', detail: null });
  });

  it('drops one unreadable change and keeps the rest', () => {
    const card = resourceCardOf({
      ...changeInput,
      changes: [{ label: 'Moved', tag: 'moved' }, changeInput.changes[1]],
    });
    expect(card?.changes.map((change) => change.label)).toEqual(['Group']);
  });
});

describe('the card body', () => {
  it('draws a create card as its header sentence and key-value rows', () => {
    const { el } = renderCard('save_project', createInput);
    expect(el.textContent).toContain('claude proposes a new project');
    expect(el.textContent).toContain('Default folder');
    expect(el.textContent).toContain('~/code/atlas');
    expect(buttonNamed(el, 'Create project')).toBeDefined();
    expect(buttonNamed(el, 'Decline')).toBeDefined();
  });

  it('draws a change card with its count and each was → becomes line', () => {
    const { el } = renderCard('save_project', changeInput);
    expect(el.textContent).toContain(
      'claude proposes changes to project Atlas',
    );
    expect(el.textContent).toContain('2 changes');
    expect(el.textContent).toContain('claude · sonnet');
    expect(el.textContent).toContain('Dev Team');
    expect(el.textContent).toContain('added');
    expect(buttonNamed(el, 'Save changes')).toBeDefined();
  });

  it('draws a delete card with the filled Delete beside Keep', () => {
    const { el } = renderCard('delete_project', deleteInput);
    expect(el.textContent).toContain('claude wants to delete project Atlas');
    expect(el.textContent).toContain('12 cards on its board');
    expect(buttonNamed(el, 'Delete project')?.className).toContain(
      'bg-destructive',
    );
    const keep = buttonNamed(el, 'Keep');
    expect(keep?.className).toContain('text-muted-foreground');
    expect(keep?.className).not.toContain('text-destructive');
  });

  it('keeps Decline in quiet danger on a card that writes', () => {
    const { el } = renderCard('save_project', createInput);
    expect(buttonNamed(el, 'Decline')?.className).toContain('text-destructive');
  });

  it('words a stored value as the app words it, and sets the new value in bold', () => {
    const { el } = renderCard('save_settings', settingsInput);
    const theme = el.querySelector('[data-tag="changed"]');
    expect(theme?.textContent).toContain('Light');
    expect(theme?.textContent).toContain('Dark');
    expect(theme?.textContent).not.toContain('dark');
    expect(
      theme?.querySelector('[data-slot="resource-new-value"]')?.className,
    ).toContain('font-semibold');
  });

  it('keeps a long new text in the body weight, as the prototype bolds only a short value', () => {
    const { el } = renderCard('save_settings', {
      ...settingsInput,
      changes: [
        {
          label: 'Custom instructions',
          was: null,
          becomes: 'Cite the file and line for every claim you make. '.repeat(
            3,
          ),
          tag: 'added',
        },
      ],
    });
    expect(
      el.querySelector('[data-slot="resource-new-value"]')?.className,
    ).not.toContain('font-semibold');
  });

  it("words only the lines a change's line vocabulary names", () => {
    const { el } = renderCard('save_settings', {
      ...settingsInput,
      changes: [
        {
          label: 'Run configuration: Nightly',
          was: 'Approval: ask\nBranch: acceptEdits',
          becomes: 'Approval: acceptEdits\nBranch: acceptEdits',
          tag: 'changed',
          lineVocabulary: { Approval: 'approval' },
        },
      ],
    });
    const text = el.querySelector('[data-tag="changed"]')?.textContent ?? '';
    expect(text).toContain('Approval: accept edits');
    expect(text).toContain('Branch: acceptEdits');
  });

  it('words a create row by its vocabulary, and leaves an unknown value as it is', () => {
    const { el } = renderCard('save_project', {
      ...createInput,
      rows: [
        { label: 'Approval mode', value: 'auto', vocabulary: 'approval' },
        { label: 'Autopilot intake', value: 'todo', vocabulary: 'taskStatus' },
        { label: 'Model', value: 'default', vocabulary: 'approval' },
      ],
    });
    expect(el.textContent).toContain('auto-approve');
    expect(el.textContent).toContain('To do');
    expect(el.textContent).toContain('default');
  });

  it('words a commit marking change by its vocabulary', () => {
    const { el } = renderCard('save_settings', {
      ...settingsInput,
      changes: [
        {
          label: 'Commit marking',
          was: 'coauthor',
          becomes: 'author',
          tag: 'changed',
          vocabulary: 'commitAttribution',
        },
        {
          label: 'Commit marking before',
          was: 'off',
          becomes: 'unheard-of',
          tag: 'changed',
          vocabulary: 'commitAttribution',
        },
      ],
    });
    const text = el.querySelector('[data-tag="changed"]')?.textContent ?? '';
    expect(text).toContain('Co-author');
    expect(text).toContain('Author');
    expect(text).not.toContain('coauthor');
    expect(el.textContent).toContain('unheard-of');
  });

  it('draws what a delete has none of as a line with no tag', () => {
    const { el } = renderCard('delete_project', {
      ...deleteInput,
      consequences: [
        { kind: 'kept', label: 'Folder', detail: '~/code/atlas' },
        { kind: 'none', label: 'No board cards or label instructions' },
      ],
    });
    const none = el.querySelector('[data-kind="none"]');
    expect(none?.textContent).toBe('No board cards or label instructions');
    expect(el.querySelectorAll('[data-kind="deleted"]')).toHaveLength(0);
  });

  it('draws an import card with its path, its members and the members that run unasked', () => {
    const { el } = renderCard('import_team', importInput);
    expect(el.textContent).toContain('claude wants to import team Dev Team');
    expect(el.textContent).toContain('/Users/me/dev-team.team.yaml');
    expect(el.textContent).toContain('Dmitri');
    expect(el.textContent).toContain('Runs without asking');
    expect(el.querySelector('[data-runs-unasked="yes"]')).not.toBeNull();
  });

  it('names a member’s CLI by its published name, never by its wire id', () => {
    const el = render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <ApprovalCard
          toolName="import_team"
          input={importInput}
          requester="claude"
          verdict={null}
          requestId="req-1"
          onRespond={vi.fn()}
        />
      </AgentIdentityContext.Provider>,
    );
    const member = el.querySelector('[data-slot="resource-members"] li');
    expect(member?.textContent).toContain('Codex · gpt-5-codex');
    expect(member?.textContent).not.toContain('codex · gpt-5-codex');
  });

  it('names a member’s model as the CLI’s model menu does, once its list has answered', async () => {
    const agentsApi = withVocabulary({
      listAgentModels: vi.fn(async () => [
        { id: 'gpt-5-codex', label: 'GPT-5 Codex', source: 'cli' as const },
      ]),
    } as never) as unknown as DaemonApis['agents'];
    const el = render(
      <AgentsApiContext.Provider value={agentsApi}>
        <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
          <ApprovalCard
            toolName="import_team"
            input={importInput}
            requester="claude"
            verdict={null}
            requestId="req-1"
            onRespond={vi.fn()}
          />
        </AgentIdentityContext.Provider>
      </AgentsApiContext.Provider>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const member = el.querySelector('[data-slot="resource-members"] li');
    expect(member?.textContent).toContain('Codex · GPT-5 Codex');
    expect(member?.textContent).not.toContain('gpt-5-codex');
  });

  it('names the model id a create row, a change and a run configuration line carry as the model menu does', async () => {
    const agentsApi = withVocabulary({
      listAgentModels: vi.fn(async ({ agent }: { agent: string }) =>
        agent === 'codex'
          ? [
              {
                id: 'gpt-5-codex',
                label: 'GPT-5 Codex',
                source: 'cli' as const,
              },
            ]
          : [
              {
                id: 'claude-opus-5-5',
                label: 'Opus 5.5',
                source: 'cli' as const,
              },
            ],
      ),
    } as never) as unknown as DaemonApis['agents'];
    const inProvider = (toolName: string, input: unknown) =>
      render(
        <AgentsApiContext.Provider value={agentsApi}>
          <ApprovalCard
            toolName={toolName}
            input={input}
            requester="claude"
            verdict={null}
            requestId="req-1"
            onRespond={vi.fn()}
          />
        </AgentsApiContext.Provider>,
      );
    const create = inProvider('save_project', {
      ...createInput,
      rows: [
        ...createInput.rows,
        { label: 'Model', value: 'gpt-5-codex', modelAgent: 'codex' },
      ],
    });
    const change = inProvider('save_project', {
      ...changeInput,
      changes: [
        {
          label: 'Model',
          was: 'claude-opus-5-5',
          becomes: 'gpt-5-codex',
          tag: 'changed',
          modelAgents: { was: 'claude', becomes: 'codex' },
        },
      ],
    });
    const runConfig = inProvider('save_settings', {
      ...settingsInput,
      changes: [
        {
          label: 'Run configuration: Nightly',
          was: null,
          becomes: 'Name: Nightly\nModel: gpt-5-codex\nEffort: default',
          tag: 'added',
          modelAgents: { was: null, becomes: 'codex', line: 'Model' },
        },
      ],
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(create.textContent).toContain('GPT-5 Codex');
    expect(change.textContent).toContain('Opus 5.5');
    expect(change.textContent).toContain('GPT-5 Codex');
    expect(runConfig.textContent).toContain('Model: GPT-5 Codex');
    for (const el of [create, change, runConfig]) {
      expect(el.textContent).not.toContain('gpt-5-codex');
      expect(el.textContent).not.toContain('claude-opus-5-5');
    }
  });

  it('draws an export card with its replace notice', () => {
    const { el } = renderCard('export_team', exportInput);
    expect(el.textContent).toContain('claude wants to export team Dev Team');
    expect(
      el.querySelector('[data-slot="resource-notice"]')?.textContent,
    ).toContain('exporting replaces it');
  });

  it('answers a settings Apply with the apply verdict', () => {
    const { el, onRespond } = renderCard('save_settings', settingsInput);
    press(buttonNamed(el, 'Apply'));
    expect(onRespond).toHaveBeenCalledWith(true, 'apply');
  });
});

describe('a settled card', () => {
  it('folds a settled card to its summary; one press draws its body and verdict at the foot, with no receipt', () => {
    const { el } = renderCard('save_project', createInput, {
      verdict: true,
      verdictTime: null,
    });
    expect(el.querySelector('[data-slot="resource-change-body"]')).toBeNull();
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('You approved');
    pressFold(el);
    expect(
      el.querySelector('[data-slot="resource-change-body"]'),
    ).not.toBeNull();
    expect(el.querySelector('[data-slot="receipt"] button')).toBeNull();
    expect(verdictOf(el).dataset.outcome).toBe('yes');
    expect(verdictOf(el).textContent).toContain('You approved');
  });

  it('reads a declined delete as kept', () => {
    const { el } = renderCard('delete_project', deleteInput, {
      verdict: false,
    });
    expect(el.textContent).toContain('You kept');
  });

  it('says Not saved and the reason the daemon gave', () => {
    const { el } = renderCard('save_project', changeInput, {
      verdict: true,
      outcome: 'not-saved',
      answer: 'the project changed since claude read it',
    });
    expect(el.textContent).toContain('Not saved');
    expect(el.textContent).toContain(
      'the project changed since claude read it',
    );
  });

  it('says Deleted, never Saved, once an approved delete is written', () => {
    const { el } = renderCard('delete_project', deleteInput, {
      verdict: true,
      outcome: 'saved',
    });
    expect(
      el.querySelector('[data-slot="settled-card-summary"]')?.textContent,
    ).toContain('Deleted');
    openFold(el);
    expect(verdictOf(el).textContent).toContain('Deleted');
    expect(verdictOf(el).textContent).not.toContain('Saved');
  });

  it('says Not deleted, never Not saved, when an approved delete was refused', () => {
    const { el } = renderCard('delete_project', deleteInput, {
      verdict: true,
      outcome: 'not-saved',
      answer: 'the project changed since claude read it',
    });
    openFold(el);
    expect(verdictOf(el).textContent).toContain('Not deleted');
    expect(verdictOf(el).textContent).not.toContain('Not saved');
    expect(verdictOf(el).textContent).toContain(
      'the project changed since claude read it',
    );
  });

  it('says Not confirmed, never Not saved, when nobody confirmed the write', () => {
    const { el } = renderCard('save_settings', settingsInput, {
      verdict: true,
      outcome: 'not-confirmed',
      answer: 'the app did not confirm the change, so it may have been applied',
    });
    openFold(el);
    expect(verdictOf(el).dataset.outcome).toBe('no');
    expect(verdictOf(el).textContent).toContain('Not confirmed');
    expect(verdictOf(el).textContent).toContain('it may have been applied');
    expect(verdictOf(el).textContent).not.toContain('Not saved');
  });
});

describe('the phone and Mac-only settings', () => {
  it('replaces Apply with Waits for the Mac and keeps Decline', () => {
    remote.phone = true;
    const { el } = renderCard('save_settings', {
      ...settingsInput,
      settings: { ...settings, macOnly: ['sharing'] },
    });
    expect(el.textContent).toContain('Waits for the Mac');
    expect(buttonNamed(el, 'Apply')).toBeUndefined();
    expect(buttonNamed(el, 'Decline')).toBeDefined();
  });
});

function fakePort(): {
  port: SettingsApplyPort;
  sendCardReport: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  ack: (verdictAck: VerdictAck) => void;
} {
  const listeners = new Set<(verdictAck: VerdictAck) => void>();
  const off = vi.fn();
  const sendCardReport = vi.fn();
  const port: SettingsApplyPort = {
    onVerdictAck: (listener) => {
      listeners.add(listener);
      return () => {
        off();
        listeners.delete(listener);
      };
    },
    sendCardReport,
  };
  return {
    port,
    sendCardReport,
    off,
    ack: (verdictAck) => {
      for (const listener of [...listeners]) {
        listener(verdictAck);
      }
    },
  };
}

describe('applySettingsWhenAcked', () => {
  it('repaints this window in the theme it applied, past the preference it was painting', async () => {
    setThemePreference('dark');
    window.geniro = createPreloadStub({
      applySettingsChange: vi.fn(async (): Promise<SettingsChangeResult> => ({
        ok: true,
        revision: 'rev-2',
      })),
    });
    const { port, sendCardReport, ack } = fakePort();

    applySettingsWhenAcked(port, 'run-1', 'req-1', {
      patch: { theme: 'light' },
      expected: { theme: 'dark' },
      macOnly: [],
    });
    ack({ runId: 'run-1', requestId: 'req-1', status: 'applied' });
    await vi.waitFor(() => expect(sendCardReport).toHaveBeenCalled());

    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('writes the patch only after an applied ack, then reports the saved revision', async () => {
    const write = vi.fn(
      async (_change: SettingsChange): Promise<SettingsChangeResult> => ({
        ok: true,
        revision: 'rev-2',
      }),
    );
    window.geniro = createPreloadStub({ applySettingsChange: write });
    const { port, sendCardReport, ack } = fakePort();

    applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
    expect(write).not.toHaveBeenCalled();

    ack({ runId: 'run-1', requestId: 'req-1', status: 'applied' });
    await vi.waitFor(() =>
      expect(sendCardReport).toHaveBeenCalledWith({
        runId: 'run-1',
        requestId: 'req-1',
        outcome: 'saved',
        revision: 'rev-2',
      }),
    );
    expect(write).toHaveBeenCalledWith({
      patch: settings.patch,
      expected: settings.expected,
    });
  });

  it('writes nothing and reports nothing on an expired or invalid ack', async () => {
    const write = vi.fn(
      async (_change: SettingsChange): Promise<SettingsChangeResult> => ({
        ok: true,
        revision: 'rev-2',
      }),
    );
    window.geniro = createPreloadStub({ applySettingsChange: write });
    const { port, sendCardReport, ack } = fakePort();

    applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
    ack({ runId: 'run-1', requestId: 'req-1', status: 'expired' });
    await flush();
    expect(write).not.toHaveBeenCalled();
    expect(sendCardReport).not.toHaveBeenCalled();
  });

  it('reports not-saved with the message when the daemon-side revision moved', async () => {
    const write = vi.fn(
      async (_change: SettingsChange): Promise<SettingsChangeResult> => ({
        ok: false,
        reason: 'changed',
        message: 'Theme changed since the card was drawn',
      }),
    );
    window.geniro = createPreloadStub({ applySettingsChange: write });
    const { port, sendCardReport, ack } = fakePort();

    applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
    ack({ runId: 'run-1', requestId: 'req-1', status: 'applied' });
    await vi.waitFor(() =>
      expect(sendCardReport).toHaveBeenCalledWith({
        runId: 'run-1',
        requestId: 'req-1',
        outcome: 'not-saved',
        reason: 'Theme changed since the card was drawn',
      }),
    );
  });

  it('ignores an ack for another request', async () => {
    const write = vi.fn(
      async (_change: SettingsChange): Promise<SettingsChangeResult> => ({
        ok: true,
        revision: 'rev-2',
      }),
    );
    window.geniro = createPreloadStub({ applySettingsChange: write });
    const { port, ack } = fakePort();

    applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
    ack({ runId: 'run-1', requestId: 'req-2', status: 'applied' });
    await flush();
    expect(write).not.toHaveBeenCalled();
  });

  it('stops listening after 30 seconds without an ack', () => {
    vi.useFakeTimers();
    try {
      const write = vi.fn(
        async (_change: SettingsChange): Promise<SettingsChangeResult> => ({
          ok: true,
          revision: 'rev-2',
        }),
      );
      window.geniro = createPreloadStub({ applySettingsChange: write });
      const { port, off, ack } = fakePort();

      applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
      vi.advanceTimersByTime(30_000);
      expect(off).toHaveBeenCalledTimes(1);

      ack({ runId: 'run-1', requestId: 'req-1', status: 'applied' });
      expect(write).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('resourceHeaderOf', () => {
  it('names one MCP server moved into Geniro by its name', () => {
    expect(resourceHeaderOf('Agent', resourceCardOf(moveInput)!).title).toBe(
      'Agent wants to move MCP server linear into Geniro',
    );
  });

  it('names several MCP servers moved together by their count', () => {
    const card = resourceCardOf({
      ...moveInput,
      name: '2 MCP servers',
      rows: [
        { label: 'linear', value: 'stdio' },
        { label: 'sentry', value: 'http' },
      ],
    });
    expect(resourceHeaderOf('Agent', card!).title).toBe(
      'Agent wants to move 2 MCP servers into Geniro',
    );
  });

  it('keeps the title of a team import', () => {
    expect(resourceHeaderOf('Agent', resourceCardOf(importInput)!).title).toBe(
      'Agent wants to import team Dev Team',
    );
  });
});

describe('resourceWaitsForMac', () => {
  it('withholds a Mac-only card on a phone, and only there', () => {
    const card = resourceCardOf(moveInput);
    remote.phone = true;
    expect(resourceWaitsForMac(card)).toBe(true);
    remote.phone = false;
    expect(resourceWaitsForMac(card)).toBe(false);
  });

  it('leaves a card that is not Mac-only open on a phone', () => {
    remote.phone = true;
    expect(
      resourceWaitsForMac(resourceCardOf({ ...moveInput, macOnly: false })),
    ).toBe(false);
    expect(resourceWaitsForMac(null)).toBe(false);
  });

  it('withholds a settings card on a phone only when one of its fields is Mac-only', () => {
    const sharing = resourceCardOf({
      ...settingsInput,
      settings: { ...settings, macOnly: ['sharing'] },
    });
    remote.phone = true;
    expect(resourceWaitsForMac(sharing)).toBe(true);
    expect(resourceWaitsForMac(resourceCardOf(settingsInput))).toBe(false);
    remote.phone = false;
    expect(resourceWaitsForMac(sharing)).toBe(false);
  });
});

describe('settingsApplyOfRow', () => {
  it('reads the settings of a settings row and nothing of another row', () => {
    expect(
      settingsApplyOfRow({ toolName: 'save_settings', input: settingsInput }),
    ).toEqual(settings);
    expect(
      settingsApplyOfRow({ toolName: 'save_project', input: createInput }),
    ).toBeNull();
    expect(
      settingsApplyOfRow({
        toolName: 'save_settings',
        input: { resource: 'settings' },
      }),
    ).toBeNull();
  });
});

describe('the card header and rows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws the glyph of its resource and action in the header', () => {
    const { el } = renderCard('save_project', createInput);
    expect(el.querySelector('svg.lucide-folder-plus')).not.toBeNull();
  });

  it('draws a folder path whole in the monospace face', () => {
    const folder = '/Users/sergey/code/atlas';
    const { el } = renderCard('save_project', {
      ...createInput,
      rows: [{ label: 'Default folder', value: folder, path: true }],
    });
    const value = [...el.querySelectorAll('dd')].find(
      (dd) => dd.textContent === folder,
    );
    expect(value?.querySelector('.type-mono')?.textContent).toBe(folder);
  });

  it('folds a long create-row value with Show more instead of cutting it', () => {
    const long = 'Answer in one short line and cite the failing file. '.repeat(
      12,
    );
    const { el } = renderCard('save_label_instructions', {
      ...createInput,
      resource: 'label_instructions',
      rows: [{ label: 'Instructions', value: long }],
    });
    const value = [...el.querySelectorAll('dd')].find((dd) =>
      dd.textContent?.includes('cite the failing file'),
    );
    expect(value?.querySelector('[data-slot="resource-value"]')).not.toBeNull();
    expect(value?.textContent).toContain(long.trim());
  });

  it('reads a long value whole through Show more', () => {
    // A clamped box reports its clamped height; the whole text shows only
    // once the clamp is lifted for the reading.
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.style.display === 'block' ? 200 : 40;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    const { el } = renderCard('save_project', {
      ...changeInput,
      changes: [
        {
          label: 'Default agent or team',
          was: null,
          becomes: 'x'.repeat(400),
          tag: 'added',
        },
      ],
    });
    expect(buttonNamed(el, 'Show more')).toBeDefined();
  });
});

describe('where a settings card is applied', () => {
  it('says on the waiting card that this window applies it', () => {
    const { el } = renderCard('save_settings', settingsInput);
    expect(
      el.querySelector('[data-slot="resource-applied-here"]')?.textContent,
    ).toBe('Applied by this window.');
  });

  it('draws no such line on a waiting card that is not about settings', () => {
    const { el } = renderCard('save_project', createInput);
    expect(el.querySelector('[data-slot="resource-applied-here"]')).toBeNull();
  });
});

describe('a settings card this window applied', () => {
  it('says so under the settled card', async () => {
    window.geniro = createPreloadStub({
      applySettingsChange: vi.fn(async (): Promise<SettingsChangeResult> => ({
        ok: true,
        revision: 'rev-3',
      })),
    });
    const { port, sendCardReport, ack } = fakePort();
    applySettingsWhenAcked(port, 'run-9', 'req-9', settings);
    ack({ runId: 'run-9', requestId: 'req-9', status: 'applied' });
    await vi.waitFor(() => expect(sendCardReport).toHaveBeenCalled());

    const { el } = renderCard('save_settings', settingsInput, {
      requestId: 'req-9',
      verdict: true,
      verdictTime: null,
    });
    openFold(el);
    expect(el.textContent).toContain('Applied by this window.');
  });

  it('does not say so for a card another window applied', () => {
    const { el } = renderCard('save_settings', settingsInput, {
      requestId: 'req-other',
      verdict: true,
      verdictTime: null,
    });
    expect(el.textContent).not.toContain('Applied by this window.');
  });
});
