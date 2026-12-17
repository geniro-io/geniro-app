import { memo, type ReactNode, useEffect, useMemo, useState } from 'react';

import { highlightLines, type RenderText } from './ui/highlight-lines';
import { cn } from './ui/utils';

/** Past this many characters the text is shown plain: highlighting it would hold the window. */
export const HIGHLIGHT_MAX_CHARS = 256 * 1024;

/** Lines drawn per block; a block off screen is skipped by the browser's layout. */
const LINES_PER_BLOCK = 200;

/** Blocks drawn at once, and added on each later step: a long file arrives in steps short enough to keep the window answering (measured: 99,000 lines drawn at once held it 1.3 s). */
export const BLOCKS_PER_STEP = 10;

/** The height a line is drawn at, which the space kept for lines not drawn yet takes. */
const LINE_HEIGHT_PX = 20;

/**
 * A file's whole text as numbered lines, highlighted in `language` (a Prism
 * grammar id, `languageForPath`'s answer) through the same `highlightLines`
 * the review screen's diff uses, with the same token colours. Each line wraps
 * inside its own row, so its number stays beside it; the numbers are left out
 * of a selection and a copy. Lines are drawn in blocks that the browser skips
 * while they are off screen (`content-visibility`), so a long log stays light,
 * and a long file is drawn {@link BLOCKS_PER_STEP} blocks at a time, one step
 * per task, with the space of the lines still to come kept below.
 * `renderText` draws each plain run of text, as `highlightLines` takes it (the
 * file viewer marks hidden and bidi characters with it).
 */
export function FileSourceView({
  text,
  language,
  renderText,
  className,
}: {
  text: string;
  language: string | null;
  renderText?: RenderText;
  className?: string;
}): React.JSX.Element {
  const lines = useMemo(() => linesOf(text), [text]);
  const drawn = useMemo(
    () =>
      highlightLines(
        lines,
        text.length > HIGHLIGHT_MAX_CHARS ? null : language,
        renderText,
      ),
    [lines, text.length, language, renderText],
  );
  const width = `calc(${String(lines.length).length}ch + 12px)`;
  const blocks: number[] = [];
  for (let start = 0; start < lines.length; start += LINES_PER_BLOCK) {
    blocks.push(start);
  }
  const [progress, setProgress] = useState({ text, blocks: BLOCKS_PER_STEP });
  const shownBlocks =
    progress.text === text ? progress.blocks : BLOCKS_PER_STEP;
  useEffect(() => {
    if (shownBlocks >= blocks.length) {
      return;
    }
    const step = setTimeout(() => {
      setProgress({ text, blocks: shownBlocks + BLOCKS_PER_STEP });
    }, 0);
    return () => {
      clearTimeout(step);
    };
  }, [text, shownBlocks, blocks.length]);
  const linesToCome = Math.max(0, lines.length - shownBlocks * LINES_PER_BLOCK);
  return (
    <div
      data-slot="file-source"
      data-language={language ?? 'text'}
      className={cn(
        'min-w-0 font-mono text-[12.5px] leading-[1.6] text-foreground',
        className,
      )}>
      {blocks.slice(0, shownBlocks).map((start) => (
        <SourceBlock
          key={start}
          start={start}
          lines={lines}
          drawn={drawn}
          width={width}
        />
      ))}
      {linesToCome === 0 ? null : (
        <div
          aria-hidden="true"
          data-slot="file-source-to-come"
          style={{ height: linesToCome * LINE_HEIGHT_PX }}
        />
      )}
    </div>
  );
}

/** One block of lines, drawn once: a later step that adds blocks leaves it alone. */
const SourceBlock = memo(function SourceBlock({
  start,
  lines,
  drawn,
  width,
}: {
  start: number;
  lines: readonly string[];
  drawn: readonly ReactNode[];
  width: string;
}): React.JSX.Element {
  const count = Math.min(LINES_PER_BLOCK, lines.length - start);
  return (
    <div
      style={{
        contentVisibility: 'auto',
        containIntrinsicSize: `auto ${count * LINE_HEIGHT_PX}px`,
      }}>
      {drawn.slice(start, start + count).map((line, offset) => (
        <div
          key={start + offset}
          data-slot="file-source-line"
          className="flex min-w-0">
          <span
            aria-hidden="true"
            className="shrink-0 pr-[12px] text-right whitespace-nowrap text-hint select-none"
            style={{ width }}>
            {start + offset + 1}
          </span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {lines[start + offset] === '' ? '\u200b' : line}
          </span>
        </div>
      ))}
    </div>
  );
});

/** The text's lines; a trailing newline ends the last line rather than opening one more. */
export function linesOf(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}
