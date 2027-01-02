import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { environment } from '../../../environments';

/** Refuses every connection: a stand that was given no fakes reaches no vendor. */
const NOWHERE = 'http://127.0.0.1:9';

/** Where a stand plays OpenAI, or null off a stand. */
export function standOpenAi(): { issuer: string; api: string } | null {
  if (!environment.standMode) {
    return null;
  }
  const named = inFolder('openai');
  const origin = named === null ? NOWHERE : readFileSync(named, 'utf8').trim();
  return { issuer: origin, api: `${origin}/v1` };
}

/** No name on the internet can be this one (RFC 6761). */
const STAND_SIGN_IN_HOST = 'sign-in.example.test';

/** Where the sign-in pages of a CLI stand; a stand plays them all at one more. */
export function signInHosts(vendor: readonly string[]): readonly string[] {
  return environment.standMode ? [...vendor, STAND_SIGN_IN_HOST] : vendor;
}

/** Whether the installers of agent apps may be fetched: a stand with no fakes has a machine fetch none. */
export function mayInstallAgents(): boolean {
  return !environment.standMode || environment.standVendors !== null;
}

/**
 * A program of the Mac this daemon may run for a sign-in: on a stand the fake of
 * that name or null, so no stand reads the user's own login or opens their
 * browser.
 */
export function vendorProgram(name: string, real: string): string | null {
  return environment.standMode ? inFolder(name) : real;
}

function inFolder(name: string): string | null {
  const { standVendors } = environment;
  const path = standVendors === null ? null : join(standVendors, name);
  return path !== null && existsSync(path) ? path : null;
}
