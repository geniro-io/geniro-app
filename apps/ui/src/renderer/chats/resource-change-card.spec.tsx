// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  SettingsChange,
  SettingsChangeResult,
} from '../../shared/contracts';
import { KNOWLEDGE_ARCHIVE_INPUT } from '../__fixtures__/knowledge-step';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountIntoDocument } from '../__tests__/mount-into-document';
import { openFold, settledLineOf, verdictOf } from '../__tests__/receipt';
import type { VerdictAck } from '../daemon-client';
import { setThemePreference } from '../theme/apply-theme';
import { ApprovalCard } from './approval-card';
import {
  applySettingsWhenAcked,
  CardClosedError,
  resourceCardOf,
  type ResourceCardSettingsApply,
  resourceHeaderOf,
  resourceVerbOf,
  resourceWaitsForMac,
  settingsApplyOfRow,
  type SettingsApplyPort,
} from './resource-change-card';
import { SavedAgentsContext } from './run-agents-context';

const remote = vi.hoisted(() => ({ phone: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  isGuestDevice: () => remote.phone,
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

  it('reads what a knowledge step says, and draws one it cannot read as the plain card', () => {
    const { knowledge } = KNOWLEDGE_ARCHIVE_INPUT;
    const card = resourceCardOf(KNOWLEDGE_ARCHIVE_INPUT);

    expect(card?.knowledge).toMatchObject({
      step: 'archive',
      reason: knowledge.reason,
      replacedBy: { kind: 'path', name: 'docs/RELEASE.md' },
      lost: knowledge.lost,
    });
    expect(resourceHeaderOf('Crew', card!).title).toBe(
      'Crew wants to archive a document',
    );
    expect(
      resourceCardOf({
        ...KNOWLEDGE_ARCHIVE_INPUT,
        knowledge: { ...knowledge, documents: [] },
      })?.knowledge,
    ).toBeNull();
  });

  it('says what became of a knowledge step: done only once it was written', () => {
    const card = resourceCardOf(KNOWLEDGE_ARCHIVE_INPUT)!;

    expect(resourceVerbOf(card, true, true)).toBe('You archived');
    expect(resourceVerbOf(card, true, false)).toBe('You approved');
    expect(resourceVerbOf(card, false)).toBe('You kept');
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
  it('draws an import card with its path, its members and the members that run unasked', () => {
    const { el } = renderCard('import_team', importInput);
    expect(el.textContent).toContain('claude wants to import team Dev Team');
    expect(el.textContent).toContain('/Users/me/dev-team.team.yaml');
    expect(el.textContent).toContain('Dmitri');
    expect(el.textContent).toContain('Runs without asking');
    expect(el.querySelector('[data-runs-unasked="yes"]')).not.toBeNull();
  });

  it('answers a settings Apply with the apply verdict', () => {
    const { el, onRespond } = renderCard('save_settings', settingsInput);
    press(buttonNamed(el, 'Apply'));
    expect(onRespond).toHaveBeenCalledWith(true, 'apply');
  });
});

describe('a settled card', () => {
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
    expect(settledLineOf(el)).toContain('Deleted');
    // The line also names what was deleted, not only how it went.
    expect(settledLineOf(el)).toContain('wants to delete');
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
    // A refusal is never cut: the line reads it whole, the title gives way.
    const verb = el.querySelector('[data-slot="receipt-verb"]')!;
    expect(verb.getAttribute('data-whole')).toBe('true');
    expect(verb.textContent).toContain(
      'the project changed since claude read it',
    );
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
  sendVerdict: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  ack: (verdictAck: VerdictAck) => void;
} {
  const listeners = new Set<(verdictAck: VerdictAck) => void>();
  const off = vi.fn();
  const sendCardReport = vi.fn();
  const sendVerdict = vi.fn(() => true);
  const port: SettingsApplyPort = {
    onVerdictAck: (listener) => {
      listeners.add(listener);
      return () => {
        off();
        listeners.delete(listener);
      };
    },
    sendCardReport,
    sendVerdict,
  };
  return {
    port,
    sendCardReport,
    sendVerdict,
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

    void applySettingsWhenAcked(port, 'run-1', 'req-1', {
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

    void applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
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

    const applied = applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
    ack({ runId: 'run-1', requestId: 'req-1', status: 'expired' });
    await expect(applied).rejects.toBeInstanceOf(CardClosedError);
    const retried = applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
    ack({ runId: 'run-1', requestId: 'req-1', status: 'invalid' });
    await expect(retried).rejects.toThrow('did not take this answer');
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

    void applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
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

  it('says the connection is down instead of sending a press for later', async () => {
    const { port, sendVerdict, off } = fakePort();
    sendVerdict.mockReturnValue(false);

    await expect(
      applySettingsWhenAcked(port, 'run-1', 'req-1', settings),
    ).rejects.toThrow('Geniro is not connected');
    expect(off).toHaveBeenCalledTimes(1);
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

    void applySettingsWhenAcked(port, 'run-1', 'req-1', settings);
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

      void applySettingsWhenAcked(port, 'run-1', 'req-1', settings).catch(
        () => undefined,
      );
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

describe('a settings card this window applied', () => {
  it('says so under the settled card', async () => {
    window.geniro = createPreloadStub({
      applySettingsChange: vi.fn(async (): Promise<SettingsChangeResult> => ({
        ok: true,
        revision: 'rev-3',
      })),
    });
    const { port, sendCardReport, ack } = fakePort();
    void applySettingsWhenAcked(port, 'run-9', 'req-9', settings);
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

describe('a save_agent card', () => {
  const input = {
    resource: 'agent',
    action: 'create',
    name: 'Grace',
    summary: 'Create agent Grace',
    primary: 'Create agent',
    rows: [
      { label: 'Name', value: 'Grace' },
      { label: 'Role', value: 'Reviews changes' },
      { label: 'CLI', value: 'claude' },
    ],
  };

  it('opens the agent it saved', async () => {
    const onOpenAgent = vi.fn();
    const el = await render(
      <SavedAgentsContext
        value={[
          {
            id: 'grace',
            hash: 'h',
            projectId: null,
            basedOn: null,
            insteadOf: null,
            callable: true,
            agent: { name: 'Grace', agent: 'claude', approval: 'ask' },
            changes: null,
            settingsAsleep: false,
            location: null,
          },
        ]}>
        <ApprovalCard
          toolName="save_agent"
          input={input}
          verdict={true}
          outcome="saved"
          requestId="r1"
          onRespond={vi.fn()}
          onOpenAgent={onOpenAgent}
        />
      </SavedAgentsContext>,
    );
    openFold(el);
    const open = [...el.querySelectorAll('button')].find(
      (button) => button.textContent === 'Open agent',
    );

    act(() => {
      open!.click();
    });

    expect(onOpenAgent).toHaveBeenCalledWith('grace');
  });
});
