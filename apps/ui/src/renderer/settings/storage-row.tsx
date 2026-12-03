import { ChevronRight } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import { HelpHint } from '../components/help-hint';
import { Button } from '../components/ui/button';
import { Expand } from '../components/ui/expand';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../components/ui/utils';

/**
 * The grid every Storage row shares: the name over its description, one bar on
 * the page's scale, the size, and an action slot that keeps its width when it
 * is empty. Under 28rem of container width the name takes a line of its own and
 * the rest wraps beneath it; below the desktop width the bar, size and action
 * columns narrow so the description keeps its room.
 */
const FIGURES_CLASS = 'flex min-w-0 items-center gap-[14px] @[28rem]:contents';

const ROW_CLASS =
  'flex min-h-[46px] flex-col gap-[6px] px-[14px] py-[8px] @[28rem]:grid @[28rem]:grid-cols-[minmax(0,1fr)_110px_62px_116px] @[28rem]:items-center @[28rem]:gap-x-[14px] max-lg:@[28rem]:grid-cols-[minmax(0,1fr)_64px_58px_104px] max-lg:@[28rem]:gap-x-[10px]';

export const STORAGE_LARGE_BYTES = 1024 ** 3;
export const STORAGE_VERY_LARGE_BYTES = 5 * 1024 ** 3;

type SizeTone = 'large' | 'very-large';

function sizeToneOf(bytes: number | null): SizeTone | null {
  if (bytes === null || bytes < STORAGE_LARGE_BYTES) {
    return null;
  }
  return bytes >= STORAGE_VERY_LARGE_BYTES ? 'very-large' : 'large';
}

const SIZE_TONE_LABEL: Record<SizeTone, string> = {
  large: 'Large',
  'very-large': 'Very large',
};

const SIZE_TONE_FILL: Record<SizeTone, string> = {
  large: 'bg-attention',
  'very-large': 'bg-destructive',
};

const SIZE_WIDTH_CLASS = '@[28rem]:w-[62px] max-lg:@[28rem]:w-[58px]';
const ACTION_WIDTH_CLASS = '@[28rem]:w-[116px] max-lg:@[28rem]:w-[104px]';

export interface StorageRowProps {
  name: string;
  /** What the part is and holds, in one sentence; it wraps and is never cut. */
  description: string;
  /** The rest of its explanation, behind the "?" after the name. */
  hint?: ReactNode;
  size: string;
  /** The part's bytes; from 1 GiB the bar takes the attention tone, from 5 GiB the destructive one. */
  bytes?: number | null;
  /** The bar's length in percent of the page's largest part, or null for no bar. */
  share: number | null;
  /** Holds nothing: the name reads as a muted line. */
  quiet?: boolean;
  action?: ReactNode;
  /** Entries folded under the row, opened by a button in its action slot. */
  fold?: { label: string; children: ReactNode };
  /** The catalog id search across settings scrolls to and tints. */
  settingId?: string;
}

export function StorageRow({
  name,
  description,
  hint,
  size,
  bytes = null,
  share,
  quiet = false,
  action,
  fold,
  settingId,
}: StorageRowProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const foldId = useId();
  const tone = sizeToneOf(bytes);
  const toneText =
    tone === null ? undefined : SIZE_TONE_LABEL[tone] + ' — ' + size;
  return (
    <div
      data-slot="storage-row"
      data-setting-id={settingId}
      className="flex flex-col transition-colors duration-base ease-standard first:rounded-t-card last:rounded-b-card data-[highlight=true]:bg-info-soft">
      <div className={ROW_CLASS}>
        <div className="flex min-w-0 basis-full flex-col gap-[1px] @[28rem]:basis-auto">
          <span className="flex min-w-0 items-center gap-[6px]">
            <span
              data-slot="storage-name"
              className={cn(
                'min-w-0 text-[13px] leading-[1.4] font-medium max-sm:text-[15px]',
                quiet && 'text-muted-foreground',
              )}>
              {name}
            </span>
            {hint === undefined ? null : (
              <HelpHint subject={name}>{hint}</HelpHint>
            )}
          </span>
          <span className="text-[12px] leading-[1.4] text-muted-foreground">
            {description}
          </span>
        </div>
        <div className={FIGURES_CLASS}>
          <div className="flex min-w-0 flex-1 items-center @[28rem]:flex-none">
            {share === null ? null : (
              <span
                data-slot="storage-bar"
                data-size-tone={tone ?? undefined}
                role={tone === null ? undefined : 'img'}
                aria-label={toneText}
                title={toneText}
                aria-hidden={tone === null ? 'true' : undefined}
                className="block h-[6px] w-full overflow-hidden rounded-[3px] bg-accent">
                <span
                  className={cn(
                    'block h-full rounded-[3px]',
                    tone === null
                      ? 'bg-muted-foreground'
                      : SIZE_TONE_FILL[tone],
                  )}
                  style={{ width: share + '%' }}
                />
              </span>
            )}
          </div>
          <span
            data-slot="storage-size"
            className={cn(
              'text-right text-[12.5px] whitespace-nowrap tabular-nums',
              SIZE_WIDTH_CLASS,
            )}>
            {size}
          </span>
          <div
            data-slot="storage-row-actions"
            className={cn(
              'flex items-center justify-end gap-[4px]',
              ACTION_WIDTH_CLASS,
            )}>
            {fold === undefined ? null : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                aria-expanded={open}
                aria-controls={foldId}
                onClick={() => setOpen((current) => !current)}>
                {fold.label}
                <ChevronRight
                  aria-hidden="true"
                  className={cn(
                    'size-[12px] transition-transform duration-fast ease-standard',
                    open && 'rotate-90',
                  )}
                />
              </Button>
            )}
            {action}
          </div>
        </div>
      </div>
      {fold === undefined ? null : (
        <Expand open={open} id={foldId}>
          <div className="px-[14px] pb-[10px]">{fold.children}</div>
        </Expand>
      )}
    </div>
  );
}

/** A row while its figures are measured: the same height, static. */
export function StorageRowSkeleton(): React.JSX.Element {
  return (
    <div data-slot="storage-row-skeleton" className={ROW_CLASS}>
      <div className="flex min-w-0 basis-full flex-col gap-[6px] @[28rem]:basis-auto">
        <Skeleton variant="line" className="w-[120px]" />
        <Skeleton variant="line" className="h-[9px] w-[210px]" />
      </div>
      <div className={FIGURES_CLASS}>
        <div className="flex min-w-0 flex-1 items-center @[28rem]:flex-none">
          <Skeleton variant="line" className="h-[6px] w-full rounded-[3px]" />
        </div>
        <div className={cn('flex justify-end', SIZE_WIDTH_CLASS)}>
          <Skeleton variant="line" className="h-[10px] w-[44px]" />
        </div>
        <span className={ACTION_WIDTH_CLASS} />
      </div>
    </div>
  );
}
