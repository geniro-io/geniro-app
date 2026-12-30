import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { useMemo } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { refractor } from 'refractor';

import { CopyButton } from '../copy-button';
import { registered } from './code-language';
import { PHONE_TOUCH_REACH_CLASS } from './touch-reach';
import { cn } from './utils';

/**
 * Source highlighted as React nodes, for every surface that colours code: null
 * when the language is unknown or its grammar throws, so the caller draws the
 * plain text instead.
 */
export function useHighlightedCode(
  code: string,
  language: string | null | undefined,
): { grammar: string | null; highlighted: React.ReactNode } {
  const grammar = registered(language);
  const highlighted = useMemo<React.ReactNode>(() => {
    if (grammar === null) {
      return null;
    }
    try {
      // hast-util-to-jsx-runtime is typed against its own JSX-runtime shape,
      // which does not line up with React's own — the value IS a React node,
      // so the annotation states that rather than letting it widen.
      return toJsxRuntime(refractor.highlight(code, grammar), {
        Fragment,
        jsx,
        jsxs,
      }) as React.ReactNode;
    } catch {
      // A grammar can throw on input it cannot parse; plain text is a fine
      // answer and an unreadable transcript is not.
      return null;
    }
  }, [code, grammar]);
  return { grammar, highlighted };
}

/**
 * A block of source, highlighted.
 *
 * The one place highlighted code is styled — a shell command, a file's
 * contents, a tool payload. Colours come entirely from the `--code-*` tokens
 * in `styles/global.css`, applied through the `.token.*` rules scoped to this
 * component's `data-slot`, so nothing here hardcodes a value and the palette
 * moves with the rest of the theme.
 *
 * Highlighting is best-effort by design: an unknown or unregistered language,
 * or a grammar that throws on malformed input, renders the code as plain text.
 * A tool payload is arbitrary bytes from an agent — it must never be able to
 * break the transcript it appears in.
 */
export function CodeBlock({
  code,
  language,
  caption,
  className,
  header = false,
  languageLabel = null,
}: {
  code: string;
  /** Prism grammar id; null renders plain, unhighlighted text. */
  language?: string | null;
  /** Small muted line above the block — typically the file path. */
  caption?: string | null;
  className?: string;
  /**
   * The header layout: the language as the fence wrote it and Copy in one row
   * above the code, on the code ground. The default layout keeps its caption and
   * a hover-only copy; a transcript's agent code block takes this one.
   */
  header?: boolean;
  languageLabel?: string | null;
}): React.JSX.Element {
  const { grammar, highlighted } = useHighlightedCode(code, language);
  if (header) {
    return (
      <div
        className={cn(
          'group/code flex min-w-0 flex-col overflow-hidden rounded-lg bg-window',
          className,
        )}>
        <div className="flex h-[28px] shrink-0 items-center justify-between gap-2 pl-[12px] pr-[6px] max-sm:h-touch">
          <span className="min-w-0 truncate font-mono text-[11px] text-hint">
            {languageLabel}
          </span>
          <CopyButton
            text={code}
            label="Copy code"
            className="shrink-0 max-sm:size-touch"
          />
        </div>
        <pre
          data-slot="code-block"
          data-language={grammar ?? 'text'}
          className={cn(
            'm-0 max-h-64 overflow-auto px-[12px] pt-0 pb-[10px] font-mono text-[12.5px] leading-[1.6] text-foreground',
            grammar === null && 'whitespace-pre-wrap break-words',
          )}>
          <code>{highlighted ?? code}</code>
        </pre>
      </div>
    );
  }
  return (
    <div className="group/code flex min-w-0 flex-col gap-0.5">
      {caption ? (
        <div className="truncate font-mono text-xs text-muted-foreground">
          {caption}
        </div>
      ) : null}
      <div className="relative min-w-0">
        <pre
          data-slot="code-block"
          data-language={grammar ?? 'text'}
          className={cn(
            'm-0 max-h-64 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground max-sm:mr-touch',
            // PLAIN TEXT WRAPS; real code scrolls.
            //
            // A `<pre>` is `white-space: pre`, so a long line runs off the
            // right edge and — on macOS, where scrollbars are hidden until you
            // scroll — simply reads as cut off. That is right for CODE, whose
            // columns carry meaning, and wrong for the commonest thing in this
            // block: a tool RESULT, which `ToolBodyView` sends here whatever it
            // holds. REPORTED as "а еще вижу там оборванное сообщение" over an
            // async-agent launch receipt — six lines of ordinary English prose,
            // every one of them clipped mid-sentence at the same x.
            //
            // `grammar === null` is the discriminator and it is the one already
            // being computed: no registered language means nothing here is
            // being highlighted, which is as close to "this is not code" as
            // this component can get. `break-words` covers the other half of
            // the same report — an unbroken 150-character path with no space to
            // wrap at, which is what those receipts carry.
            grammar === null && 'whitespace-pre-wrap break-words',
            className,
          )}>
          <code>{highlighted ?? code}</code>
        </pre>
        {/* Given the RAW `code`, never the highlighted tree — see CopyButton. */}
        <CopyButton
          text={code}
          label="Copy code"
          className={cn(
            PHONE_TOUCH_REACH_CLASS,
            'absolute top-1 right-1 bg-muted opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100 focus-visible:outline-offset-[-2px] max-sm:top-0 max-sm:right-[6px] max-sm:opacity-100',
          )}
        />
      </div>
    </div>
  );
}
