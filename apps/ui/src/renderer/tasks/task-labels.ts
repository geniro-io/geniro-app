import type { ProfileColor } from '../../shared/contracts';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';

const PALETTE_KEYS = Object.keys(PALETTE_DOT_CLASS) as ProfileColor[];

/**
 * The colour a label wears, derived from its own text.
 *
 * A task's labels are bare strings — the daemon stores no colour for them — so
 * the alternative to deriving one is eight identical grey chips, which is the
 * thing that makes a board unreadable at a glance. Hashing the name means the
 * same label is the same colour on every card, in every project, across
 * restarts, with nothing to store or migrate.
 *
 * The hash is deliberately crude: this picks a swatch, and the only property
 * that matters is that it is stable and spreads. Two labels sharing a colour
 * costs nothing — the text is right beside the dot.
 */
export function labelColor(label: string): ProfileColor {
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) {
    hash = (hash * 31 + label.charCodeAt(i)) % 1_000_003;
  }
  return PALETTE_KEYS[hash % PALETTE_KEYS.length] ?? 'blue';
}

/** The dot class for a label, ready to drop on a span. */
export function labelDotClass(label: string): string {
  return PALETTE_DOT_CLASS[labelColor(label)];
}
