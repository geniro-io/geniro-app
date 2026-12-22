/** A resume pause as the transcript says it: `15s`, `1 min`, `3 min`. */
export function formatPause(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.round(seconds / 60);
  return `${minutes} min`;
}
