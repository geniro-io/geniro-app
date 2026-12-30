import { describe, expect, it } from 'vitest';

import { configDirToken } from '../../teams/utils/config-dir-redaction';
import {
  type AppSettingsValues,
  RunConfigSchema,
  type SettingsPatchInput,
} from '../app-settings.types';
import {
  planSettingsChange,
  settingsCardOf,
} from './app-settings-change.utils';
import { agentSettingsView, configDirsOf } from './app-settings-tokens';

const base: AppSettingsValues = {
  runConfigs: [
    {
      id: 'run-1',
      name: 'Atlas',
      cwd: '/work/atlas',
      branch: null,
      target: 'claude',
      model: null,
      effort: null,
      contextWindow: null,
      modelParameters: {},
      approval: 'ask',
      configDir: '/profiles/work',
      projectId: null,
    },
  ],
  fastActions: [{ id: 'fa-1', name: 'Review', description: 'Review the diff' }],
  configProfiles: [
    {
      id: 'cp-1',
      name: 'Work',
      agent: 'claude',
      dir: '/profiles/work',
      color: 'blue',
    },
    {
      id: 'cp-2',
      name: 'Home',
      agent: 'claude',
      dir: '/profiles/home',
      color: 'teal',
    },
  ],
  customInstructions: '',
  replyLanguage: '',
  theme: 'system',
  commandCenterInstructions: '',
  memory: { enabled: true, agentWrites: 'active', nativeMemoryOff: false },
  knowledge: { enabled: true, agentWrites: 'direct' },
  lessons: { mode: 'off', reflector: null, checker: null },
  semanticSearch: {
    enabled: false,
    sources: { memory: true, knowledge: true, chats: true },
    chatWindowDays: null,
  },
  commitAttribution: {
    mode: 'coauthor',
    nameTemplate: '{name} ({team})',
    addressTemplate: '{member}.{team}@agents.geniro.invalid',
    agentTrailer: false,
  },
  keptSessionIdleMinutes: 60,
  keptSessionLimit: null,
  agentsAtOnce: null,
};

const dirs = configDirsOf(base);
/** Longer than any clamp a card could have cut to. */
const long = 'Keep the answer short and cite the file. '.repeat(10);

function cardOf(
  patch: SettingsPatchInput,
  projects: ReadonlyMap<string, string> = new Map(),
) {
  const planned = planSettingsChange(base, patch, dirs, projects);
  if (!planned.ok) {
    throw new Error(planned.message);
  }
  return settingsCardOf('rev-1', base, planned).input;
}

describe('planSettingsChange', () => {
  it('plans only the field that changed, and the card patches and expects just that field', () => {
    const planned = planSettingsChange(base, { theme: 'dark' }, dirs);
    expect(planned).toMatchObject({ ok: true, changed: ['theme'] });
    if (!planned.ok) {
      return;
    }
    const { input, plan } = settingsCardOf('rev-1', base, planned);
    expect(input.settings).toEqual({
      patch: { theme: 'dark' },
      expected: { theme: 'system' },
      macOnly: [],
    });
    expect(plan).toEqual({
      revision: 'rev-1',
      patch: { theme: 'dark' },
      expected: { theme: 'system' },
    });
    expect(input.primary).toBe('Apply');
  });

  it('changes commit marking field by field, its mode in its vocabulary, and warns before the author mode', () => {
    const input = cardOf({ commitAttribution: { mode: 'author' } });

    expect(input.changes).toEqual([
      {
        label: 'Commit marking',
        was: 'coauthor',
        becomes: 'author',
        tag: 'changed',
        vocabulary: 'commitAttribution',
      },
    ]);
    expect(input.settings?.patch).toEqual({
      commitAttribution: { ...base.commitAttribution, mode: 'author' },
    });
    expect(input.notices?.join(' ')).toContain('DCO');
    expect(
      planSettingsChange(
        base,
        { commitAttribution: { nameTemplate: 'bad\u0007name' } },
        dirs,
      ),
    ).toMatchObject({ ok: false, code: 'INVALID_SETTINGS' });
  });

  it('names a run configuration by its profile name and never shows the folder path of the profile', () => {
    const input = cardOf({
      runConfigs: {
        update: [{ id: 'run-1', configDir: configDirToken('/profiles/home') }],
      },
    });

    expect(input.changes).toEqual([
      {
        label: 'Saved setup: Atlas',
        was: 'Account: Work',
        becomes: 'Account: Home',
        tag: 'changed',
        lineVocabulary: { Approval: 'approval' },
      },
    ]);
    const patch = input.settings?.patch as {
      runConfigs: { configDir: string }[];
    };
    expect(patch.runConfigs[0]?.configDir).toBe('/profiles/home');
    expect(JSON.stringify(input.changes)).not.toContain('/profiles/');
  });

  it('writes a switch as on or off, and a stored choice with its vocabulary', () => {
    expect(
      cardOf({ memory: { enabled: false, agentWrites: 'pending' } }).changes,
    ).toEqual([
      { label: 'Memory', was: 'on', becomes: 'off', tag: 'changed' },
      {
        label: 'Memory writes',
        was: 'active',
        becomes: 'pending',
        tag: 'changed',
        vocabulary: 'memoryWrites',
      },
    ]);
    expect(cardOf({ lessons: { mode: 'auto' } }).changes).toEqual([
      {
        label: 'Lessons',
        was: 'off',
        becomes: 'auto',
        tag: 'changed',
        vocabulary: 'lessonsMode',
      },
    ]);
  });

  it('refuses a token that names no profile of the settings, with no card', () => {
    expect(
      planSettingsChange(
        base,
        {
          runConfigs: {
            update: [{ id: 'run-1', configDir: '<set:deadbeef>' }],
          },
        },
        dirs,
      ),
    ).toMatchObject({ ok: false, code: 'CONFIG_DIR_UNKNOWN' });
  });

  it('takes run configurations for a saved agent or the project’s own worker, with a prompt an empty one removes', () => {
    const patched = (current: AppSettingsValues, patch: SettingsPatchInput) => {
      const planned = planSettingsChange(current, patch, dirs);
      if (!planned.ok) {
        throw new Error(planned.message);
      }
      return settingsCardOf('rev-1', current, planned).input.settings!.patch
        .runConfigs as AppSettingsValues['runConfigs'];
    };
    const added = patched(base, {
      runConfigs: {
        add: [
          {
            name: 'Scout',
            cwd: '/work/atlas',
            target: 'agent:scout',
            prompt: 'Look around',
          },
          { name: 'Usual', cwd: '/work/atlas', target: 'project' },
        ],
      },
    });

    expect(added.map((config) => RunConfigSchema.parse(config))).toMatchObject([
      {},
      { target: 'agent:scout', prompt: 'Look around' },
      { target: 'project' },
    ]);
    const emptied = patched(
      { ...base, runConfigs: added },
      { runConfigs: { update: [{ id: added[1]!.id, prompt: '' }] } },
    );
    expect(emptied[1]).not.toHaveProperty('prompt');
    expect(RunConfigSchema.safeParse(emptied[1]).success).toBe(true);
  });

  it('refuses a change that leaves every value as it is', () => {
    expect(planSettingsChange(base, { theme: 'system' }, dirs)).toMatchObject({
      ok: false,
      code: 'NOTHING_CHANGED',
    });
  });

  it('writes a changed fast action in full, never cut', () => {
    expect(
      cardOf({ fastActions: { update: [{ id: 'fa-1', description: long }] } })
        .changes,
    ).toEqual([
      {
        label: 'Saved prompt: Review',
        was: 'Description: Review the diff',
        becomes: `Description: ${long}`,
        tag: 'changed',
      },
    ]);
  });

  it('writes an added fast action out in full, and refuses to remove an id that is not there', () => {
    expect(
      cardOf({
        fastActions: { add: [{ name: 'Ship', description: 'Open the PR' }] },
      }).changes,
    ).toEqual([
      {
        label: 'Saved prompt: Ship',
        was: null,
        becomes: 'Name: Ship\nDescription: Open the PR',
        tag: 'added',
      },
    ]);
    expect(
      planSettingsChange(base, { fastActions: { remove: ['nope'] } }, dirs),
    ).toMatchObject({ ok: false, code: 'UNKNOWN_ITEM' });
  });

  it('names a removed run configuration as removed', () => {
    expect(cardOf({ runConfigs: { remove: ['run-1'] } }).changes).toEqual([
      {
        label: 'Saved setup: Atlas',
        was: 'Atlas',
        becomes: null,
        tag: 'removed',
      },
    ]);
  });

  it('shows the model a run configuration changes to, beside the one it had, naming the agent whose model list names it', () => {
    expect(
      cardOf({ runConfigs: { update: [{ id: 'run-1', model: 'sonnet-x' }] } })
        .changes,
    ).toEqual([
      {
        label: 'Saved setup: Atlas',
        was: 'Model: default',
        becomes: 'Model: sonnet-x',
        tag: 'changed',
        lineVocabulary: { Approval: 'approval' },
        modelAgents: { was: null, becomes: 'claude', line: 'Model' },
      },
    ]);
  });

  it('names the agent of an added run configuration’s model, and none for a team’s', () => {
    const added = (target: string) =>
      cardOf({
        runConfigs: {
          add: [
            {
              name: 'Nightly',
              cwd: '/work/nightly',
              target,
              model: 'gpt-x',
            },
          ],
        },
      }).changes?.[0];

    expect(added('codex')).toMatchObject({
      modelAgents: { was: null, becomes: 'codex', line: 'Model' },
    });
    expect(added('team:crew')).not.toHaveProperty('modelAgents');
  });

  it("shows a run configuration's project by its name", () => {
    expect(
      cardOf(
        { runConfigs: { update: [{ id: 'run-1', projectId: 'proj-1' }] } },
        new Map([['proj-1', 'Atlas project']]),
      ).changes?.[0],
    ).toMatchObject({
      was: 'Project: —',
      becomes: 'Project: Atlas project',
      tag: 'changed',
    });
  });

  it('writes an added run configuration out in full, and warns that it runs without asking', () => {
    const input = cardOf({
      runConfigs: {
        add: [
          {
            name: 'Nightly',
            cwd: '/work/nightly',
            target: 'claude',
            configDir: configDirToken('/profiles/home'),
            approval: 'auto',
          },
        ],
      },
    });

    expect(input.changes?.[0]).toMatchObject({
      label: 'Saved setup: Nightly',
      was: null,
      tag: 'added',
    });
    expect(input.changes?.[0]?.becomes).toContain('Approval: auto');
    expect(input.changes?.[0]?.becomes).toContain('Account: Home');
    expect(input.notices).toEqual([
      'Nightly runs without asking',
      'Nightly runs under another account',
    ]);
  });

  it('does not warn about an added run configuration on autoReview, which can still ask', () => {
    const input = cardOf({
      runConfigs: {
        add: [
          {
            name: 'Reviewed',
            cwd: '/work/reviewed',
            target: 'grok',
            approval: 'autoReview',
          },
        ],
      },
    });

    expect(input.notices ?? []).toEqual([]);
  });

  it('plans the limit of agents working at once, and refuses one below a single agent', () => {
    expect(planSettingsChange(base, { agentsAtOnce: 2 }, dirs)).toMatchObject({
      ok: true,
      changed: ['agentsAtOnce'],
    });
    expect(planSettingsChange(base, { agentsAtOnce: 0 }, dirs)).toMatchObject({
      ok: false,
      code: 'INVALID_SETTINGS',
    });
  });

  it('refuses a value the settings schema does not hold, before any card', () => {
    expect(
      planSettingsChange(base, { keptSessionIdleMinutes: 999 }, dirs),
    ).toMatchObject({ ok: false, code: 'INVALID_SETTINGS' });
  });

  it('names lessons as a Mac-only change and warns when reflections turn on by themselves', () => {
    const input = cardOf({ lessons: { mode: 'auto' } });

    expect(input.settings?.macOnly).toEqual(['lessons']);
    expect(input.notices).toEqual([
      'Reflections run by themselves when a thread is archived, and each one spends agent time.',
    ]);
  });

  it('turns search by meaning on as a Mac-only change, and warns that its model downloads', () => {
    const input = cardOf({ semanticSearch: { enabled: true } });

    expect(input.settings?.macOnly).toEqual(['semanticSearch']);
    expect(input.settings?.patch).toMatchObject({
      semanticSearch: { enabled: true },
    });
    expect(input.changes).toEqual([
      { label: 'Search by meaning', was: 'off', becomes: 'on', tag: 'changed' },
    ]);
    expect(input.notices).toEqual([
      'Search by meaning downloads its search model on this Mac when it is switched on.',
    ]);
  });
});

describe('CLI profiles on the card', () => {
  it('writes an added profile with its name and its folder', () => {
    expect(
      cardOf({
        configProfiles: {
          add: [
            {
              name: 'Scratch',
              agent: 'claude',
              dir: '/profiles/scratch',
              color: 'teal',
            },
          ],
        },
      }).changes,
    ).toEqual([
      {
        label: 'Account: Scratch',
        was: null,
        becomes:
          'Name: Scratch\nAgent: claude\nColour: teal\nFolder: /profiles/scratch',
        tag: 'added',
      },
    ]);
  });

  it('names a renamed profile by its old and new name', () => {
    expect(
      cardOf({
        configProfiles: { update: [{ id: 'cp-2', name: 'Household' }] },
      }).changes,
    ).toEqual([
      {
        label: 'Account: Household',
        was: 'Name: Home',
        becomes: 'Name: Household',
        tag: 'changed',
      },
    ]);
  });

  it('names a removed profile by its name alone', () => {
    expect(cardOf({ configProfiles: { remove: ['cp-2'] } }).changes).toEqual([
      {
        label: 'Account: Home',
        was: 'Home',
        becomes: null,
        tag: 'removed',
      },
    ]);
  });

  it('shows both folders of a profile whose folder moves, since Apply writes it', () => {
    const input = cardOf({
      configProfiles: { update: [{ id: 'cp-2', dir: '/profiles/elsewhere' }] },
    });

    expect(input.changes).toEqual([
      {
        label: 'Account: Home',
        was: 'Folder: /profiles/home',
        becomes: 'Folder: /profiles/elsewhere',
        tag: 'changed',
      },
    ]);
  });

  it('tells apart two profiles that share a name, so a switch between them still draws a row', () => {
    const shared: AppSettingsValues = {
      ...base,
      configProfiles: base.configProfiles.map((profile) => ({
        ...profile,
        name: 'Work',
      })),
    };
    const planned = planSettingsChange(
      shared,
      {
        runConfigs: {
          update: [
            { id: 'run-1', configDir: configDirToken('/profiles/home') },
          ],
        },
      },
      configDirsOf(shared),
    );
    if (!planned.ok) {
      throw new Error(planned.message);
    }

    expect(settingsCardOf('rev-1', shared, planned).input.changes).toEqual([
      {
        label: 'Saved setup: Atlas',
        was: 'Account: Work (/profiles/work)',
        becomes: 'Account: Work (/profiles/home)',
        tag: 'changed',
        lineVocabulary: { Approval: 'approval' },
      },
    ]);
  });
});

describe('agent view of the settings', () => {
  it('shows every profile folder as a token and never as a path', () => {
    const view = agentSettingsView(base, ['runConfigs', 'configProfiles']);
    const json = JSON.stringify(view);
    expect(json).not.toContain('/profiles/');
    expect(json).toContain(configDirToken('/profiles/work'));
    expect(json).toContain(configDirToken('/profiles/home'));
  });
});
