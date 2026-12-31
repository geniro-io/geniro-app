import { vi } from 'vitest';

/** A browser that opens every picture as a 12-megapixel photo: a 4MB PNG when re-encoded, or a JPEG of `jpegBytes`. */
export function stubPhoneCamera(jpegBytes: number): void {
  vi.stubGlobal('createImageBitmap', () =>
    Promise.resolve({ width: 4032, height: 3024, close: () => {} }),
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext(): object {
        return { drawImage: () => {}, fillRect: () => {} };
      }

      convertToBlob({ type }: { type: string }): Promise<Blob> {
        const size = type === 'image/png' ? 4 * 1024 * 1024 : jpegBytes;
        return Promise.resolve(new Blob([new Uint8Array(size)], { type }));
      }
    },
  );
}
