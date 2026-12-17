import type { UpdateChannel, UpdateState } from '../../shared/contracts';
import { isPrerelease } from '../../shared/version';

export const UPDATE_CHANNEL_LABEL: Record<UpdateChannel, string> = {
  stable: 'Stable',
  beta: 'Beta',
};

export const UPDATE_CHANNEL_OPTIONS = (
  Object.keys(UPDATE_CHANNEL_LABEL) as UpdateChannel[]
).map((id) => ({ id, label: UPDATE_CHANNEL_LABEL[id] }));

/**
 * The line under the Update channel row: the version this app runs, whether it
 * is a stable or a beta build, and the channel picked,
 * or, for a beta the Stable channel cannot leave yet, that it stays there until
 * a stable release includes it.
 */
export function updateChannelNote(
  channel: UpdateChannel,
  appVersion: string | null,
  state: UpdateState | null,
): string | null {
  if (!appVersion) {
    return null;
  }
  const held = state?.heldBeta ?? null;
  if (channel === 'stable' && held !== null && isPrerelease(appVersion)) {
    const latest = held.latestStable === null ? '' : ` (${held.latestStable})`;
    return `You are on ${appVersion}, newer than the latest stable${latest}. Geniro stays on it, gets no more betas, and moves to the next stable release that includes it.`;
  }
  const build = isPrerelease(appVersion) ? 'beta' : 'stable';
  return `This app: ${appVersion} (${build} build) · ${UPDATE_CHANNEL_LABEL[channel]} channel`;
}
