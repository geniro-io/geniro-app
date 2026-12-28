import { useEffect } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import type { DaemonClient, PluginsChangedEvent } from '../daemon-client';
import { plural } from '../plural';

type PluginNews = NonNullable<PluginsChangedEvent['message']>;

/** A banner names the plugin and how much it wrote, never a word of it: the text came from letters anyone can send. */
export function postPluginNotice(
  { name, items }: PluginNews,
  watched: boolean,
): void {
  void window.geniro
    .notify({
      kind: 'plugin',
      runId: '',
      title: name,
      body:
        items === 0
          ? 'It needs you: see the Manager’s chat'
          : `${plural(items, 'item', 'items')} in the Manager’s chat`,
      ...(watched ? { watched: true } : {}),
    })
    .catch((err: unknown) => {
      console.error('failed to post a notification', err);
    });
}

/**
 * Announce each message a plugin writes to the manager, but for one the user is
 * watching arrive. Mounted by the desktop shell only: a paired phone never posts.
 */
export function usePluginNotifications({
  client,
  watching,
  post = postPluginNotice,
}: {
  client: Pick<DaemonClient, 'onPluginsChanged'> | null;
  /** Whether the manager's chat is what the user looks at. */
  watching: () => boolean;
  post?: typeof postPluginNotice;
}): void {
  const announce = useLatestCallback(
    ({ message }: PluginsChangedEvent): void => {
      if (message !== undefined) {
        post(message, watching());
      }
    },
    [post, watching],
  );
  useEffect(() => client?.onPluginsChanged(announce), [client, announce]);
}
