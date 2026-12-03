import { type LucideIcon, X } from 'lucide-react';

import { ThreadActionButton } from '../components/thread-head';
import {
  type CardLayout,
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardFooter,
  TranscriptCardHeader,
  useCardLayout,
} from '../components/transcript-card';

/**
 * A card the manager's chat draws by itself, with no turn behind it: a header
 * naming what it is about, then its body. Until nothing in it waits on the
 * user it carries the attention bar; once settled it drops the bar and draws
 * its success icon. In the gallery the header is the one title row, the
 * actions are a centred footer and Dismiss closes it, last.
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
  galleryIcon = icon,
  galleryMeta,
  actions,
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
  /** The gallery's kind icon, drawn in place of the chat's. */
  galleryIcon?: LucideIcon;
  /** The gallery's meta word, drawn in place of the chat's label. */
  galleryMeta?: string;
  /** The gallery's actions, drawn before Dismiss, which stands at the row's right end. */
  actions?: React.ReactNode;
  onDismiss?: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const layout: CardLayout = useCardLayout();
  if (layout === 'gallery') {
    return (
      <GalleryNoticeCard
        slot={slot}
        kind={kind}
        icon={settled ? settledIcon : galleryIcon}
        heading={heading}
        meta={settled ? settledLabel : (galleryMeta ?? label)}
        settled={settled}
        actions={actions}
        onDismiss={onDismiss}>
        {children}
      </GalleryNoticeCard>
    );
  }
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

function GalleryNoticeCard({
  slot,
  kind,
  icon,
  heading,
  meta,
  settled,
  actions,
  onDismiss,
  children,
}: {
  slot: string;
  kind: string;
  icon: LucideIcon;
  heading: string;
  meta: string;
  settled: boolean;
  actions?: React.ReactNode;
  onDismiss?: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const Glyph = icon;
  return (
    <TranscriptCard
      data-slot={`${slot}-card`}
      data-kind={kind}
      data-decided={settled ? '' : undefined}>
      <TranscriptCardHeader
        icon={
          <Glyph
            aria-hidden="true"
            className={settled ? 'text-success' : 'text-muted-foreground'}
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
        meta={<span data-slot={`${slot}-label`}>{meta}</span>}
      />
      <TranscriptCardBody className="flex flex-col gap-[8px]">
        {children}
      </TranscriptCardBody>
      {actions === undefined && onDismiss === undefined ? null : (
        <TranscriptCardFooter>
          {actions}
          <span aria-hidden="true" className="flex-1" />
          {onDismiss === undefined ? null : (
            <ThreadActionButton
              slot={`${slot}-dismiss`}
              label={`Dismiss ${heading}`}
              title="Put this card away on every device until something new appears"
              icon={<X aria-hidden="true" />}
              emphasis="quiet"
              onClick={onDismiss}>
              Dismiss
            </ThreadActionButton>
          )}
        </TranscriptCardFooter>
      )}
    </TranscriptCard>
  );
}
