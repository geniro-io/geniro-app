/** A PNG `data:` URL whose header names this pixel size; nothing after the header is real. */
export function pngOfSize(width: number, height: number): string {
  const bytes = [
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
    0x44, 0x52,
  ];
  for (const side of [width, height]) {
    bytes.push(
      side >>> 24,
      (side >>> 16) & 255,
      (side >>> 8) & 255,
      side & 255,
    );
  }
  bytes.push(...Array.from({ length: 16 }, () => 0));
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}

/** Gives every element one inner size, since jsdom lays nothing out; returns the undo. */
export function stubClientSize(width: number, height: number): () => void {
  const own = { clientWidth: width, clientHeight: height };
  for (const [key, value] of Object.entries(own)) {
    Object.defineProperty(HTMLElement.prototype, key, {
      configurable: true,
      get: () => value,
    });
  }
  return () => {
    for (const key of Object.keys(own)) {
      Reflect.deleteProperty(HTMLElement.prototype, key);
    }
  };
}
