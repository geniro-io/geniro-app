import { createContext } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import type { DaemonClient } from '../daemon-client';
import type { SettingsSection } from '../settings/settings-sections';

/** What a plugin's message needs of the app round the chat it is drawn in. */
export interface PluginHost {
  client: Pick<
    DaemonClient,
    | 'onPluginsChanged'
    | 'onCommandCenterChanged'
    | 'onDisconnect'
    | 'onReconnect'
  > | null;
  onOpenMcpServers: () => void;
  onOpenSettings: (section: SettingsSection) => void;
}

export const PluginHostContext = createContext<PluginHost | null>(null);

/** The projects a message's items belong to, in the manager's colours. */
export interface PluginProjects {
  projects: readonly { id: string; name: string; folder: string }[];
  colors: ReadonlyMap<string, ProfileColor> | null;
}

export const NO_PLUGIN_PROJECTS: PluginProjects = {
  projects: [],
  colors: null,
};
export const PluginProjectsContext =
  createContext<PluginProjects>(NO_PLUGIN_PROJECTS);
