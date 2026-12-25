/**
 * A stand that `scripts/stand/boot.mjs` starts names its launch here, so
 * `scripts/stand/cdp.mjs` can ask the page it drives whose launch it is before
 * it sends anything: a port, a URL or a pid alone has belonged to someone
 * else's stand. Read only beside a userData override, so a user's own app,
 * which has neither, reports none.
 */
export const STAND_LAUNCH_ENV = 'GENIRO_STAND_LAUNCH';

export const STAND_LAUNCH_ID = /^stand-[0-9a-f]{16}$/;

export function readStandLaunch(
  env: Record<string, string | undefined>,
): string | null {
  const id = env[STAND_LAUNCH_ENV]?.trim();
  if (!id || !STAND_LAUNCH_ID.test(id) || !env.GENIRO_UI_USER_DATA?.trim()) {
    return null;
  }
  return id;
}
