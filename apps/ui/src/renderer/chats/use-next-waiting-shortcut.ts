import { matchesShortcut } from '../../shared/shortcuts';
import { useGlobalChord } from '../components/use-global-chord';

const isNextWaitingChord = (event: KeyboardEvent): boolean =>
  matchesShortcut(event, 'next-waiting');

/** ⇧⌘J goes to the next thread waiting on the user (`nextWaiting`), from any view. */
export function useNextWaitingShortcut(onJump: () => void): void {
  useGlobalChord(isNextWaitingChord, onJump);
}
