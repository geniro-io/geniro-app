import {
  CircleCheck,
  CircleX,
  Inbox,
  type LucideIcon,
  MessageCircleQuestion,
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
  { icon: LucideIcon; hue: TagHue; tone: string }
> = {
  questions: {
    icon: MessageCircleQuestion,
    hue: 'caramel',
    tone: 'text-attention',
  },
  approvals: { icon: ShieldQuestion, hue: 'caramel', tone: 'text-attention' },
  failed: { icon: CircleX, hue: 'crimson', tone: 'text-destructive' },
  finished: { icon: CircleCheck, hue: 'green', tone: 'text-success' },
  reviews: { icon: Inbox, hue: 'caramel', tone: 'text-attention' },
  other: { icon: Settings, hue: 'neutral', tone: 'text-muted-foreground' },
};
