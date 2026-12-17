import { useMemo } from 'react';

import { highlightLines } from './ui/highlight-lines';
import { cn } from './ui/utils';

/** Past this many characters the text is shown plain: highlighting it would hold the window. */
export const HIGHLIGHT_MAX_CHARS = 256 * 1024;

/** Lines drawn per block; a block off screen is skipped by the browser's layout. */
const LINES_PER_BLOCK = 200;

/**
 * A file's whole text as numbered lines, highlighted in `language` (a Prism
 * grammar id, `languageForPath`'s answer) through the same `highlightLines`
 * the review screen's diff uses, with the same token colours. Each line wraps
 * inside its own row, so its number stays beside it; the numbers are left out
 * of a selection and a copy. Lines are drawn in blocks that the browser skips
 * while they are off screen (`content-visibility`), so a long log stays light.
 */
export function FileSourceView({
  text,
  language,
  className,
}: {
  text: string;
  language: string | null;
  className?: string;
}): React.JSX.Element {
  const lines = useMemo(() => linesOf(text), [text]);
  const drawn = useMemo(
    () =>
      highlightLines(
        lines,
        text.length > HIGHLIGHT_MAX_CHARS ? null : language,
      ),
    [lines, text.length, language],
  );
  const width = `calc(${String(lines.length).length}ch + 12px)`;
  const blocks: number[] = [];
  for (let start = 0; start < lines.length; start += LINES_PER_BLOCK) {
    blocks.push(start);
  }
  return (
    <div
      data-slot="file-source"
      data-language={language ?? 'text'}
      className={cn(
        'min-w-0 font-mono text-[12.5px] leading-[1.6] text-foreground',
        className,
      )}>
      {blocks.map((start) => {
        const count = Math.min(LINES_PER_BLOCK, lines.length - start);
        return (
          <div
            key={start}
            style={{
              contentVisibility: 'auto',
              containIntrinsicSize: `auto ${count * 20}px`,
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
      })}
    </div>
  );
}

/** The text's lines; a trailing newline ends the last line rather than opening one more. */
export function linesOf(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 1 && lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}
