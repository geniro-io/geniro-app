/** A request that Geniro refused, or never got: then `status` is 0 and `code` is `UNREACHABLE`. */
export class GeniroError extends Error {
  override readonly name = 'GeniroError';

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }

  /** Whether the same request may work in a moment. */
  get passes(): boolean {
    return [0, 502, 503, 504].includes(this.status);
  }
}
