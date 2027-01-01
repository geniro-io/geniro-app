import { type ReactNode, useId, useState } from 'react';

import { HelpHint } from '../components/help-hint';
import { Expand } from '../components/ui/expand';
import { FoldChevron } from '../components/ui/fold-chevron';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../components/ui/utils';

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

const SIZE_TONE_TEXT: Record<SizeTone, string> = {
  large: 'text-attention',
  'very-large': 'text-destructive',
};

const SIZE_CLASS = 'text-right text-[13px] tabular-nums';

const ROW_CLASS =
  'flex min-h-[46px] flex-wrap items-center gap-x-[12px] gap-y-[6px] px-[14px] py-[9px]';

const NAME_COLUMN_CLASS =
  'flex min-w-0 flex-1 basis-[220px] flex-col gap-[1px]';

export interface StorageRowProps {
  name: string;
  /** One short line, only where the name is not enough. */
  description?: string;
  /** Behind a "?" after the name, for what one line cannot say. */
  hint?: ReactNode;
  size?: ReactNode;
  /** The part's bytes; from 1 GiB the row warns Large, from 5 GiB Very large. */
  bytes?: number | null;
  action?: ReactNode;
  /** What a press on the row opens under it. */
  details?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** The catalog id search across settings scrolls to and tints. */
  settingId?: string;
}

export function StorageRow({
  name,
  description,
  hint,
  size,
  bytes = null,
  action,
  details,
  open: openFromParent,
  onOpenChange,
  settingId,
}: StorageRowProps): React.JSX.Element {
  const [openOwn, setOpenOwn] = useState(false);
  const open = openFromParent ?? openOwn;
  const setOpen = onOpenChange ?? setOpenOwn;
  // Mounted on its first opening, so a row search looks for appears only once it can be seen.
  const [opened, setOpened] = useState(open);
  if (open && !opened) {
    setOpened(true);
  }
  const detailsId = useId();
  const tone = sizeToneOf(bytes);
  const label = (
    <span
      data-slot="storage-name"
      className="min-w-0 text-[13px] leading-[1.4] font-medium">
      {name}
    </span>
  );
  return (
    <div
      data-slot="storage-row"
      data-setting-id={settingId}
      className="flex flex-col transition-colors duration-base ease-standard first:rounded-t-card last:rounded-b-card data-[highlight=true]:bg-info-soft">
      <div className={ROW_CLASS}>
        <div className={cn('relative', NAME_COLUMN_CLASS)}>
          <span className="flex min-w-0 items-center gap-[6px]">
            {details === undefined ? (
              label
            ) : (
              <button
                type="button"
                data-slot="storage-press"
                aria-expanded={open}
                aria-controls={detailsId}
                onClick={() => setOpen(!open)}
                className="flex min-w-0 items-center gap-[6px] rounded-sm text-left after:absolute after:inset-0 focus-outline">
                {label}
                <FoldChevron open={open} className="size-[12px]" />
              </button>
            )}
            {hint === undefined ? null : (
              <span className="relative z-10 inline-flex">
                <HelpHint subject={name}>{hint}</HelpHint>
              </span>
            )}
          </span>
          {description === undefined ? null : (
            <span className="text-[12.5px] leading-[1.45] text-muted-foreground">
              {description}
            </span>
          )}
        </div>
        <div className="ml-auto flex items-center gap-[12px]">
          {tone === null ? null : (
            <span
              data-slot="storage-warning"
              data-size-tone={tone}
              className={cn('text-[12px] font-medium', SIZE_TONE_TEXT[tone])}>
              {SIZE_TONE_LABEL[tone]}
            </span>
          )}
          <span data-slot="storage-size" className={SIZE_CLASS}>
            {size}
          </span>
          {action === undefined || action === null ? null : (
            <div
              data-slot="storage-row-actions"
              className="flex items-center justify-end">
              {action}
            </div>
          )}
        </div>
      </div>
      {details === undefined ? null : (
        <Expand open={open} id={detailsId}>
          {opened ? (
            <div className="px-[14px] pb-[10px] text-[12.5px] leading-[1.45] text-muted-foreground">
              {details}
            </div>
          ) : null}
        </Expand>
      )}
    </div>
  );
}

/**
 * A row not yet named: a real row's two lines and its size and action slots, so
 * the row that takes its place is as tall. `name` and `description` are the
 * widths of the bars standing for them; `oneLine` stands for a row with no size,
 * which a narrow window does not wrap.
 */
export function StorageRowSkeleton({
  name,
  description,
  oneLine = false,
}: {
  name: string;
  description?: string;
  oneLine?: boolean;
}): React.JSX.Element {
  return (
    <div
      data-slot="storage-row-skeleton"
      className={cn(ROW_CLASS, oneLine && 'flex-nowrap')}>
      <div className={NAME_COLUMN_CLASS}>
        <span className="flex h-[1lh] items-center text-[13px] leading-[1.4]">
          <Skeleton className={cn('animate-fade-in-late', name)} />
        </span>
        {description === undefined ? null : (
          <span className="flex h-[1lh] items-center text-[12.5px] leading-[1.45]">
            <Skeleton
              className={cn(
                'h-[9px] max-w-full animate-fade-in-late',
                description,
              )}
            />
          </span>
        )}
      </div>
      <div className="ml-auto flex items-center gap-[12px]">
        <Skeleton className="w-[56px] animate-fade-in-late" />
        <Skeleton variant="button" className="w-[72px] animate-fade-in-late" />
      </div>
    </div>
  );
}
