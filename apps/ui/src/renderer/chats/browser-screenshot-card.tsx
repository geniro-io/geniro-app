import { Camera, ImageOff } from 'lucide-react';
import { useContext } from 'react';

import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardHeader,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { FoldChevron } from '../components/ui/fold-chevron';
import { ZoomableImage } from '../components/ui/image-viewer';
import { Spinner } from '../components/ui/spinner';
import { cn } from '../components/ui/utils';
import { useBrowserPane } from './browser/browser-pane-context';
import { readBrowserScreenshot } from './browser-screenshot-payload';
import { useTurnOver } from './live-row';
import {
  imageSizeOf,
  LocalImageLoaderContext,
  refusalFor,
} from './local-image-loader';
import { PictureFrame, useLocalPicture } from './local-picture';
import { useThreadFlag } from './thread-ui-memory';
import { type ToolPair, toolPairStatus } from './transcript-groups';

/**
 * What an agent saw in the in-app browser: the picture `browser_screenshot`
 * saved, drawn from its call and its result, with a way back to the tab.
 *
 * Folded away it holds no bytes; open it loads the one file through
 * {@link LocalImageLoaderContext}, never a remote address.
 */
export function BrowserScreenshotCard({
  pair,
  closed = false,
  memoryKey,
}: {
  pair: ToolPair;
  /** A turn ended after the call was made. */
  closed?: boolean;
  /** Where the card's fold is remembered within its thread. */
  memoryKey?: string;
}): React.JSX.Element {
  const status = toolPairStatus(pair, useTurnOver(closed));
  const shot = readBrowserScreenshot(pair);
  const [open, setOpen] = useThreadFlag(memoryKey, true);
  const load = useContext(LocalImageLoaderContext);
  const refused = shot.path === null ? null : refusalFor(shot.path);
  // The bytes are held only while the card is open.
  const image = useLocalPicture(open && refused === null ? shot.path : null);
  const refusal = refused ?? image.refusal;
  const pane = useBrowserPane();
  const caption = 'Screenshot';
  const note =
    status === 'stopped'
      ? 'no result'
      : shot.failed
        ? `Screenshot failed: ${shot.note ?? 'no reason given'}`
        : (shot.note ?? 'No picture was saved');
  const ownSize = (url: string): React.JSX.Element => {
    const size = imageSizeOf(url);
    return (
      <ZoomableImage
        src={url}
        alt={caption}
        title={caption}
        imgSlot="browser-screenshot-image"
        className="block w-full overflow-hidden rounded-lg bg-window"
        imgClassName="mx-auto block h-auto max-h-80 max-w-full object-contain"
        width={size?.width}
        height={size?.height}
      />
    );
  };
  let body: React.ReactNode;
  if (status === 'running') {
    body = (
      <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
        Taking a screenshot… <Spinner />
      </span>
    );
  } else if (shot.path === null) {
    body = (
      <span
        className={cn(
          'text-xs',
          shot.failed ? 'text-destructive' : 'text-muted-foreground',
        )}>
        {note}
      </span>
    );
  } else if (
    refusal === null &&
    load !== null &&
    (image.framed || image.value === null)
  ) {
    body = (
      <PictureFrame
        picture={image}
        path={shot.path}
        name={caption}
        slot="browser-screenshot-image"
        className="max-h-80 border-0 bg-window"
        ownSize={ownSize}
      />
    );
  } else if (image.value !== null) {
    body = ownSize(image.value);
  } else {
    body = (
      <span
        data-slot="browser-screenshot-placeholder"
        className="flex h-[110px] w-full items-center justify-center gap-1 rounded-lg bg-window px-2 text-center text-[12px] text-muted-foreground">
        <ImageOff aria-hidden="true" className="size-3" />
        {refusal ?? 'no image loader'}
      </span>
    );
  }
  return (
    <TranscriptCard
      data-slot="browser-screenshot-card"
      data-open={open}
      className="min-w-0">
      <TranscriptCardHeader
        icon={<Camera aria-hidden="true" />}
        title={
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex max-w-full min-w-0 items-center gap-[6px] rounded-sm text-left focus-outline">
            <FoldChevron open={open} className="size-[14px] text-hint" />
            <span className="min-w-0 truncate">{caption}</span>
          </button>
        }
        aside={
          pane === null ? null : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => pane.openPane(shot.tab)}>
              Open
            </Button>
          )
        }
      />
      {open ? <TranscriptCardBody>{body}</TranscriptCardBody> : null}
    </TranscriptCard>
  );
}
