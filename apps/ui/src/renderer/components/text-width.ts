let context: CanvasRenderingContext2D | null | undefined;

/** How wide `text` runs in a CSS `font`, or null where nothing can measure it. */
export function textWidth(text: string, font: string): number | null {
  if (context === undefined) {
    try {
      context =
        typeof document === 'undefined'
          ? null
          : document.createElement('canvas').getContext('2d');
    } catch {
      context = null;
    }
  }
  if (context === null || context === undefined) {
    return null;
  }
  context.font = font;
  return context.measureText(text).width;
}
