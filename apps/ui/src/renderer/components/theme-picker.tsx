import { Check } from 'lucide-react';
import type React from 'react';

import {
  THEME_PREFERENCES,
  type ThemeId,
  type ThemePreference,
  themePreferenceLabel,
  THEMES,
} from '../../shared/themes';
import { cn } from './ui/utils';

/**
 * A theme, painted BY that theme.
 *
 * The face stamps `data-theme` on its own box, so every colour in it is read
 * from that theme's own token file through the ordinary utilities. There is no
 * second copy of the palette here to drift out of step with the real one, and a
 * theme added under `styles/themes/` previews itself with no edit to this file.
 * It works because a theme file keys on a bare `[data-theme='…']` attribute
 * selector rather than on `:root`, so the block applies to any element wearing
 * the attribute and its custom properties inherit into the subtree.
 *
 * What it draws is the app's own arrangement rather than a row of paint chips:
 * a sidebar against a page, two lines of text on it, and the accent. A user
 * picking a theme is asking what the WINDOW will look like, and four colours in
 * a row cannot answer that — the contrast between a surface and the text on it
 * is most of what separates one theme from another.
 */
function ThemeFace({ theme }: { theme: ThemeId }): React.JSX.Element {
  return (
    <span
      data-theme={theme}
      data-slot="theme-face"
      className="flex h-full w-full bg-background">
      <span className="w-1/4 shrink-0 border-r border-border bg-sidebar" />
      <span className="flex min-w-0 flex-1 flex-col gap-1 p-2">
        <span className="h-1 w-4/5 rounded-full bg-foreground/60" />
        <span className="h-1 w-3/5 rounded-full bg-muted-foreground/50" />
        <span className="mt-auto h-2 w-1/2 rounded-xs bg-primary" />
      </span>
    </span>
  );
}

/*
 * Read from the manifest rather than written as `'light'` / `'dark'`: the
 * appearance is exactly the axis `System` defers to the OS about, so the two
 * halves are "whichever theme this build paints on each ground". A manifest
 * shipping only one ground draws that one across the whole swatch rather than
 * half a picture.
 */
const LIGHT_FACE = THEMES.find((theme) => theme.appearance === 'light')?.id;
const DARK_FACE = THEMES.find((theme) => theme.appearance === 'dark')?.id;

/** The two grounds side by side — the idiom every OS uses for "follow me". */
function SystemFace(): React.JSX.Element {
  const faces = [LIGHT_FACE, DARK_FACE].filter(
    (id): id is ThemeId => id !== undefined,
  );
  return (
    <span className="flex h-full w-full">
      {faces.map((id) => (
        <span key={id} className="min-w-0 flex-1">
          <ThemeFace theme={id} />
        </span>
      ))}
    </span>
  );
}

/**
 * The Appearance setting: one little window per theme the app ships, plus
 * System. A radio group: one tab stop, the arrows pick the neighbour, and the
 * check beside the name says which is chosen, since colour is not a label and
 * the windows are already made of colour.
 */
export function ThemePicker({
  value,
  onSelect,
  className,
}: {
  value: ThemePreference;
  onSelect: (next: ThemePreference) => void;
  className?: string;
}): React.JSX.Element {
  const move = (event: React.KeyboardEvent<HTMLButtonElement>): void => {
    const count = THEME_PREFERENCES.length;
    const at = THEME_PREFERENCES.indexOf(value);
    const to =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? (at + 1) % count
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? (at - 1 + count) % count
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? count - 1
              : null;
    if (to === null) {
      return;
    }
    event.preventDefault();
    const radios =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="radio"]',
      );
    radios?.[to]?.focus();
    onSelect(THEME_PREFERENCES[to]!);
  };
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      data-slot="theme-picker"
      className={cn(
        'mx-auto grid w-full max-w-[380px] grid-cols-3 gap-[10px]',
        className,
      )}>
      {THEME_PREFERENCES.map((preference) => {
        const selected = preference === value;
        return (
          <button
            key={preference}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onSelect(preference)}
            onKeyDown={move}
            className="group flex min-w-0 cursor-pointer flex-col gap-[6px] rounded-md focus-outline">
            <span
              aria-hidden="true"
              className={cn(
                'block h-16 w-full overflow-hidden rounded-md border-2 transition-colors',
                selected
                  ? 'border-primary'
                  : 'border-border group-hover:border-muted-foreground/40',
              )}>
              {preference === 'system' ? (
                <SystemFace />
              ) : (
                <ThemeFace theme={preference} />
              )}
            </span>
            <span
              className={cn(
                'flex items-center justify-center gap-[4px] text-[12px] max-sm:text-[13px]',
                selected
                  ? 'font-medium text-foreground'
                  : 'text-muted-foreground',
              )}>
              {selected ? <Check className="size-3 shrink-0" /> : null}
              {themePreferenceLabel(preference)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
