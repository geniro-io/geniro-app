import { StatusDot, type StatusTone } from './status-dot';
import { Spinner } from './ui/spinner';
import { cn } from './ui/utils';

/**
 * An MCP server's state in words: the status dot and its word, or a spinner
 * before the word while something runs (a check, a sign-in).
 */
export function McpStatusWord({
  tone,
  word,
  className,
}: {
  tone: StatusTone | 'busy';
  word: string;
  className?: string;
}): React.JSX.Element {
  if (tone !== 'busy') {
    return <StatusDot tone={tone} word={word} className={className} />;
  }
  return (
    <span
      role="status"
      data-slot="mcp-status-word"
      className={cn(
        'inline-flex items-center gap-[6px] text-[12px]/[16px] whitespace-nowrap text-muted-foreground',
        className,
      )}>
      <Spinner className="size-[12px]" />
      {word}
    </span>
  );
}
