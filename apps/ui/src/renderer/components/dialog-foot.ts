import { cn } from './ui/utils';

/**
 * The row of a dialog's buttons, over the body's own padding. Pinned, it stays
 * at the bottom edge while the text scrolls behind it: for a body that can be
 * taller than a phone's window.
 */
export function dialogFootClass({
  pinned,
  sheet,
}: {
  pinned: boolean;
  sheet: boolean;
}): string {
  return cn(
    '-mx-[16px] mt-[14px] -mb-[14px] flex min-h-[49px] items-center justify-end gap-[4px] border-t border-border px-[14px] py-[10px]',
    pinned && 'sticky -bottom-[14px] z-10 bg-background',
    sheet && 'gap-[10px] border-t-0 bg-card px-[16px] pb-[16px]',
  );
}
