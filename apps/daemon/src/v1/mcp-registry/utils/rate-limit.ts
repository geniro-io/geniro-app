/** The ways a server says it was asked too often; a rate limit it only mentions, such as an argument's name, is none of them. */
const RATE_LIMITED: readonly RegExp[] = [
  /rate[\s_-]*limited/i,
  /rate[\s_-]*limits?[\s_-]*(?:error|(?:(?:was|is|has been)\s+)?(?:exceeded|reached|hit))\b/i,
  /\b(?:exceed(?:ed|s|ing)?|hit|reached|over)\b[^.\n]{0,40}\brate[\s_-]*limit/i,
  /\brate exceeded\b/i,
  /too many requests/i,
  /\bthrottled\b|throttling[\s_]*(?:exception|error)/i,
  /\b(?:http|status(?: code)?)[\s:=]*429\b/i,
];

const RETRY_AFTER =
  /retry[\s_-]*after["']?\s*[:=]?\s*["']?(\d+(?:\.\d+)?)\s*(ms\b|milliseconds?\b)?/i;

/**
 * How long a failed call's text asks to wait before the next one — null when
 * it names no time — or null altogether when the text is no rate limit.
 */
export function rateLimitOf(
  text: string,
): { retryAfterMs: number | null } | null {
  if (!RATE_LIMITED.some((wording) => wording.test(text))) {
    return null;
  }
  const [, amount, unit] = RETRY_AFTER.exec(text) ?? [];
  return {
    retryAfterMs:
      amount === undefined
        ? null
        : Math.ceil(Number(amount) * (unit === undefined ? 1000 : 1)),
  };
}

/** A `Retry-After` header as seconds, whether it came as seconds or as a date. */
function secondsOf(header: string | null): number | null {
  if (header === null || header.trim() === '') {
    return null;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds);
  }
  const at = Date.parse(header);
  return Number.isNaN(at)
    ? null
    : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/**
 * `fetch` for a registry server: a 429's `Retry-After` header is written ahead
 * of its body, since the SDK's error carries the body and none of the headers.
 */
export async function fetchKeepingRetryAfter(
  url: string | URL,
  init?: RequestInit,
): Promise<Response> {
  const response = await fetch(url, init);
  const after =
    response.status === 429
      ? secondsOf(response.headers.get('retry-after'))
      : null;
  if (after === null) {
    return response;
  }
  const body = await response.text().catch(() => '');
  return new Response(`Retry-After: ${after}\n${body}`, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
