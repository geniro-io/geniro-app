import {
  CONFIG_DIR_TOKEN_PREFIX,
  configDirToken,
} from '../../teams/utils/config-dir-redaction';
import type {
  AppSettingsValues,
  LessonChoice,
} from '../app-settings.types';

function tokenOfChoice(choice: LessonChoice | null): LessonChoice | null {
  if (choice === null || choice.configDir === null) {
    return choice;
  }
  return { ...choice, configDir: configDirToken(choice.configDir) };
}

/** The settings with every profile folder replaced by its `<set:…>` token. */
export function tokenizedSettings(values: AppSettingsValues): AppSettingsValues {
  return {
    ...values,
    runConfigs: values.runConfigs.map((config) =>
      config.configDir === null
        ? config
        : { ...config, configDir: configDirToken(config.configDir) },
    ),
    configProfiles: values.configProfiles.map((profile) => ({
      ...profile,
      dir: configDirToken(profile.dir),
    })),
    lessons: {
      ...values.lessons,
      reflector: tokenOfChoice(values.lessons.reflector),
      checker: tokenOfChoice(values.lessons.checker),
    },
  };
}

/** The fields an agent asked for, tokenized. */
export function agentSettingsView(
  values: AppSettingsValues,
  fields: readonly (keyof AppSettingsValues)[],
): Partial<AppSettingsValues> {
  const tokenized = tokenizedSettings(values);
  return Object.fromEntries(
    fields.map((field) => [field, tokenized[field]]),
  ) as Partial<AppSettingsValues>;
}

/** Every profile folder the settings name, by the token each one shows as. */
export function configDirsOf(values: AppSettingsValues): Map<string, string> {
  const paths = [
    ...values.runConfigs.flatMap((config) =>
      config.configDir === null ? [] : [config.configDir],
    ),
    ...values.configProfiles.map((profile) => profile.dir),
    ...[values.lessons.reflector, values.lessons.checker].flatMap((choice) =>
      choice?.configDir ? [choice.configDir] : [],
    ),
  ];
  return new Map(paths.map((path) => [configDirToken(path), path]));
}

export function isConfigDirToken(value: string): boolean {
  return value.startsWith(CONFIG_DIR_TOKEN_PREFIX);
}
