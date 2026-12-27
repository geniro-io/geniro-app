import { describe, expect, it } from 'vitest';

import {
  parsePluginPictureHash,
  pluginPictureHash,
  type PluginPictureRoute,
} from './artifact-preview-route';

const PAGE = `/v1/plugin-pages/0f8fad5b-d9cb-469f-a165-70867728950e?key=${'a'.repeat(64)}`;
const ROUTE: PluginPictureRoute = {
  src: `http://127.0.0.1:47615${PAGE}`,
  theme: 'dark',
  width: 366,
};

describe('the route a plugin’s page is pictured at', () => {
  it('reads back what main asked for', () => {
    expect(parsePluginPictureHash(`#${pluginPictureHash(ROUTE)}`)).toEqual(
      ROUTE,
    );
  });

  it.each<[string, PluginPictureRoute]>([
    [
      'another route of the daemon',
      { ...ROUTE, src: 'http://127.0.0.1:47615/v1/chats' },
    ],
    ['a page without its key', { ...ROUTE, src: ROUTE.src.split('?')[0]! }],
    [
      'a page that is not served over http',
      { ...ROUTE, src: `file://${PAGE}` },
    ],
    ['a width no picture has', { ...ROUTE, width: 0 }],
  ])('refuses %s', (_case, route) => {
    expect(parsePluginPictureHash(pluginPictureHash(route))).toBeNull();
  });
});
