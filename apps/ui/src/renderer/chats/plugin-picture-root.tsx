import { type ComponentType, useEffect, useState } from 'react';

import {
  PLUGIN_SAMPLE_EVENT,
  PLUGIN_SAMPLE_GLOBAL,
  type PluginPictureRoute,
} from '../../shared/artifact-preview-route';
import { PREVIEW_SETTLE_MS } from './artifact-preview-root';
import { PluginPageFrame } from './plugin-page-frame';
import { PluginPageUrlContext } from './plugin-page-url';

const sampleHanded = (): unknown =>
  (window as unknown as Record<string, unknown>)[PLUGIN_SAMPLE_GLOBAL];

/**
 * The hidden window that pictures a plugin's page for a paired device: the page
 * on the sample main hands over, on the panel's ground, at the asked width. Once
 * its height has held still it is marked on the document, which main waits on.
 */
export function PluginPictureRoot({
  src,
  width,
}: PluginPictureRoute): React.JSX.Element {
  const [sample, setSample] = useState<unknown>(sampleHanded);
  const [height, setHeight] = useState<number | null>(null);
  const [at] = useState(() => new Date().toISOString());

  useEffect(() => {
    const take = (): void => setSample(sampleHanded);
    take();
    window.addEventListener(PLUGIN_SAMPLE_EVENT, take);
    return () => window.removeEventListener(PLUGIN_SAMPLE_EVENT, take);
  }, []);

  useEffect(() => {
    if (sample === undefined || height === null) {
      return;
    }
    const settled = setTimeout(() => {
      document.documentElement.dataset.pluginPictureReady = String(
        Math.ceil(height),
      );
    }, PREVIEW_SETTLE_MS);
    return () => clearTimeout(settled);
  }, [sample, height]);

  return (
    <PluginPageUrlContext.Provider value={() => src}>
      <div className="bg-sidebar" style={{ width, height: height ?? 240 }}>
        <PluginPageFrame
          page={{ id: 'picture', key: '' }}
          title="Preview"
          fill
          reading={
            sample === undefined
              ? null
              : { data: sample, at, error: null, stale: false, presses: [] }
          }
          onHeight={setHeight}
        />
      </div>
    </PluginPageUrlContext.Provider>
  );
}

export function pluginPictureApp(route: PluginPictureRoute): ComponentType {
  return function PluginPictureApp() {
    return <PluginPictureRoot {...route} />;
  };
}
