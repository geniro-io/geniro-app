/** Plays `frames` on the standard curve; done at once where nothing can animate. */
export function playFrames(
  element: Element | null | undefined,
  frames: Keyframe[],
  options: KeyframeAnimationOptions,
): Promise<unknown> {
  return typeof element?.animate === 'function'
    ? element
        .animate(frames, { easing: 'cubic-bezier(0.2, 0, 0, 1)', ...options })
        .finished.catch(() => undefined)
    : Promise.resolve();
}

/** The curve of a fade that ends while something else still moves. */
export const FADE_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
