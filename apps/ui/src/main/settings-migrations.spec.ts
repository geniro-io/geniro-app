import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => mocks.userData) },
}));

import { readSettings, writeSettings } from './settings';
import {
  migrateSettingsFile,
  SETTINGS_BACKUPS_DIR,
  SETTINGS_VERSION,
  type SettingsMigration,
  withPendingMigrations,
} from './settings-migrations';

const NOW = new Date('2026-11-01T10:20:30.000Z');

const renamesInstructions: SettingsMigration = {
  version: 1,
  id: 'settings-0001-rename-instructions',
  migrate: ({ legacyInstructions, ...rest }) => ({
    ...rest,
    customInstructions: legacyInstructions,
  }),
};

const addsLanguage: SettingsMigration = {
  version: 2,
  id: 'settings-0002-language',
  migrate: (raw) => ({ ...raw, replyLanguage: 'Russian' }),
};

beforeEach(() => {
  mocks.userData = mkdtempSync(join(tmpdir(), 'geniro-settings-migrations-'));
});

afterEach(() => {
  rmSync(mocks.userData, { recursive: true, force: true });
});

const settingsPath = (): string => join(mocks.userData, 'settings.json');

function writeRaw(text: string): void {
  writeFileSync(settingsPath(), text, 'utf8');
}

function readRaw(): Record<string, unknown> {
  return JSON.parse(readFileSync(settingsPath(), 'utf8')) as Record<
    string,
    unknown
  >;
}

describe('migrateSettingsFile', () => {
  it('migrates raw settings before salvage and backs the file up', () => {
    const original = JSON.stringify({
      onboardingComplete: true,
      legacyInstructions: 'Be brief.',
    });
    writeRaw(original);

    const result = migrateSettingsFile(
      mocks.userData,
      [renamesInstructions],
      NOW,
    );

    expect(result).toEqual({
      from: 0,
      to: 1,
      backup: join(
        mocks.userData,
        SETTINGS_BACKUPS_DIR,
        'settings-0001-rename-instructions-2026-11-01T10-20-30.000Z',
        'settings.json',
      ),
    });
    expect(readFileSync(result?.backup ?? '', 'utf8')).toBe(original);
    expect(readRaw()).toEqual({
      onboardingComplete: true,
      customInstructions: 'Be brief.',
      settingsVersion: 1,
    });
    const settings = readSettings();
    expect(settings.customInstructions).toBe('Be brief.');
    expect(settings.settingsVersion).toBe(1);
  });

  it('applies only the steps above the stored version', () => {
    writeRaw(JSON.stringify({ settingsVersion: 1, replyLanguage: '' }));

    const result = migrateSettingsFile(
      mocks.userData,
      [renamesInstructions, addsLanguage],
      NOW,
    );

    expect(result?.from).toBe(1);
    expect(readRaw()).toEqual({ settingsVersion: 2, replyLanguage: 'Russian' });
  });

  it('leaves a current file, a missing file and an unreadable file alone', () => {
    expect(
      migrateSettingsFile(mocks.userData, [renamesInstructions], NOW),
    ).toBeNull();
    expect(existsSync(settingsPath())).toBe(false);

    writeRaw('{"settingsVersion": 1, "legacyInstructions": "kept"}');
    expect(
      migrateSettingsFile(mocks.userData, [renamesInstructions], NOW),
    ).toBeNull();
    expect(readRaw()).toEqual({
      settingsVersion: 1,
      legacyInstructions: 'kept',
    });

    writeRaw('{ not json');
    expect(
      migrateSettingsFile(mocks.userData, [renamesInstructions], NOW),
    ).toBeNull();
    expect(readFileSync(settingsPath(), 'utf8')).toBe('{ not json');
    expect(existsSync(join(mocks.userData, SETTINGS_BACKUPS_DIR))).toBe(false);
  });

  it('never steps a file written by a newer build back', () => {
    writeRaw(JSON.stringify({ settingsVersion: 7 }));

    expect(
      migrateSettingsFile(mocks.userData, [renamesInstructions], NOW),
    ).toBeNull();
    expect(readSettings().settingsVersion).toBe(7);
  });

  it('refuses a registry whose versions do not increase', () => {
    writeRaw('{}');

    expect(() =>
      migrateSettingsFile(
        mocks.userData,
        [addsLanguage, renamesInstructions],
        NOW,
      ),
    ).toThrow(/not above 2/);
    expect(readdirSync(mocks.userData)).toEqual(['settings.json']);
  });
});

describe('settings-0001-team-targets', () => {
  const runConfig = (id: string, target: string) => ({
    id,
    name: id,
    cwd: '/tmp/project',
    branch: null,
    target,
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: {},
    approval: null,
    configDir: null,
  });

  it('rewrites wf:<slug> to team:<slug> in runConfigs and lastChatTarget', () => {
    writeRaw(
      JSON.stringify({
        lastChatTarget: 'wf:dev-team',
        runConfigs: [
          runConfig('a', 'wf:review-team'),
          runConfig('b', 'claude'),
          runConfig('c', 'team:already'),
        ],
      }),
    );

    migrateSettingsFile(mocks.userData, undefined, NOW);

    const raw = readRaw();
    expect(raw.settingsVersion).toBe(SETTINGS_VERSION);
    expect(raw.lastChatTarget).toBe('team:dev-team');
    expect(
      (raw.runConfigs as { target: string }[]).map((config) => config.target),
    ).toEqual(['team:review-team', 'claude', 'team:already']);
    const settings = readSettings();
    expect(settings.lastChatTarget).toBe('team:dev-team');
    expect(settings.runConfigs.map((config) => config.target)).toEqual([
      'team:review-team',
      'claude',
      'team:already',
    ]);
  });

  it('reads a file a launch left unmigrated in the new shape, and a write keeps every saved configuration', () => {
    writeRaw(
      JSON.stringify({
        lastChatTarget: 'wf:dev-team',
        runConfigs: [runConfig('a', 'wf:review-team'), runConfig('b', 'codex')],
      }),
    );

    const settings = readSettings();
    expect(settings.lastChatTarget).toBe('team:dev-team');
    expect(settings.runConfigs.map((config) => config.id)).toEqual(['a', 'b']);

    writeSettings({ ...settings, theme: 'dark' }, new Set(['theme']));

    const raw = readRaw();
    expect(raw.settingsVersion).toBeUndefined();
    expect(
      (raw.runConfigs as { target: string }[]).map((config) => config.target),
    ).toEqual(['wf:review-team', 'codex']);
    expect(readSettings().runConfigs.map((config) => config.id)).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('settings-0002-onboarding-step-ids', () => {
  const progress = (step: unknown) => ({
    step,
    agent: 'claude',
    route: 'team',
    teamMethod: 'graph',
    brief: 'Draft the spec',
  });

  it.each([
    [0, 'agents'],
    [1, 'agents'],
    [2, 'agents'],
    [3, 'start'],
  ])(
    'opens the numbered step %i at %s, keeping the other fields',
    (number, name) => {
      writeRaw(
        JSON.stringify({
          settingsVersion: 1,
          onboardingProgress: progress(number),
        }),
      );

      const result = migrateSettingsFile(mocks.userData, undefined, NOW);

      expect(result?.to).toBe(SETTINGS_VERSION);
      expect(readRaw().onboardingProgress).toEqual(progress(name));
    },
  );

  it.each([
    ['a step already named', progress('agents')],
    ['a null progress', null],
  ])('leaves %s as it is', (_label, saved) => {
    writeRaw(JSON.stringify({ settingsVersion: 1, onboardingProgress: saved }));

    const result = migrateSettingsFile(mocks.userData, undefined, NOW);

    expect(result?.to).toBe(SETTINGS_VERSION);
    expect(readRaw().onboardingProgress).toEqual(saved);
  });

  it('gives a file without remoteAccessEnabled the old default, on', () => {
    writeRaw(JSON.stringify({ settingsVersion: 1, onboardingComplete: true }));

    migrateSettingsFile(mocks.userData, undefined, NOW);

    expect(readRaw().remoteAccessEnabled).toBe(true);
  });

  it('keeps a remoteAccessEnabled the file already holds', () => {
    writeRaw(
      JSON.stringify({ settingsVersion: 1, remoteAccessEnabled: false }),
    );

    const result = migrateSettingsFile(mocks.userData, undefined, NOW);

    expect(result?.to).toBe(SETTINGS_VERSION);
    expect(readRaw().remoteAccessEnabled).toBe(false);
  });
});

describe('settings-0005-three-onboarding-steps', () => {
  const progress = (step: unknown) => ({
    step,
    agent: 'claude',
    route: 'team',
    teamMethod: 'example',
    brief: 'Draft the spec',
  });

  it.each([
    ['intro', 'agents'],
    ['tour', 'agents'],
    ['agents', 'agents'],
    ['profiles', 'agents'],
    ['settings', 'settings'],
    ['start', 'start'],
  ])(
    'a setup left at %s goes on at %s with everything chosen before',
    (before, after) => {
      writeRaw(
        JSON.stringify({
          settingsVersion: 4,
          onboardingProgress: progress(before),
        }),
      );

      migrateSettingsFile(mocks.userData, undefined, NOW);

      expect(readRaw().onboardingProgress).toEqual(progress(after));
      expect(readSettings().onboardingProgress).toEqual(progress(after));
    },
  );

  it.each([
    ['no saved step', null],
    ['a malformed one', 'tour'],
  ])('leaves a finished profile with %s finished', (_label, saved) => {
    writeRaw(
      JSON.stringify({
        settingsVersion: 4,
        onboardingComplete: true,
        onboardingProgress: saved,
      }),
    );

    migrateSettingsFile(mocks.userData, undefined, NOW);

    expect(readRaw().onboardingProgress).toEqual(saved);
    expect(readSettings().onboardingComplete).toBe(true);
  });
});

describe('settings-0003-code-mode-bridges-on', () => {
  it.each([
    ['no codeModeBridges key', undefined],
    ['files written off', { files: false }],
    ['both written off', { files: false, shell: false }],
    ['a malformed value', 'off'],
  ])('turns both bridges on in a file with %s', (_label, saved) => {
    writeRaw(
      JSON.stringify({
        settingsVersion: 2,
        geniroTools: 'classic',
        ...(saved === undefined ? {} : { codeModeBridges: saved }),
      }),
    );

    const result = migrateSettingsFile(mocks.userData, undefined, NOW);

    expect(result).toMatchObject({ from: 2, to: SETTINGS_VERSION });
    expect(readRaw()).toEqual({
      settingsVersion: SETTINGS_VERSION,
      geniroTools: 'classic',
      codeModeBridges: { files: true, shell: true, edits: true },
    });
  });

  it('leaves a choice made after it alone', () => {
    writeRaw(
      JSON.stringify({
        settingsVersion: SETTINGS_VERSION,
        codeModeBridges: { files: true, shell: false },
      }),
    );

    expect(migrateSettingsFile(mocks.userData, undefined, NOW)).toBeNull();
    expect(readSettings().codeModeBridges).toMatchObject({
      files: true,
      shell: false,
    });
  });
});

describe('settings-0004-code-mode-edits-on', () => {
  it.each([
    ['no codeModeBridges key', undefined, { edits: true }],
    [
      'edits written off',
      { files: false, shell: true, edits: false },
      { files: false, shell: true, edits: true },
    ],
    [
      'no edits key',
      { files: true, shell: false },
      { files: true, shell: false, edits: true },
    ],
    ['a malformed value', 'off', { edits: true }],
  ])(
    'turns the edits bridge on and keeps the others in a file with %s',
    (_label, saved, expected) => {
      const original = JSON.stringify({
        settingsVersion: 3,
        geniroTools: 'code',
        ...(saved === undefined ? {} : { codeModeBridges: saved }),
      });
      writeRaw(original);

      const result = migrateSettingsFile(mocks.userData, undefined, NOW);

      expect(result).toEqual({
        from: 3,
        to: SETTINGS_VERSION,
        backup: join(
          mocks.userData,
          SETTINGS_BACKUPS_DIR,
          'settings-0004-code-mode-edits-on-2026-11-01T10-20-30.000Z',
          'settings.json',
        ),
      });
      expect(readFileSync(result?.backup ?? '', 'utf8')).toBe(original);
      expect(readRaw()).toEqual({
        settingsVersion: SETTINGS_VERSION,
        geniroTools: 'code',
        codeModeBridges: expected,
      });
    },
  );

  it('runs once: an edits bridge switched off after it stays off', () => {
    writeRaw(
      JSON.stringify({
        settingsVersion: SETTINGS_VERSION,
        codeModeBridges: { files: true, shell: true, edits: false },
      }),
    );

    expect(migrateSettingsFile(mocks.userData, undefined, NOW)).toBeNull();
    expect(readSettings().codeModeBridges).toEqual({
      files: true,
      shell: true,
      edits: false,
    });
  });

  it('is the version this build writes', () => {
    expect(SETTINGS_VERSION).toBe(6);
  });
});

describe('settings-0006-commit-address-domain', () => {
  const marking = (addressTemplate: string): Record<string, unknown> => ({
    mode: 'author',
    nameTemplate: '{name}',
    addressTemplate,
    agentTrailer: true,
  });

  it.each([
    [
      'moves the earlier default',
      '{member}.{team}@agents.geniro.invalid',
      '{member}.{team}@agents.geniro.io',
    ],
    [
      'keeps a template of the user’s own',
      '{member}@agents.geniro.invalid',
      '{member}@agents.geniro.invalid',
    ],
  ])('%s and every other commit choice', (_label, before, after) => {
    writeRaw(
      JSON.stringify({
        settingsVersion: 5,
        commitAttribution: marking(before),
      }),
    );

    migrateSettingsFile(mocks.userData, undefined, NOW);

    expect(readRaw().commitAttribution).toEqual(marking(after));
    expect(readSettings().commitAttribution).toEqual(marking(after));
  });

  it('keeps the earlier address when it is typed again afterwards', () => {
    const typed = marking('{member}.{team}@agents.geniro.invalid');
    writeRaw(
      JSON.stringify({
        settingsVersion: SETTINGS_VERSION,
        commitAttribution: typed,
      }),
    );

    expect(migrateSettingsFile(mocks.userData, undefined, NOW)).toBeNull();
    expect(readSettings().commitAttribution).toEqual(typed);
  });
});

describe('withPendingMigrations', () => {
  it('stops at a step that throws, keeping what the steps before it did', () => {
    const later = vi.fn((raw: Record<string, unknown>) => ({
      ...raw,
      later: true,
    }));

    const result = withPendingMigrations({ legacyInstructions: 'Be brief.' }, [
      renamesInstructions,
      {
        version: 2,
        id: 'settings-0002-throws',
        migrate: () => {
          throw new Error('boom');
        },
      },
      { version: 3, id: 'settings-0003-later', migrate: later },
    ]);

    expect(result).toEqual({ customInstructions: 'Be brief.' });
    expect(later).not.toHaveBeenCalled();
  });

  it('applies only the steps above the stored version', () => {
    expect(
      withPendingMigrations({ settingsVersion: 1, replyLanguage: '' }, [
        renamesInstructions,
        addsLanguage,
      ]),
    ).toEqual({ settingsVersion: 1, replyLanguage: 'Russian' });
  });
});
