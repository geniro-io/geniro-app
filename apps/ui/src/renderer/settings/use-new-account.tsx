import { useMemo, useState } from 'react';

import {
  type CliKind,
  type ConfigProfile,
  MAX_CONFIG_PROFILES,
} from '../../shared/contracts';
import { mcpConfigActions } from '../chats/mcp-config-actions';
import { useLatestCallback } from '../components/use-latest-callback';
import type { DaemonApis } from '../daemon-api';
import { newConfigProfile } from './config-profiles';
import {
  type McpSource,
  type McpSourceDocument,
  withCopiedMcpServers,
} from './new-config-profile';
import {
  NewConfigProfileDialog,
  type NewConfigProfileRequest,
} from './new-config-profile-dialog';

const NOT_CONNECTED = 'Geniro is not answering yet. Try again in a moment.';

/**
 * "Add account" of an agent app: asks for its name, makes a folder for it,
 * copies the picked connections there, lists it through `save` and only then
 * hands it to `onCreated`, which signs in. A copy that fails does not take the
 * account with it: it is listed and the failure goes to `onError`.
 */
export function useNewAccount({
  apis,
  profiles,
  save,
  onCreated,
  onError,
}: {
  apis: Pick<DaemonApis, 'agents'> | null;
  profiles: readonly ConfigProfile[];
  save: (created: ConfigProfile) => Promise<unknown>;
  onCreated: (kind: CliKind, dir: string) => Promise<void>;
  onError: (message: string) => void;
}): {
  ask: (kind: CliKind) => void;
  dialog: React.JSX.Element | null;
} {
  const [asked, setAsked] = useState<CliKind | null>(null);
  const sources = useMemo(
    (): McpSource[] =>
      asked === null
        ? []
        : [
            { label: 'Default', configDir: null },
            ...profiles
              .filter((profile) => profile.agent === asked)
              .map((profile) => ({
                label: profile.name,
                configDir: profile.dir,
              })),
          ],
    [asked, profiles],
  );
  const connectionsOf = (kind: CliKind, configDir: string | null) => {
    if (apis === null) {
      throw new Error(NOT_CONNECTED);
    }
    return mcpConfigActions(apis.agents, { agent: kind, configDir });
  };
  const readSource = useLatestCallback(
    async (source: McpSource): Promise<McpSourceDocument> =>
      asked === null
        ? Promise.reject(new Error('no account is being added'))
        : connectionsOf(asked, source.configDir).read(),
    [],
  );

  const create = async (
    kind: CliKind,
    request: NewConfigProfileRequest,
  ): Promise<void> => {
    if (apis === null) {
      throw new Error(NOT_CONNECTED);
    }
    if (profiles.length >= MAX_CONFIG_PROFILES) {
      throw new Error(
        `Geniro keeps at most ${MAX_CONFIG_PROFILES} accounts across all agent apps. Remove one first.`,
      );
    }
    const dir = await window.geniro.createConfigProfileDir(kind, request.name);
    let copyError: string | null = null;
    if (request.servers.length > 0) {
      try {
        const actions = connectionsOf(kind, dir);
        const target = await actions.read();
        if (target.servers === null) {
          throw new Error(target.unavailableReason ?? 'unreadable');
        }
        const { servers, added } = withCopiedMcpServers(
          target.servers,
          request.servers,
        );
        if (added.length > 0) {
          await actions.write(servers, target.version);
        }
      } catch (err) {
        copyError = err instanceof Error ? err.message : String(err);
      }
    }
    await save(
      newConfigProfile(
        kind,
        request.name,
        dir,
        profiles.filter((profile) => profile.agent === kind).length,
      ),
    );
    setAsked(null);
    await onCreated(kind, dir);
    if (copyError !== null) {
      onError(
        `${request.name} was created, but its connections were not copied: ${copyError}`,
      );
    }
  };

  return {
    ask: setAsked,
    dialog:
      asked === null ? null : (
        <NewConfigProfileDialog
          agent={asked}
          open
          sources={sources}
          readSource={readSource}
          onCreate={(request) => create(asked, request)}
          onClose={() => setAsked(null)}
        />
      ),
  };
}
