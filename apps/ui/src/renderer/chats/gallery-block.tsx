import { ChevronLeft, ChevronRight, Images } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';

import { useStoredOn } from '../components/stored-on';
import {
  TranscriptCard,
  TranscriptCardHeader,
} from '../components/transcript-card';
import { Button } from '../components/ui/button';
import { FoldChevron } from '../components/ui/fold-chevron';
import {
  ImageViewer,
  ZOOMABLE_TRIGGER_CLASS,
} from '../components/ui/image-viewer';
import { cn } from '../components/ui/utils';
import { UnreadPictureFace } from '../components/unread-picture';
import { useLatestCallback } from '../components/use-latest-callback';
import { useReadAgain } from '../components/use-retried-read';
import { useSeen } from '../components/use-seen';
import type { GallerySpec } from './gallery-payload';
import { LocalImageLoaderContext, refusalFor } from './local-image-loader';
import { useThreadFlag } from './thread-ui-memory';

/**
 * One tile's state once the walk has reached it: the bytes, or why not.
 *
 * A union rather than `string | null`, because the two failures a reader can
 * act on differently — a scheme this app will not fetch, and a file it could
 * not read — deserve their own sentences.
 */
type GalleryTile =
  | { kind: 'ready'; url: string }
  | { kind: 'refused'; reason: string }
  | { kind: 'failed'; busy: boolean };

/**
 * A set of pictures an agent handed over, shown as a horizontally scrolling
 * strip of cards — picture, caption, description — that opens full-screen.
 *
 * The render family's only card whose payload names FILES rather than carrying
 * its own content, so it is also the only one that has to LOAD anything. It
 * resolves each path through {@link LocalImageLoaderContext} — the same
 * loader a markdown image uses, over the same token-gated daemon route — rather
 * than a second fetch path, which is what keeps "how does a local picture reach
 * the screen" a question with one answer.
 *
 * Pressing a tile opens the app's ONE image surface with prev/next wired up, so
 * zoom, the modal contract and the portal all come from `image-viewer.tsx`
 * rather than from a lightbox of this card's own.
 */

/**
 * Loading is SEQUENTIAL, only while the card is open, and only of the pictures
 * something has `want`ed: a tile near the screen, or the open viewer.
 *
 * Each picture arrives as a `data:` URL and is held for as long as the card is
 * mounted, because the full-screen viewer needs the same bytes the tile shows —
 * there is no thumbnail endpoint, and the daemon's per-image ceiling is 20MB.
 * Firing every request at once would put the whole set in flight together on a
 * transcript that may hold several galleries. One at a time keeps the peak to
 * what is actually being decoded, and the strip fills visibly in order, which
 * also reads as progress rather than as a stall.
 */
function useGalleryImages(
  paths: readonly string[],
  enabled: boolean,
): {
  tiles: Map<string, GalleryTile>;
  loaderMissing: boolean;
  retry: () => void;
  want: (path: string) => void;
} {
  const load = useContext(LocalImageLoaderContext);
  const [resolved, setResolved] = useState<Map<string, GalleryTile>>(new Map());
  // The CONTENT of the list, not the array. The card rebuilds `paths` on every
  // render, so depending on the array itself never settles: each pass resolves
  // a picture, the `setResolved` re-renders, the new array is a fresh identity,
  // and the walk restarts — a loop that re-fetches forever rather than failing.
  const key = paths.join('\n');
  // Read through a ref so the effect can depend on `key` ALONE and still walk
  // the current list. Sound because the two move together: `key` is derived
  // from `paths`, so a changed list always changes the key.
  const pathsRef = useRef(paths);
  pathsRef.current = paths;
  // What has already been ATTEMPTED, read the same way and for the same reason.
  // NOT a cache across collapses — the map is released when the card folds
  // away (below), so this only stops the walk re-reading within one open
  // stretch, when the effect re-runs while the card is still on screen.
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;
  const wantedRef = useRef(new Set<string>());
  const walkOnRef = useRef<() => void>(() => undefined);
  const want = useLatestCallback((path: string): void => {
    wantedRef.current.add(path);
    walkOnRef.current();
  }, []);
  const { attempt, retry } = useReadAgain(
    enabled &&
      load !== null &&
      paths.some((path) => {
        const kind = resolved.get(path)?.kind;
        return kind !== 'ready' && kind !== 'refused';
      }),
  );

  useEffect(() => {
    if (!enabled) {
      // RELEASED on collapse, not merely left alone. Each picture is held as a
      // `data:` URL for as long as it is in this map, and a thread can hold
      // several galleries in an unvirtualized transcript — so a folded card
      // keeping 24 of them is memory nobody can see being spent. The cost is
      // that reopening reads them again, which is the trade this makes.
      setResolved((prev) => (prev.size === 0 ? prev : new Map()));
      wantedRef.current.clear();
      return;
    }
    if (load === null) {
      // Nothing will ever resolve, and that is REPORTED rather than recorded:
      // writing a per-path failure here would put a card-wide condition into
      // the same map the walk reads as "already attempted", so a loader
      // arriving later would find every tile settled and never retry. The card
      // renders this state from `loaderMissing` instead.
      return;
    }
    let live = true;
    // Seeded from the committed map, then advanced SYNCHRONOUSLY as the walk
    // goes. `resolvedRef` only refreshes on commit, which lags the loop's own
    // awaits — so a path repeated later in one gallery would pass that check
    // before the first write landed and be fetched twice.
    // A failed one is walked again, keeping its place on screen meanwhile.
    const attempted = new Set(
      [...resolvedRef.current].flatMap(([path, tile]) =>
        tile.kind === 'failed' ? [] : [path],
      ),
    );
    setResolved((prev) =>
      [...prev.values()].some((tile) => tile.kind === 'failed')
        ? new Map(
            [...prev].map(([path, tile]) => [
              path,
              tile.kind === 'failed' ? { kind: 'failed', busy: true } : tile,
            ]),
          )
        : prev,
    );
    let walking = false;
    const walk = async (): Promise<void> => {
      if (walking) {
        return;
      }
      walking = true;
      while (live) {
        // Anything already read in THIS open stretch is skipped — an effect
        // re-run while the card is still open must not re-read what it already
        // has. A reopen is a different matter: the map was released, so nothing
        // is skipped and what is wanted is read again.
        const path = pathsRef.current.find(
          (each) => wantedRef.current.has(each) && !attempted.has(each),
        );
        if (path === undefined) {
          break;
        }
        attempted.add(path);
        // The FIRST door, the same one a markdown image passes through — the
        // daemon's own scheme check calls itself the second and is written on
        // the premise that the renderer refuses these before asking. Refusing
        // here also keeps the reason ("remote images are not loaded") instead
        // of the generic failure a 400 would produce.
        const refusal = refusalFor(path);
        if (refusal !== null) {
          setResolved((prev) =>
            new Map(prev).set(path, { kind: 'refused', reason: refusal }),
          );
          continue;
        }
        try {
          const url = await load(path);
          if (live) {
            setResolved((prev) =>
              new Map(prev).set(path, { kind: 'ready', url }),
            );
          }
        } catch {
          // A path that names nothing is one broken tile, never a failed card:
          // the agent produced the rest, and refusing to draw them would hide
          // the work over one moved file.
          if (live) {
            setResolved((prev) =>
              new Map(prev).set(path, { kind: 'failed', busy: false }),
            );
          }
        }
      }
      walking = false;
    };
    walkOnRef.current = () => void walk();
    void walk();
    return () => {
      live = false;
    };
  }, [key, enabled, load, attempt]);

  return { tiles: resolved, loaderMissing: load === null, retry, want };
}

/** One card of the strip, which says once that it has come near the screen. */
function StripItem({
  onNear,
  children,
}: {
  onNear: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const { ref, seen } = useSeen<HTMLLIElement>(true, true);
  const near = useLatestCallback(onNear, []);
  useEffect(() => {
    if (seen) {
      near();
    }
  }, [seen, near]);
  return (
    <li ref={ref} className="m-0 w-[156px] shrink-0 snap-start">
      {children}
    </li>
  );
}

/**
 * Whether the strip has more to show on either side, and a step to it.
 *
 * Measured from the strip itself on scroll and on resize, so the arrows appear
 * only when something is actually out of view — the transcript narrows when the
 * agents panel opens, and a set that fitted a moment ago may no longer.
 */
function useStripScroll(
  strip: React.RefObject<HTMLUListElement | null>,
  enabled: boolean,
): { back: boolean; forward: boolean; step: (direction: 1 | -1) => void } {
  const [edges, setEdges] = useState({ back: false, forward: false });
  useEffect(() => {
    const element = strip.current;
    if (!enabled || element === null) {
      return;
    }
    const measure = (): void => {
      const next = {
        back: element.scrollLeft > 1,
        forward:
          element.scrollLeft + element.clientWidth < element.scrollWidth - 1,
      };
      setEdges((prev) =>
        prev.back === next.back && prev.forward === next.forward ? prev : next,
      );
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [strip, enabled]);
  const step = (direction: 1 | -1): void => {
    const element = strip.current;
    element?.scrollBy({
      left: direction * element.clientWidth * 0.8,
      behavior: 'smooth',
    });
  };
  return { ...edges, step };
}

export function GalleryCard({
  gallery,
  memoryKey,
}: {
  gallery: GallerySpec;
  /** Where the card's fold is remembered within its thread. */
  memoryKey?: string;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(memoryKey, true);
  const [viewing, setViewing] = useState<number | null>(null);
  const storedOn = useStoredOn();
  const paths = gallery.images.map((image) => image.path);
  const {
    tiles: resolved,
    loaderMissing,
    retry,
    want,
  } = useGalleryImages(paths, open);
  const stripRef = useRef<HTMLUListElement>(null);
  const scroll = useStripScroll(stripRef, open);

  const count = gallery.images.length;
  const heading = gallery.title ?? 'Images';

  const active = viewing === null ? null : (gallery.images[viewing] ?? null);
  const activeTile = active === null ? undefined : resolved.get(active.path);
  const activeUrl = activeTile?.kind === 'ready' ? activeTile.url : null;

  // The viewer is only rendered while it holds a drawable image, so a step goes
  // to the nearest picture that can be shown, over one that could not be read
  // exactly as the strip refuses to open it. That neighbour is read as soon as
  // the viewer stands beside it; until it is there the arrow waits, disabled.
  const neighbour = (step: 1 | -1): number | undefined => {
    if (viewing === null) {
      return undefined;
    }
    for (let at = viewing + step; at >= 0 && at < count; at += step) {
      const kind = resolved.get(paths[at]!)?.kind;
      if (kind !== 'failed' && kind !== 'refused') {
        return at;
      }
    }
    return undefined;
  };
  const beside = [neighbour(-1), neighbour(1)];
  const [prevIndex, nextIndex] = beside.map((at) =>
    at !== undefined && resolved.get(paths[at]!)?.kind === 'ready'
      ? at
      : undefined,
  );
  const besidePaths = beside
    .flatMap((at) => (at === undefined ? [] : [paths[at]!]))
    .join('\n');
  useEffect(() => {
    besidePaths
      .split('\n')
      .filter((path) => path !== '')
      .forEach(want);
  }, [besidePaths, want]);

  return (
    <TranscriptCard
      data-slot="gallery-card"
      data-open={open}
      className="min-w-0">
      <TranscriptCardHeader
        icon={<Images aria-hidden="true" />}
        title={heading}
        meta={`${count} ${count === 1 ? 'picture' : 'pictures'}`}
        aside={
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? 'Fold' : 'Unfold'} ${heading}`}
            onClick={() => setOpen((v) => !v)}
            className="flex size-[24px] items-center justify-center rounded-md text-hint focus-outline">
            <FoldChevron open={open} className="size-[14px]" />
          </button>
        }
      />
      {open ? (
        <div className="relative">
          <ul
            ref={stripRef}
            data-slot="gallery-strip"
            // Fixed-width cards in one row: a set grows sideways rather than
            // into a wall in the transcript, and the next card peeking in at
            // the edge says there is more.
            className="scroll-x-visible m-0 flex list-none snap-x snap-mandatory scroll-px-[12px] gap-[8px] overflow-x-auto px-[12px] pb-[12px]">
            {gallery.images.map((image, index) => {
              const tile = resolved.get(image.path);
              const name = image.caption ?? image.source ?? image.path;
              const failed = tile?.kind === 'failed' ? tile : null;
              const unread = failed !== null || tile?.kind === 'refused';
              return (
                <StripItem
                  key={`${image.path}-${index}`}
                  onNear={() => want(image.path)}>
                  <figure
                    data-slot="gallery-item"
                    className="m-0 flex flex-col">
                    <button
                      type="button"
                      data-slot="gallery-tile"
                      disabled={tile?.kind !== 'ready' && failed === null}
                      aria-label={
                        failed !== null
                          ? storedOn === null
                            ? `${name} could not be read. Retry`
                            : `${name}: ${storedOn}. Retry`
                          : image.caption
                            ? `View ${image.caption}`
                            : `View image ${index + 1} of ${count}`
                      }
                      aria-busy={failed?.busy || undefined}
                      aria-disabled={failed?.busy || undefined}
                      title={name}
                      onClick={() => {
                        if (failed === null) {
                          setViewing(index);
                        } else if (!failed.busy) {
                          retry();
                        }
                      }}
                      className={cn(
                        'block h-[98px] w-full overflow-hidden rounded-lg bg-window',
                        ZOOMABLE_TRIGGER_CLASS,
                        failed !== null && 'cursor-pointer',
                        tile?.kind === 'ready' ||
                          failed !== null ||
                          'cursor-default',
                      )}>
                      {tile?.kind === 'ready' ? (
                        <img
                          data-slot="gallery-image"
                          src={tile.url}
                          alt={image.caption ?? ''}
                          className="size-full object-cover"
                        />
                      ) : unread ? (
                        <UnreadPictureFace
                          // Clear of the strip's arrows, which stand over a tile's edges.
                          className="px-[33px]"
                          busy={failed?.busy}
                          retry={failed !== null}
                          stored={failed !== null && storedOn !== null}>
                          {image.caption === null ? (
                            <span className="max-w-full truncate">
                              {image.source ??
                                image.path.slice(
                                  image.path.lastIndexOf('/') + 1,
                                )}
                            </span>
                          ) : null}
                          <span
                            data-slot="gallery-failure"
                            className="max-w-full truncate">
                            {tile?.kind === 'refused'
                              ? tile.reason
                              : (storedOn ?? 'Could not be read')}
                          </span>
                        </UnreadPictureFace>
                      ) : (
                        <span
                          data-slot="gallery-tile-placeholder"
                          className="flex size-full items-center justify-center text-[11px] text-hint">
                          {loaderMissing ? 'no image loader' : 'loading…'}
                        </span>
                      )}
                    </button>
                    {image.caption === null &&
                    image.description === null ? null : (
                      <figcaption className="flex min-w-0 flex-col">
                        {image.caption === null ? null : (
                          <p
                            data-slot="gallery-caption"
                            className="m-0 mt-[6px] line-clamp-2 text-[12.5px] font-medium break-words text-foreground"
                            title={image.caption}>
                            {image.caption}
                          </p>
                        )}
                        {image.description === null ? null : (
                          <p
                            data-slot="gallery-description"
                            className="m-0 line-clamp-3 text-[12px] leading-snug whitespace-pre-line text-muted-foreground"
                            title={image.description}>
                            {image.description}
                          </p>
                        )}
                      </figcaption>
                    )}
                  </figure>
                </StripItem>
              );
            })}
          </ul>
          {scroll.back ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Scroll the gallery back"
              onClick={() => scroll.step(-1)}
              className="absolute top-[49px] left-[16px] -translate-y-1/2 rounded-full opacity-90 shadow-panel-sm hover:opacity-100">
              <ChevronLeft className="size-4" />
            </Button>
          ) : null}
          {scroll.forward ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Scroll the gallery forward"
              onClick={() => scroll.step(1)}
              className="absolute top-[49px] right-[16px] -translate-y-1/2 rounded-full opacity-90 shadow-panel-sm hover:opacity-100">
              <ChevronRight className="size-4" />
            </Button>
          ) : null}
        </div>
      ) : null}
      {active !== null && activeUrl !== null ? (
        <ImageViewer
          open
          onClose={() => setViewing(null)}
          src={activeUrl}
          alt={active.caption ?? undefined}
          title={active.caption ?? active.source ?? active.path}
          description={active.description ?? undefined}
          // Position in the WHOLE set, not in `viewable`: the strip behind the
          // dialog shows every tile, so a reader counts against what they can
          // see rather than against what happened to load.
          position={{ index: viewing ?? 0, count }}
          // Withheld at the ends rather than wrapping: a set has a first and a
          // last picture, and silently looping makes a reader who is stepping
          // through lose their place in it. A withheld handler renders the
          // arrow disabled, which says so.
          onPrev={
            prevIndex === undefined ? undefined : () => setViewing(prevIndex)
          }
          onNext={
            nextIndex === undefined ? undefined : () => setViewing(nextIndex)
          }
        />
      ) : null}
    </TranscriptCard>
  );
}
