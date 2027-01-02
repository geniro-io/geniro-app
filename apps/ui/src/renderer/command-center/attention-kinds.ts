import {
  CircleCheck,
  CircleX,
  Flag,
  Inbox,
  type LucideIcon,
  MessageCircleQuestion,
  MessageCircleX,
  Settings,
  ShieldQuestion,
  SquareCheck,
  SquareTerminal,
} from 'lucide-react';

import type { TagHue } from '../components/ui/tag';
import type { AttentionGroup, AttentionKind } from './use-attention-cards';

/**
 * How each group of Needs you cards looks — its icon and its hue — in the
 * gallery's head and on the card itself, so a red failed card is counted
 * under a red failed tag.
 */
export const ATTENTION_GROUP_LOOK: Record<
  AttentionGroup,
  { icon: LucideIcon; hue: TagHue }
> = {
  questions: { icon: MessageCircleQuestion, hue: 'caramel' },
  approvals: { icon: ShieldQuestion, hue: 'caramel' },
  terminals: { icon: SquareTerminal, hue: 'caramel' },
  unsent: { icon: MessageCircleX, hue: 'crimson' },
  decisions: { icon: Flag, hue: 'caramel' },
  failed: { icon: CircleX, hue: 'crimson' },
  yours: { icon: SquareCheck, hue: 'neutral' },
  finished: { icon: CircleCheck, hue: 'green' },
  reviews: { icon: Inbox, hue: 'caramel' },
  other: { icon: Settings, hue: 'neutral' },
};

export const ATTENTION_GROUP_OF: Record<AttentionKind, AttentionGroup> = {
  question: 'questions',
  approval: 'approvals',
  terminal: 'terminals',
  unsent: 'unsent',
  'unsent-reply': 'unsent',
  decision: 'decisions',
  failed: 'failed',
  item: 'yours',
  finished: 'finished',
  review: 'reviews',
  notice: 'other',
};

const TINT = {
  caramel: '[--tint:var(--attention)]',
  crimson: '[--tint:var(--destructive)]',
  green: '[--tint:var(--success)]',
  violet: '[--tint:var(--violet)]',
  sky: '[--tint:var(--info)]',
  neutral: '[--tint:var(--muted-foreground)]',
} as const satisfies Record<TagHue, string>;

/** Sets `--tint` to the kind's hue, for the card edges and glyphs washed in it. */
export function attentionKindTint(kind: AttentionKind): string {
  return TINT[ATTENTION_GROUP_LOOK[ATTENTION_GROUP_OF[kind]].hue];
}
