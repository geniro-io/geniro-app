import { matchesShortcut } from '../../shared/shortcuts';
import { useGlobalChord } from '../components/use-global-chord';

const isTerminalChord = (event: KeyboardEvent): boolean =>
  matchesShortcut(event, 'terminal');

/**
 * ⌘J and ⌃` toggle the terminal panel, as in Claude Code. Captured before a
 * focused terminal can take it — the emulator would send the shell a NUL.
 */
export function useTerminalShortcut(onToggle: () => void): void {
  useGlobalChord(isTerminalChord, onToggle);
}
