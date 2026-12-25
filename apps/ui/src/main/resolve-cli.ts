import type { CliKind, CliNotice } from '../shared/contracts';
import { descriptorFor } from './agents/agent-descriptors';
import { probeEnv } from './probe-env';
import { resolveBinary } from './resolve-binary';

/** {@link resolveBinary} for an agent: a program that only took the CLI's name is passed over. */
export function resolveCli(kind: CliKind, pinned?: string): string | null {
  const { isForeignBinary } = descriptorFor(kind);
  return resolveBinary(kind, pinned, (path) => !isForeignBinary?.(path));
}

/** Why a CLI that {@link resolveCli} did not find reads as not installed, when it has something to say. */
export function foreignNotice(
  kind: CliKind,
  pinned?: string,
): CliNotice | null {
  const { isForeignBinary, foreignNotice: notice } = descriptorFor(kind);
  const held = resolveBinary(kind, pinned);
  return held !== null && isForeignBinary?.(held)
    ? (notice?.(probeEnv(kind)) ?? null)
    : null;
}
