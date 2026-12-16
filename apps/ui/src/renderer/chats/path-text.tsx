import { cn } from '../components/ui/utils';

// A file name longer than this keeps only its end, so its extension still shows.
const WHOLE_NAME_CHARS = 24;
const NAME_END_CHARS = 18;
const HEAD_CHARS = 3;

/**
 * A path on one line, cut in its middle: the file name stays, or its end when
 * the name alone is long.
 */
export function PathText({ text }: { text: string }): React.JSX.Element {
  const folder = text.lastIndexOf('/', text.length - 2);
  if (folder <= 0) {
    return <>{text}</>;
  }
  const cut =
    text.length - folder <= WHOLE_NAME_CHARS
      ? folder
      : text.length - NAME_END_CHARS;
  return (
    <span data-slot="path-text" className="flex min-w-0">
      <span
        className={cn(
          'overflow-hidden text-ellipsis whitespace-pre',
          cut > HEAD_CHARS ? 'min-w-[3ch]' : 'shrink-0',
        )}>
        {text.slice(0, cut)}
      </span>
      <span
        data-slot="path-tail"
        className="max-w-[calc(100%-3ch)] shrink-0 overflow-hidden text-ellipsis whitespace-pre">
        {text.slice(cut)}
      </span>
    </span>
  );
}
