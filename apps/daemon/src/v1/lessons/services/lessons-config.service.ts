import { Injectable } from '@nestjs/common';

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

/**
 * The lessons settings as Electron main last pushed them; the defaults until
 * its first push. Held in memory, like the memory config: main pushes again
 * on every daemon start.
 */
@Injectable()
export class LessonsConfigService {
  private current: LessonsConfig = DEFAULT_LESSONS_CONFIG;
  private pushed = false;
  private readonly listeners = new Set<() => void>();

  get config(): LessonsConfig {
    return this.current;
  }

  /** Whether the user's settings arrived: until then `config` is only the defaults. */
  get configured(): boolean {
    return this.pushed;
  }

  /** Told each time the user's settings arrive; the returned function stops it. */
  onConfigured(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  set(config: LessonsConfig): LessonsConfig {
    this.current = { ...config };
    this.pushed = true;
    for (const listener of this.listeners) {
      listener();
    }
    return this.current;
  }

  /** What a reflection on `source` runs as, by the settings and what a press named. */
  reflectionChoice(
    source: ReflectionSource,
    input: Pick<
      ReflectLessons,
      'agentKind' | 'model' | 'effort' | 'configDir'
    > = {},
  ): ReflectionChoice {
    return reflectionChoiceOf(this.current.reflector, source, input);
  }

  /** What the second-model check runs as, or null while it is off. */
  checkChoice(): ReflectionChoice | null {
    return checkChoiceOf(this.current.checker);
  }
}
