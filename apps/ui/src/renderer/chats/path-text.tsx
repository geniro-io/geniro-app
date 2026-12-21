import { useMemo } from 'react';

import { fitsWithin } from '../components/fits-within';
import { useElementSize } from '../components/use-element-size';
import { fitPath } from './fit-path';

function fitted(
  element: HTMLElement | null,
  width: number,
  text: string,
): string {
  const fits = fitsWithin(element, width, text);
  return fits === null ? text : fitPath(text, fits);
}

/** A path on one line, cut from its start to the width it has. */
export function PathText({ text }: { text: string }): React.JSX.Element {
  const [measure, { width }, element] = useElementSize<HTMLSpanElement>();
  const shown = useMemo(
    () => fitted(element, width, text),
    [element, width, text],
  );
  if (text.lastIndexOf('/', text.length - 2) <= 0) {
    return <>{text}</>;
  }
  return (
    // The hidden copy of the whole text sizes the box, so cutting never narrows it.
    <span
      ref={measure}
      data-slot="path-text"
      data-full={text}
      className="block min-w-0 overflow-hidden text-ellipsis whitespace-pre before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-full)]">
      {shown}
    </span>
  );
}
