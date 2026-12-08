import { Plug, RefreshCw } from 'lucide-react';
import { useState } from 'react';

import { EmptyState } from '../components/empty-state';
import { ErrorBanner } from '../components/error-banner';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { Button } from '../components/ui/button';
import type { DaemonClient } from '../daemon-client';
import { isRemoteRuntime } from '../remote/remote-session';
import {
  type CliProfileDir,
  readCliProfileDirs,
  type TeamsClient,
} from './cli-profile-dirs';
import { McpAddServerSheet } from './mcp-add-server-sheet';
import { McpCliBanner } from './mcp-cli-banner';
import { McpNeedsCard } from './mcp-server-card';
import type { McpAddInitial } from './mcp-server-draft';
import { needOf } from './mcp-server-needs';
import { McpAddTile, McpReadyTile } from './mcp-server-tile';
import {
  McpRegistryOverlays,
  type McpRegistryPageClient,
  useMcpRegistryController,
} from './use-mcp-registry-controller';

export type { McpRegistryPageClient } from './use-mcp-registry-controller';

/**
 * Settings → MCP servers: the servers that wait on the user first, each as a
 * card with why and the one action that moves it on; then the ready ones as
 * tiles whose details open in the side panel; then one line for the servers
 * the CLIs still run themselves, which opens the move window.
 */
export function McpRegistrySettings({
  api,
  teams = null,
  client = null,
  remote = isRemoteRuntime(),
  readProfiles = readCliProfileDirs,
  onOpenMigration,
  addRequest = null,
  onAddRequestDone,
}: {
  api: McpRegistryPageClient | null;
  teams?: TeamsClient | null;
  client?: DaemonClient | null;
  remote?: boolean;
  /** The CLI profiles discovery reads beside each CLI's default one — memory import's set. */
  readProfiles?: (teams: TeamsClient | null) => Promise<CliProfileDir[]>;
  /** Opens the window that moves the CLIs' servers; absent on a paired phone. */
  onOpenMigration?: () => void;
  /** Opens Add server filled in from elsewhere, e.g. a CLI server the move window could not copy. */
  addRequest?: McpAddInitial | null;
  onAddRequestDone?: () => void;
}): React.JSX.Element {
  const [adding, setAdding] = useState(false);
  const controller = useMcpRegistryController({
    api,
    teams,
    client,
    readProfiles,
  });
  const { servers, discovered, error, setError, actions, checking, copying } =
    controller;

  const list = servers ?? [];
  const needs = list.flatMap((server) => {
    const need = needOf(server);
    return need === null ? [] : [{ server, need }];
  });
  const ready = list.filter((server) => needOf(server) === null);
  const takenNames = new Set(list.map((server) => server.name));
  const canAdd = !remote;
  const nothing =
    servers !== null &&
    servers.length === 0 &&
    discovered !== null &&
    discovered.servers.length === 0;

  return (
    <SettingsGroups>
      {error === null ? null : (
        <ErrorBanner message={error} onDismiss={() => setError(null)} />
      )}

      {needs.length === 0 ? null : (
        <SettingsGroup
          title="Needs you"
          count={needs.length}
          hint="Servers that wait on you before an agent can use them.">
          <ul
            aria-label="Servers that need you"
            className="grid grid-cols-1 gap-[10px] @lg:grid-cols-2 @4xl:grid-cols-3">
            {needs.map(({ server, need }) => (
              <McpNeedsCard
                key={server.id}
                server={server}
                need={need}
                checking={checking.has(server.id)}
                copying={copying.has(server.id)}
                remote={remote}
                api={api}
                actions={actions}
              />
            ))}
          </ul>
        </SettingsGroup>
      )}

      {nothing ? (
        <EmptyState
          icon={<Plug className="size-[18px]" />}
          heading="No servers yet"
          actions={
            canAdd ? (
              <Button
                type="button"
                size="sm"
                disabled={api === null}
                title="Add a server to Geniro’s list"
                onClick={() => setAdding(true)}>
                Add server
              </Button>
            ) : undefined
          }>
          Add one, and every agent can use it, whatever its CLI.
        </EmptyState>
      ) : servers === null || (ready.length === 0 && !canAdd) ? null : (
        <SettingsGroup
          title={
            ready.every((server) => server.status === 'ready')
              ? 'Ready'
              : 'Servers'
          }
          count={ready.length === 0 ? null : ready.length}
          hint="Servers every agent can use now. Open one for its details."
          actions={
            list.length === 0 ? undefined : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={api === null}
                title="Connect to every server again and list what it offers"
                onClick={controller.recheckAll}>
                <RefreshCw aria-hidden="true" />
                Re-check
              </Button>
            )
          }>
          <ul
            aria-label="Ready servers"
            className="grid grid-cols-2 gap-[10px] @lg:grid-cols-3 @2xl:grid-cols-4 max-sm:grid-cols-1 max-sm:gap-0 max-sm:divide-y max-sm:divide-border max-sm:overflow-hidden max-sm:rounded-card max-sm:bg-card">
            {ready.map((server) => (
              <McpReadyTile
                key={server.id}
                server={server}
                checking={checking.has(server.id)}
                actions={actions}
              />
            ))}
            {canAdd ? (
              <McpAddTile
                disabled={api === null}
                onAdd={() => setAdding(true)}
              />
            ) : null}
          </ul>
        </SettingsGroup>
      )}

      {discovered === null ? null : (
        <McpCliBanner
          discovered={discovered}
          onOpenMigration={onOpenMigration}
        />
      )}

      <McpRegistryOverlays controller={controller} api={api} remote={remote} />

      {(adding || addRequest !== null) && api !== null ? (
        <McpAddServerSheet
          api={api}
          takenNames={takenNames}
          readProfiles={controller.profilesOf}
          initial={addRequest ?? undefined}
          onAdded={(problem) => {
            setAdding(false);
            onAddRequestDone?.();
            if (problem !== null) {
              setError(problem);
            }
            controller.readAll();
          }}
          onClose={() => {
            setAdding(false);
            onAddRequestDone?.();
          }}
        />
      ) : null}
    </SettingsGroups>
  );
}
