export function staleList(stale: boolean): {
  inert: boolean;
  'aria-busy': boolean;
  className: string | undefined;
} {
  return {
    inert: stale,
    'aria-busy': stale,
    className: stale
      ? 'opacity-50 transition-opacity delay-150 duration-base ease-standard'
      : undefined,
  };
}
