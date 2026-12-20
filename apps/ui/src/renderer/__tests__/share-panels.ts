import {
  type ArtifactSharing,
  IDLE_SHARE_PANEL,
  type SharePanelState,
} from '../chats/use-artifact-sharing';

/** The panel half of a fake {@link ArtifactSharing}: one in-memory panel per page, idle until patched. */
export function sharePanelsStub(): Pick<
  ArtifactSharing,
  'panelOf' | 'patchPanel'
> {
  const held = new Map<string, SharePanelState>();
  return {
    panelOf: (artifactId) => ({
      ...(held.get(artifactId) ?? IDLE_SHARE_PANEL),
      key: artifactId,
    }),
    patchPanel: (key, patch) => {
      held.set(key, { ...(held.get(key) ?? IDLE_SHARE_PANEL), ...patch });
    },
  };
}
