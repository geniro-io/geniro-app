import type { BackgroundLimitWindow } from '../background-jobs.types';

/** Which allowance a CLI's own words are about; null when they name neither. */
export function limitWindowOf(words: string): BackgroundLimitWindow | null {
  if (/\bweek/i.test(words)) {
    return 'weekly';
  }
  return /\bsession\b|\b5[ -]?h/i.test(words) ? 'session' : null;
}
