import { createLimit } from './concurrency-limit';

/**
 * How many probe children of the CLIs run at once. One detection asks about a
 * dozen (a version, a sign-in and an update question per CLI), and a window
 * coming back asks again: all at once they cost a few hundred percent of CPU
 * for seconds, and a pair at a time costs the same work spread thin.
 */
export const CLI_PROBE_CONCURRENCY = 2;

/**
 * Runs one probe child once a slot is free. Wrap only the child itself, never
 * a wait on another probe: a probe holding a slot while it waits for one would
 * stop the rest.
 */
export const inProbeSlot = createLimit(CLI_PROBE_CONCURRENCY);
