import { useHighlightedCode } from './code-block';
import { cn } from './utils';

const TEXT_CLASS =
  'm-0 px-[11px] py-[9px] font-mono text-[12px] leading-[1.6] whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2] max-sm:text-[14px]';

/**
 * A field of source the user types into, coloured as it is typed by the same
 * highlighter as `CodeBlock`: the highlighted text is drawn under a
 * transparent textarea that keeps the caret, the selection and every key.
 * The two layers share one grid cell, font and wrapping, so they never drift,
 * and the field scrolls as one.
 */
function CodeEditor({
  value,
  onChange,
  language,
  id,
  rows = 12,
  placeholder,
  invalid = false,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Prism grammar id; null colours nothing. */
  language: string | null;
  id?: string;
  rows?: number;
  placeholder?: string;
  invalid?: boolean;
  className?: string;
  'aria-label'?: string;
}): React.JSX.Element {
  const { grammar, highlighted } = useHighlightedCode(value, language);
  return (
    <div
      data-slot="code-editor"
      className={cn(
        'max-h-[60vh] min-w-0 overflow-auto rounded-lg bg-card shadow-[inset_0_0_0_1px_var(--border)] transition-shadow duration-fast ease-standard focus-within:shadow-[inset_0_0_0_1.5px_var(--muted-foreground)]',
        invalid && 'shadow-[inset_0_0_0_1.5px_var(--destructive)]',
        className,
      )}>
      <div className="grid min-w-0">
        <pre
          aria-hidden="true"
          data-slot="code-block"
          data-language={grammar ?? 'text'}
          className={cn(
            TEXT_CLASS,
            'pointer-events-none text-foreground [grid-area:1/1]',
          )}>
          <code>
            {highlighted ?? value}
            {value.endsWith('\n') ? ' ' : null}
          </code>
        </pre>
        <textarea
          id={id}
          rows={rows}
          value={value}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            TEXT_CLASS,
            'h-full w-full resize-none overflow-hidden bg-transparent text-transparent caret-foreground outline-none [grid-area:1/1] placeholder:text-hint selection:bg-primary/20',
          )}
        />
      </div>
    </div>
  );
}

export { CodeEditor };
