import { cn } from './ui/utils';

/** The path with the user's home folder written as `~`. */
function withTilde(path: string): string {
  return path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~');
}

/**
 * A path on one line: a long one is cut in its middle, so the folder's own
 * name stays in sight, and the whole of it is the tooltip.
 */
export function PathLine({
  path,
  className,
}: {
  path: string;
  className?: string;
}): React.JSX.Element {
  const short = withTilde(path);
  const cut = short.lastIndexOf('/');
  return (
    <span
      data-slot="path-line"
      title={path}
      className={cn('flex min-w-0 font-mono', className)}>
      {cut > 0 ? <span className="truncate">{short.slice(0, cut)}</span> : null}
      <span className="max-w-full shrink-0 truncate">
        {cut > 0 ? short.slice(cut) : short}
      </span>
    </span>
  );
}
