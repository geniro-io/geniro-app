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
} from 'lucide-react';

import type { TagHue } from '../components/ui/tag';
import type { AttentionGroup } from './use-attention-cards';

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
  unsent: { icon: MessageCircleX, hue: 'crimson' },
  decisions: { icon: Flag, hue: 'caramel' },
  failed: { icon: CircleX, hue: 'crimson' },
  finished: { icon: CircleCheck, hue: 'green' },
  reviews: { icon: Inbox, hue: 'caramel' },
  other: { icon: Settings, hue: 'neutral' },
};
