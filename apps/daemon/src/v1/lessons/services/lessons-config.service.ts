import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { Injectable } from '@nestjs/common';

import { environment } from '../../../environments';
import { ConfigDirPinService } from '../../agents/services/config-dir-pin.service';
import { accountIdOf } from '../../background-jobs/services/background-accounts.service';
import { BackgroundStandInsService } from '../../background-jobs/services/background-stand-ins.service';
import {
  DEFAULT_LESSONS_CONFIG,
  type LessonsConfig,
  type ReflectLessons,
} from '../lessons.types';
import {
  checkChoiceOf,
  type ReflectionChoice,
  reflectionChoiceOf,
  type ReflectionSource,
} from '../utils/reflection-choice';

/** What a hidden lessons chat runs as, and the folder it runs in. */
export interface LessonRunPlace<C extends string | null> {
  choice: ReflectionChoice;
  cwd: C;
}

/** Which of the two models the user just changed in the settings. */
export type LessonModelSettings = Record<'reflector' | 'checker', boolean>;

/**
 * The lessons settings as Electron main last pushed them; the defaults until
 * its first push. Held in memory, like the memory config: main pushes again
 * on every daemon start.
 */
@Injectable()
export class LessonsConfigService {
  private current: LessonsConfig = DEFAULT_LESSONS_CONFIG;
  private pushed = false;
  private readonly listeners = new Set<
    (changed: LessonModelSettings) => void
  >();

  constructor(
    private readonly standIns: BackgroundStandInsService,
    private readonly pins: ConfigDirPinService,
  ) {}

  get config(): LessonsConfig {
    return this.current;
  }

  /** Whether the user's settings arrived: until then `config` is only the defaults. */
  get configured(): boolean {
    return this.pushed;
  }

  /** Told each time the user's settings arrive, and which model they change; the returned function stops it. */
  onConfigured(listener: (changed: LessonModelSettings) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  set(config: LessonsConfig): LessonsConfig {
    const before = this.current;
    const differs = (field: keyof LessonModelSettings): boolean =>
      this.pushed && !isDeepStrictEqual(before[field], config[field]);
    const changed = {
      reflector: differs('reflector'),
      checker: differs('checker'),
    };
    this.current = { ...config };
    this.pushed = true;
    for (const listener of this.listeners) {
      listener(changed);
    }
    return this.current;
  }

  /** What a reflection on `source` runs as now, for its price. */
  reflectionChoice(source: ReflectionSource): ReflectionChoice {
    return this.reflectionPlace(source, source.cwd, null).choice;
  }

  /**
   * What a reflection runs as in `cwd`: what the user picked for this stretch,
   * else what a press named over the settings, else the settings on the account
   * the user put in a held one's place.
   */
  reflectionPlace<C extends string | null>(
    source: ReflectionSource,
    cwd: C,
    picked: ReflectionChoice | null,
    input: Pick<
      ReflectLessons,
      'agentKind' | 'model' | 'effort' | 'configDir'
    > = {},
  ): LessonRunPlace<C | string> {
    const own = reflectionChoiceOf(this.current.reflector, source, input);
    return Object.keys(input).length > 0
      ? { choice: own, cwd }
      : this.placeOf(own, cwd, picked, (whole) => whole);
  }

  /** What the second-model check runs as, or null while it is off. Its own CLI stays: only its account is replaced. */
  checkPlace<C extends string | null>(
    cwd: C,
    picked: ReflectionChoice | null,
  ): LessonRunPlace<C | string> | null {
    const own = checkChoiceOf(this.current.checker);
    return own === null ? null : this.placeOf(own, cwd, picked, () => null);
  }

  /** A folder may pin an account over the one a run names, so a run moved to another account leaves such a folder. */
  private placeOf<C extends string | null>(
    own: ReflectionChoice,
    cwd: C,
    picked: ReflectionChoice | null,
    whole: (choice: ReflectionChoice) => ReflectionChoice | null,
  ): LessonRunPlace<C | string> {
    const pinned = this.pinnedDir(own, cwd);
    const standing = pinned === null ? own : { ...own, configDir: pinned };
    const choice = picked ?? this.standIns.follow(standing, whole).choice;
    if (choice === standing) {
      return { choice: own, cwd };
    }
    const pinnedThere = this.pinnedDir(choice, cwd);
    return {
      choice,
      cwd:
        pinnedThere !== null &&
        accountIdOf({ ...choice, configDir: pinnedThere }) !==
          accountIdOf(choice)
          ? environment.userDataDir
          : cwd,
    };
  }

  private pinnedDir(
    { agentKind }: ReflectionChoice,
    cwd: string | null,
  ): string | null {
    const pinned = this.pins.forRun(agentKind, cwd)?.effective ?? null;
    return pinned === null ? null : resolve(cwd ?? '/', pinned);
  }
}
