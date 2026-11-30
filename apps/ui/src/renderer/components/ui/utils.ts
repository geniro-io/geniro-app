import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * Mirrors the sibling Geniro web app's `cn`
 * (geniro/apps/web/src/components/ui/utils.ts), taught this app's own theme
 * scale names from `styles/global.css`: without them `rounded-control` and
 * `h-control` are not read as a radius and a height, so a variant's
 * `rounded-[14px]` or `h-[26px]` lands beside them and loses.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ['control', 'card', 'dialog', 'pill', 'sheet'],
      spacing: [
        'control',
        'field',
        'menu-item',
        'row',
        'page-header',
        'touch',
        'titlebar',
        'alert-strip',
        'tab-bar',
      ],
      text: ['title', 'kpi'],
      shadow: ['panel-sm', 'panel-md', 'panel-lg'],
    },
  },
});

/** Merge Tailwind class strings, letting later classes win conflicts. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
