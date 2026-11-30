import { type LucideIcon, X } from 'lucide-react';

import { ThreadActionButton } from '../components/thread-head';
import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardHeader,
} from '../components/transcript-card';

/**
 * A card the manager's chat draws by itself, with no turn behind it: a header
 * naming what it is about, then its body. Until nothing in it waits on the
 * user it carries the attention bar; once settled it drops the bar and draws
 * its success icon.
 */
export function NoticeCard({
  slot,
  kind,
  icon,
  label,
  heading,
  settled = false,
  settledIcon = icon,
  settledLabel = label,
  onDismiss,
  children,
}: {
  slot: string;
  kind: string;
  icon: LucideIcon;
  label: string;
  heading: string;
  settled?: boolean;
  settledIcon?: LucideIcon;
  settledLabel?: string;
  onDismiss?: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const Icon = settled ? settledIcon : icon;
  return (
    <TranscriptCard
      data-slot={`${slot}-card`}
      data-kind={kind}
      data-decided={settled ? '' : undefined}
      needsYou={!settled}>
      <TranscriptCardHeader
        icon={
          <Icon
            aria-hidden="true"
            className={settled ? 'text-success' : 'text-attention'}
          />
        }
        title={
          <span
            data-slot={`${slot}-member`}
            className="min-w-0 truncate"
            title={heading}>
            {heading}
          </span>
        }
        meta={
          <span
            data-slot={`${slot}-label`}
            title={settled ? settledLabel : label}>
            {settled ? settledLabel : label}
          </span>
        }
        aside={
          onDismiss === undefined ? null : (
            <ThreadActionButton
              slot={`${slot}-dismiss`}
              label={`Dismiss ${heading}`}
              title="Put this card away on every device until something new appears"
              icon={<X aria-hidden="true" />}
              onClick={onDismiss}>
              Dismiss
            </ThreadActionButton>
          )
        }
      />
      <TranscriptCardBody>{children}</TranscriptCardBody>
    </TranscriptCard>
  );
}
