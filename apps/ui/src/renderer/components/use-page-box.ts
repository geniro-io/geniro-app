import { useLayoutEffect, useState } from 'react';

const APP_CONTENT = '[data-focus-home]';

/**
 * Where the app's content lies in the window, for a page drawn over it: the
 * title bar and the rail stay in sight beside it. Null while `active` is false
 * or nothing marks the content, and the page then fills the window.
 */
export function usePageBox(active: boolean): React.CSSProperties | null {
  const [box, setBox] = useState<React.CSSProperties | null>(null);
  useLayoutEffect(() => {
    const content = active
      ? document.querySelector<HTMLElement>(APP_CONTENT)
      : null;
    if (content === null) {
      setBox(null);
      return;
    }
    const measure = (): void => {
      const { left, top, width, height } = content.getBoundingClientRect();
      setBox(
        width === 0 || height === 0
          ? null
          : { inset: 'auto', left, top, width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [active]);
  return box;
}
