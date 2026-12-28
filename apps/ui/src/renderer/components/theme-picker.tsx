import type React from 'react';

import {
  THEME_PREFERENCES,
  type ThemeId,
  type ThemePreference,
  themePreferenceLabel,
  THEMES,
} from '../../shared/themes';
import { PicturePicker } from './picture-picker';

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
      <span className="flex min-w-0 flex-1 flex-col gap-[3px] px-[6px] pt-[6px] pb-[5px]">
        <span className="h-[3px] w-4/5 shrink-0 rounded-full bg-foreground/60" />
        <span className="h-[3px] w-3/5 shrink-0 rounded-full bg-muted-foreground/50" />
        <span className="mt-auto h-[6px] w-1/2 shrink-0 rounded-xs bg-primary" />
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
 * System. The mark beside the name says which is chosen, since colour is not a
 * label and the windows are already made of colour.
 */
export function ThemePicker({
  value,
  onSelect,
}: {
  value: ThemePreference;
  onSelect: (next: ThemePreference) => void;
}): React.JSX.Element {
  return (
    <PicturePicker
      label="Theme"
      flush
      value={value}
      onSelect={onSelect}
      options={THEME_PREFERENCES.map((preference) => ({
        value: preference,
        label: themePreferenceLabel(preference),
        picture:
          preference === 'system' ? (
            <SystemFace />
          ) : (
            <ThemeFace theme={preference} />
          ),
      }))}
    />
  );
}
