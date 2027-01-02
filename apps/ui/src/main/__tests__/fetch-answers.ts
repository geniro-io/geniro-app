import { vi } from 'vitest';

/** A daemon that answers every request with `status` and `body`. */
export function answeringJson(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    } as Response),
  );
}

export function textReply(status: number, body = ''): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
    json: async () => JSON.parse(body) as unknown,
  } as Response;
}

export function answeringStatus(status: number): typeof fetch {
  return vi.fn(async () => new Response(null, { status }));
}
