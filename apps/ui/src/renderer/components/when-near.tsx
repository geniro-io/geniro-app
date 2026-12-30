import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

type Watch = (element: Element, onNear: () => void) => () => void;

const NearContext = createContext<Watch | null>(null);

/** How far past each edge of the pane a part is drawn ahead of the scroll. */
const AHEAD = '100% 0px';

/**
 * Lets the parts of one scrolling pane draw themselves only as they come near
 * its view ({@link useNear}), through one observer for all of them. A pane not
 * mounted yet, or a page with no IntersectionObserver, draws every part.
 */
export function NearPane({
  pane,
  children,
}: {
  pane: Element | null;
  children: ReactNode;
}): React.JSX.Element {
  const watching = useMemo(() => {
    if (typeof IntersectionObserver === 'undefined') {
      return null;
    }
    const waiting = new Map<Element, () => void>();
    let observer: IntersectionObserver | null = null;
    return {
      watch: (element: Element, onNear: () => void): (() => void) => {
        waiting.set(element, onNear);
        observer?.observe(element);
        return () => {
          waiting.delete(element);
          observer?.unobserve(element);
        };
      },
      start: (root: Element): (() => void) => {
        const started = new IntersectionObserver(
          (entries) => {
            for (const { isIntersecting, target } of entries) {
              if (isIntersecting) {
                waiting.get(target)?.();
              }
            }
          },
          { root, rootMargin: AHEAD },
        );
        observer = started;
        for (const element of waiting.keys()) {
          started.observe(element);
        }
        return () => {
          started.disconnect();
          observer = null;
        };
      },
    };
  }, []);
  useEffect(
    () => (pane === null ? undefined : watching?.start(pane)),
    [pane, watching],
  );
  return (
    <NearContext.Provider value={watching?.watch ?? null}>
      {children}
    </NearContext.Provider>
  );
}

/** True once the element came near the view of its {@link NearPane}, and at once outside one. */
export function useNear(atOnce = false): {
  ref: (element: Element | null) => void;
  near: boolean;
} {
  const watch = useContext(NearContext);
  const [element, setElement] = useState<Element | null>(null);
  const [came, setCame] = useState(atOnce);
  const near = came || atOnce || watch === null;
  useEffect(
    () =>
      near || element === null
        ? undefined
        : watch(element, () => setCame(true)),
    [near, element, watch],
  );
  return { ref: setElement, near };
}
