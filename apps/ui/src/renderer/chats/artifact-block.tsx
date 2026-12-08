import {
  ChevronRight,
  Download,
  Ellipsis,
  Link2,
  Maximize2,
  PanelTop,
} from 'lucide-react';
import { useContext, useRef, useState } from 'react';

import { ErrorText } from '../components/error-text';
import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardHeader,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { Menu } from '../components/ui/menu';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { useTouchDevice } from '../components/use-touch-device';
import { ArtifactDialog } from './artifact-dialog';
import { ArtifactFrame } from './artifact-frame';
import { ArtifactSaveButton, useArtifactSaver } from './artifact-save';
import {
  ArtifactShareButton,
  ArtifactShareContext,
  ArtifactSharePopover,
  ArtifactShareStrip,
} from './artifact-share';
import { SectionLabel } from './block-shell';
import {
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';
import { formatClockTime } from './relative-time';
import { useThreadOverride } from './thread-ui-memory';

/**
 * One published page, as the transcript draws it. A result card: its header
 * names the page, Open shows it full-screen, and a thumbnail stands for the
 * page itself, so a transcript holds no live frame unless a caller asks for one.
 */
export function ArtifactCard({
  labelledFullScreen = false,
  ...props
}: {
  artifact: PublishedArtifact;
  latest?: boolean;
  memoryKey?: string;
  /** When the page last changed, as the row says; drawn as "Updated HH:MM". */
  updatedAt?: string | null;
  /** How many answers the page has saved for this reader; drawn when above zero. */
  answersSaved?: number | null;
  /** The page is shared: its card says so and carries the link mark. */
  shared?: boolean;
  /** The header alone, without the preview: the shared list's variant. */
  compact?: boolean;
  /**
   * Frames the live page inline instead of drawing the thumbnail. A question
   * card passes it, since the reader answers from the page itself.
   */
  labelledFullScreen?: boolean;
}): React.JSX.Element {
  return labelledFullScreen ? (
    <FramedArtifactCard labelledFullScreen {...props} />
  ) : (
    <PreviewArtifactCard {...props} />
  );
}

/**
 * The preview's five lines, the mock's `.art-th i` bars: a page reads as a
 * page from its shape alone, without a live frame in the transcript.
 */
const PREVIEW_LINES = ['w-[60%]', 'w-[90%]', 'w-[80%]', 'w-[40%]', 'w-[70%]'];

/** Preview mode: a result card with a thumbnail, Open for the full-screen page. */
function PreviewArtifactCard({
  artifact,
  latest = true,
  memoryKey,
  updatedAt = null,
  answersSaved = null,
  shared = false,
  compact = false,
}: {
  artifact: PublishedArtifact;
  updatedAt?: string | null;
  answersSaved?: number | null;
  shared?: boolean;
  compact?: boolean;
  /**
   * Whether this is the newest card for this artifact. A superseded one starts
   * with its preview folded; the reader's own press outranks it.
   */
  latest?: boolean;
  /** Where the card's fold is remembered within its thread. */
  memoryKey?: string;
}): React.JSX.Element {
  const [override, setOverride] = useThreadOverride(memoryKey);
  const [full, setFull] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const [shareOpen, setShareOpen] = useState(false);
  // A phone keeps Save and Share in the ⋯ menu, so the title keeps its room.
  const phone = useNarrowViewport();
  // A menu entry is offered only where the control it stands for would draw.
  const canSave = useContext(ArtifactUrlContext) !== null;
  const canShare = useContext(ArtifactShareContext) !== null;
  // ONE saver for both controls — the footer's and the dialog's are the same
  // act on the same document, so they share a busy flag and a failure line.
  const saver = useArtifactSaver();
  // The reader's own press outranks the derived default.
  const open = (override ?? latest) && !compact;
  const facts = [
    updatedAt === null || updatedAt === ''
      ? null
      : `Updated ${formatClockTime(updatedAt)}`,
    answersSaved === null || answersSaved <= 0
      ? null
      : `${answersSaved} ${answersSaved === 1 ? 'answer' : 'answers'} saved on the page`,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');

  return (
    <TranscriptCard
      data-slot="artifact-card"
      data-open={open}
      className="min-w-0">
      <TranscriptCardHeader
        className={cn(
          'min-h-0 pt-[12px] pr-[12px]',
          open ? 'pb-[10px]' : 'pb-[12px]',
        )}
        icon={<PanelTop aria-hidden="true" />}
        title={
          <span className="truncate" title={artifact.title}>
            {artifact.title}
          </span>
        }
        meta={
          <span className="max-sm:hidden">
            {shared
              ? `page · v${artifact.version} · shared`
              : `page · v${artifact.version}`}
          </span>
        }
        aside={
          <span
            data-slot="artifact-actions"
            className="flex shrink-0 items-center gap-[4px]">
            {phone ? null : (
              <ArtifactSaveButton artifact={artifact} saver={saver} />
            )}
            {phone ? null : <ArtifactShareButton artifact={artifact} />}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-label={`Open ${artifact.title} full screen`}
              onClick={() => setFull(true)}>
              Open
            </Button>
            <Button
              ref={menuRef}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`More for ${artifact.title}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((current) => !current)}>
              <Ellipsis aria-hidden="true" />
            </Button>
            <Menu
              open={menuOpen}
              align="end"
              side="bottom"
              anchor="viewport"
              triggerRef={menuRef}
              className="w-44 min-w-0"
              groups={[
                {
                  items: [
                    {
                      value: 'open',
                      label: 'Open full screen',
                      icon: <Maximize2 aria-hidden="true" />,
                      action: true,
                    },
                    ...(phone && canSave
                      ? [
                          {
                            value: 'save',
                            label: 'Save as an HTML file',
                            icon: <Download aria-hidden="true" />,
                            action: true,
                          },
                        ]
                      : []),
                    ...(phone && canShare
                      ? [
                          {
                            value: 'share',
                            label: 'Share as a link',
                            icon: <Link2 aria-hidden="true" />,
                            action: true,
                          },
                        ]
                      : []),
                    {
                      value: 'preview',
                      label: open ? 'Hide preview' : 'Show preview',
                      action: true,
                    },
                  ],
                },
              ]}
              onSelect={(value) => {
                setMenuOpen(false);
                if (value === 'open') {
                  setFull(true);
                } else if (value === 'save') {
                  void saver.save(artifact);
                } else if (value === 'share') {
                  setShareOpen(true);
                } else {
                  setOverride(!open);
                }
              }}
              onClose={() => setMenuOpen(false)}
            />
            {phone && canShare ? (
              <ArtifactSharePopover
                artifact={artifact}
                open={shareOpen}
                triggerRef={menuRef}
                onClose={() => setShareOpen(false)}
              />
            ) : null}
          </span>
        }
      />
      {open ? (
        <TranscriptCardBody className="flex items-start gap-[12px]">
          <div
            aria-hidden="true"
            data-slot="artifact-preview"
            className="flex h-[72px] w-[112px] shrink-0 flex-col gap-[5px] rounded-[7px] bg-window px-[10px] py-[9px]">
            {PREVIEW_LINES.map((width, index) => (
              <span
                key={index}
                className={cn(
                  'block h-[4px] rounded-[2px] bg-accent',
                  width,
                  index === 3 && 'mt-[6px]',
                )}
              />
            ))}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-[6px] text-[12.5px] text-muted-foreground">
            {artifact.summary === null ? null : (
              <p className="m-0 break-words">{artifact.summary}</p>
            )}
            {facts === '' ? null : (
              <p data-slot="artifact-facts" className="m-0 text-hint">
                {facts}
              </p>
            )}
            {saver.error === null ? null : (
              <ErrorText className="text-xs">{saver.error}</ErrorText>
            )}
            <ArtifactShareStrip artifact={artifact} />
          </div>
        </TranscriptCardBody>
      ) : null}
      <ArtifactDialog
        artifact={artifact}
        open={full}
        onClose={() => setFull(false)}
        action={
          <>
            <ArtifactSaveButton artifact={artifact} saver={saver} />
            <ArtifactShareButton artifact={artifact} />
          </>
        }
      />
    </TranscriptCard>
  );
}

/**
 * One published page, framed inline — the mode a question card uses, where the
 * page is what the reader answers from.
 *
 * It shows the artifact INLINE rather than behind a link, on the gallery card's
 * reasoning: the agent produced this to be looked at, and a card that only
 * names it charges a click to see whether it was worth one. The inline frame is
 * capped, and the control beside the heading opens the same artifact
 * full-screen for a page that wants the room.
 *
 * Folded like its siblings and remembered per thread, since a long page is a
 * screenful of the transcript and a reader scrolling back through a
 * conversation may want it out of the way.
 */
function FramedArtifactCard({
  artifact,
  latest = true,
  memoryKey,
  labelledFullScreen = false,
}: {
  artifact: PublishedArtifact;
  /**
   * Whether this is the newest card for this artifact. A superseded one starts
   * FOLDED: every open card frames a live sandboxed document, and this is the
   * only revisable card in the family, so a plan revised ten times would
   * otherwise hold ten of them at once. The reader's own press outranks it.
   */
  latest?: boolean;
  /** Where the card's fold is remembered within its thread. */
  memoryKey?: string;
  /**
   * Draws a labelled "Open full screen" button beside the title. The corner
   * control then leaves the accessibility tree, since it has the same name.
   */
  labelledFullScreen?: boolean;
}): React.JSX.Element {
  const [override, setOverride] = useThreadOverride(memoryKey);
  const [full, setFull] = useState(false);
  // ONE saver for both controls — the heading's and the dialog's are the same
  // act on the same document, so they share a busy flag and a failure line.
  const saver = useArtifactSaver();
  const touchDevice = useTouchDevice();
  // The reader's own press outranks the derived default — `TaskListCard`'s
  // shape, and the same reason: a card that opened itself but could not be
  // shut would be worse than one that never opened.
  const open = override ?? latest;

  /**
   * Save and open-full-screen, as ONE fragment rendered in one of two places.
   *
   * They live on the FRAME's corner while the card is open and fall back to
   * the heading while it is folded — a folded card has no frame, and a control
   * that vanished with the page would leave a reader who folded a long
   * artifact with no way to save it short of unfolding it again. One fragment
   * rather than two copies, so the two placements cannot drift into two
   * different sets of buttons.
   */
  const controls = (
    <>
      <ArtifactSaveButton artifact={artifact} saver={saver} />
      <ArtifactShareButton artifact={artifact} />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="shrink-0 text-muted-foreground"
        aria-label={`Open ${artifact.title} full screen`}
        aria-hidden={labelledFullScreen || undefined}
        tabIndex={labelledFullScreen ? -1 : undefined}
        onClick={() => setFull(true)}>
        <Maximize2 className="size-3" />
      </Button>
    </>
  );

  return (
    <div data-slot="artifact-card" data-open={open} className="min-w-0">
      <div
        className={cn(
          'flex min-w-0 items-center gap-1',
          labelledFullScreen && 'flex-wrap',
        )}>
        <div className="min-w-0">
          <SectionLabel>
            <span className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOverride(!open)}
                className="flex min-w-0 items-center gap-1">
                <ChevronRight
                  aria-hidden="true"
                  className="size-3 shrink-0 transition-transform"
                  style={{ transform: open ? 'rotate(90deg)' : undefined }}
                />
                <span className="truncate" title={artifact.title}>
                  {artifact.title}
                </span>
                {artifact.version > 1 && (
                  <span className="shrink-0">· v{artifact.version}</span>
                )}
              </button>
            </span>
          </SectionLabel>
        </div>
        {labelledFullScreen && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0 text-muted-foreground"
            aria-label={`Open ${artifact.title} full screen`}
            onClick={() => setFull(true)}>
            <Maximize2 aria-hidden="true" className="size-3" />
            Open full screen
          </Button>
        )}
        {/* FOLDED only — see the block comment on {@link controls}. */}
        {!open && (
          <span className="mb-1 ml-auto flex shrink-0 items-center gap-1">
            {controls}
          </span>
        )}
      </div>
      {artifact.summary !== null && (
        <p className="mb-1.5 text-xs text-muted-foreground">
          {artifact.summary}
        </p>
      )}
      {saver.error !== null && (
        <ErrorText className="mb-1.5 text-xs">{saver.error}</ErrorText>
      )}
      <ArtifactShareStrip artifact={artifact} />
      {open && (
        /* The frame's own top-right CORNER, inside its border.
           REPORTED as "i wanna move icons for open and download artifact to
           border, now they have a lot of margin from bottom": on the heading
           they sat a whole summary line and two margins above the page they
           act on — ~26px of nothing between the control and its subject — and
           a control reads as belonging to whatever it is nearest. On the
           corner it is nearest the page.

           `relative` on a wrapper rather than on the frame: the frame is the
           element the overlay is positioned against, so it cannot also be the
           positioned ancestor. The controls carry their own ground, because
           what is underneath is a document the agent wrote and this app has no
           say in what it draws in that corner. */
        <div className="relative">
          <ArtifactFrame
            artifact={artifact}
            clipped={touchDevice}
            clippedAction={
              labelledFullScreen ? null : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setFull(true)}>
                  <Maximize2 aria-hidden="true" className="size-3" />
                  Open full screen
                </Button>
              )
            }
          />
          <span className="absolute top-1.5 right-1.5 flex items-center gap-0.5 rounded-md border border-border/60 bg-background p-0.5">
            {controls}
          </span>
        </div>
      )}
      <ArtifactDialog
        artifact={artifact}
        open={full}
        onClose={() => setFull(false)}
        action={
          <>
            <ArtifactSaveButton artifact={artifact} saver={saver} />
            <ArtifactShareButton artifact={artifact} />
          </>
        }
      />
    </div>
  );
}
