import type { HostPluginProposal } from '../chat.types';

/** A whole `save_plugin` proposal of a plugin with a view, with `change` over it. */
export function pluginProposal(
  change: Partial<HostPluginProposal> = {},
): HostPluginProposal {
  return {
    id: '6f0c1a52-3f0b-4a43-9d56-2f1b1c9d7e10',
    filesHash: 'a'.repeat(64),
    slug: 'prod-deploys',
    name: 'Prod deploys',
    text: 'name: Prod deploys\ncommand: echo 2\n',
    previousText: null,
    baseHash: null,
    command: 'echo 2',
    folders: ['/srv/deploys'],
    refreshMinutes: 5,
    timeoutSeconds: 30,
    buttons: [],
    view: [{ id: 'root', component: 'Column', children: [] }],
    page: null,
    sites: [],
    files: [
      {
        path: 'plugin.yaml',
        size: 36,
        change: 'new',
        kind: 'text',
        hidden: [],
      },
    ],
    summary: null,
    places: [],
    placesKeptOff: [],
    agent: null,
    schedule: null,
    message: null,
    sample: null,
    ...change,
  };
}
