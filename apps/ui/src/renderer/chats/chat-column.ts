import type { CSSProperties } from 'react';

/** The chat column's width: the transcript and the dock under it are centred to it. */
export const CHAT_COLUMN_PX = 960;

function columnGutter(minPx: number): CSSProperties {
  return {
    paddingInline: `max(${minPx}px, calc((100% - ${CHAT_COLUMN_PX}px) / 2))`,
  };
}

export const TRANSCRIPT_COLUMN_GUTTER = columnGutter(16);

/** The dock (pinned requests, strips, shelf, composer) lines up with the transcript above it. */
export const DOCK_COLUMN_GUTTER = columnGutter(12);
