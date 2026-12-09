import { createContext } from 'react';

import type { DaemonApis } from '../daemon-api';
import type { ToolUsageClient } from './use-tool-usage';

/** The stats reads a settings group draws from; the page that mounts the group provides them. */
export interface StatsSource {
  api: DaemonApis['stats'] | null;
  client: ToolUsageClient | null;
}

export const StatsSourceContext = createContext<StatsSource>({
  api: null,
  client: null,
});
