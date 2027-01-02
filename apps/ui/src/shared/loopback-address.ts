const LOOPBACK_HOST =
  /^(?:localhost|.+\.localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\])\.?$/;

/** Whether the web address names the very computer that opens it. */
export function isLoopbackAddress(address: string): boolean {
  try {
    const { protocol, hostname } = new URL(address);
    return /^(?:https?|wss?):$/.test(protocol) && LOOPBACK_HOST.test(hostname);
  } catch {
    return false;
  }
}
