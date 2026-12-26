/**
 * The daemon route a plugin's page is served from: the page's id, a UUID, and
 * its own 256-bit key as the only parameter.
 *
 * TWIN PARSER: the daemon's plugin page controller (`@Controller('v1/plugin-pages')`)
 * serves it. The window's frame guard, the LAN gateway and the picture window
 * admit exactly this shape.
 */
const PLUGIN_PAGE_PATH =
  /^\/v1\/plugin-pages\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\?key=[0-9a-f]{64}$/;

/** Whether `path`, query included, is a plugin page under its key. */
export function isPluginPagePath(path: string): boolean {
  return PLUGIN_PAGE_PATH.test(path);
}
