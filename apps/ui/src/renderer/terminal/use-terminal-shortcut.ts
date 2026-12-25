import { matchesShortcut } from '../../shared/shortcuts';
import { useGlobalChord } from '../components/use-global-chord';

const isTerminalChord = (event: KeyboardEvent): boolean =>
  matchesShortcut(event, 'terminal');

const never = (): boolean => false;

/**
 * ⌘J and ⌃` toggle the terminal panel, as in Claude Code. Captured before a
 * focused terminal can take it — the emulator would send the shell a NUL.
 * Not `enabled` on a paired device, which can start no shell on the computer.
 */
export function useTerminalShortcut(
  onToggle: () => void,
  enabled = true,
): void {
  useGlobalChord(enabled ? isTerminalChord : never, onToggle);
}
