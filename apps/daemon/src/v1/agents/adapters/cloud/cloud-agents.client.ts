import { z } from 'zod';

import { type ServerSentEvent, serverSentEvents } from './utils/sse';

const REQUEST_TIMEOUT_MS = 30_000;
/** The vendor sends a heartbeat well within this; a stream silent for longer is dead. */
const STREAM_SILENCE_MS = 90_000;

const RunStatusSchema = z.enum([
  'CREATING',
  'RUNNING',
  'WAITING_FOR_BACKGROUND_WORK',
  'FINISHED',
  'ERROR',
  'CANCELLED',
  'EXPIRED',
]);
export type CloudRunStatus = z.infer<typeof RunStatusSchema>;

const GitSchema = z.object({
  branches: z
    .array(
      z.object({
        branch: z.string().nullish(),
        prUrl: z.string().nullish(),
      }),
    )
    .default([]),
});

const RunSchema = z.object({
  id: z.string(),
  status: RunStatusSchema,
  result: z.string().nullish(),
  durationMs: z.number().nullish(),
  git: GitSchema.nullish(),
});
export type CloudRun = z.infer<typeof RunSchema>;

/** How a run ended, from its stream's `result` event; null when it does not say. */
export function cloudResultOf(body: unknown): Omit<CloudRun, 'id'> | null {
  const result = RunSchema.omit({ id: true, result: true })
    .extend({ text: z.string().nullish() })
    .safeParse(body);
  if (!result.success) {
    return null;
  }
  const { text, ...run } = result.data;
  return { ...run, result: text };
}

const AgentSchema = z.object({
  id: z.string(),
  url: z.string().nullish(),
  latestRunId: z.string().nullish(),
});

const StartedSchema = z.object({ agent: AgentSchema, run: RunSchema });

/** A message to an agent at work: into its run, behind it, or a run of its own. */
const SentSchema = z.object({
  delivery: z.enum(['steered', 'queued']).nullish(),
  /** The run that took the message. */
  runId: z.string().nullish(),
  /** An ordinary message answers with its own new run. */
  run: z.object({ id: z.string() }).nullish(),
});

const RunsSchema = z.object({
  items: z.array(z.object({ id: z.string() })).default([]),
});

const UsageSchema = z.object({
  runs: z
    .array(
      z.object({
        id: z.string(),
        usage: z.object({
          inputTokens: z.number().default(0),
          outputTokens: z.number().default(0),
          cacheWriteTokens: z.number().default(0),
          cacheReadTokens: z.number().default(0),
        }),
      }),
    )
    .default([]),
});
export type CloudRunUsage = z.infer<
  typeof UsageSchema
>['runs'][number]['usage'];

const ModelsSchema = z.object({
  items: z
    .array(z.object({ id: z.string(), displayName: z.string().nullish() }))
    .default([]),
});

const ErrorSchema = z.object({
  error: z.object({
    code: z.string().nullish(),
    message: z.string().nullish(),
  }),
});

/** A refusal in the vendor's words, or no answer at all (`status` 0). */
export class CloudApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'CloudApiError';
  }

  /** The request may have been carried out all the same. */
  get unclear(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}

export interface CloudPrompt {
  text: string;
  images: { data: string; mimeType: string }[];
}

export interface CloudAgentsClientOptions {
  baseUrl: string;
  /** The user's key, or null when none is kept. */
  key: () => Promise<string | null>;
}

/**
 * The Cloud Agents API, v1: agents that work on the vendor's machines. No SDK,
 * and no request but the ones a chat of the user's asks for.
 */
export class CloudAgentsClient {
  constructor(private readonly options: CloudAgentsClientOptions) {}

  start(input: {
    agentId: string;
    prompt: CloudPrompt;
    model: string | null;
    repositoryUrl: string | null;
    ref: string | null;
  }): Promise<z.infer<typeof StartedSchema>> {
    const { agentId, prompt, model, repositoryUrl, ref } = input;
    return this.json(StartedSchema, 'POST', '/v1/agents', {
      agentId,
      prompt: promptBody(prompt),
      ...(model === null ? {} : { model: { id: model } }),
      ...(repositoryUrl === null
        ? {}
        : {
            repos: [
              {
                url: repositoryUrl,
                ...(ref === null ? {} : { startingRef: ref }),
              },
            ],
            autoCreatePR: true,
          }),
    });
  }

  agent(agentId: string): Promise<z.infer<typeof AgentSchema>> {
    return this.json(AgentSchema, 'GET', agentPath(agentId));
  }

  async send(
    agentId: string,
    prompt: CloudPrompt,
    steer: boolean,
  ): Promise<{
    delivery: 'steered' | 'queued' | 'started';
    runId: string | null;
  }> {
    const sent = await this.json(
      SentSchema,
      'POST',
      `${agentPath(agentId)}/runs`,
      {
        prompt: promptBody(prompt),
        ...(steer ? { delivery: 'steer' } : {}),
      },
    );
    return {
      delivery: sent.delivery ?? 'started',
      runId: sent.runId ?? sent.run?.id ?? null,
    };
  }

  run(agentId: string, runId: string): Promise<CloudRun> {
    return this.json(RunSchema, 'GET', runPath(agentId, runId));
  }

  /** The run that came right after `runId`; null while there is none. */
  async runAfter(agentId: string, runId: string): Promise<string | null> {
    const { items } = await this.json(
      RunsSchema,
      'GET',
      `${agentPath(agentId)}/runs?limit=100`,
    );
    const at = items.findIndex(({ id }) => id === runId);
    return at < 1 ? null : items[at - 1]!.id;
  }

  async cancel(agentId: string, runId: string): Promise<void> {
    await this.json(z.unknown(), 'POST', `${runPath(agentId, runId)}/cancel`);
  }

  async usage(agentId: string, runId: string): Promise<CloudRunUsage | null> {
    const { runs } = await this.json(
      UsageSchema,
      'GET',
      `${agentPath(agentId)}/usage?runId=${encodeURIComponent(runId)}`,
    );
    return runs.find(({ id }) => id === runId)?.usage ?? null;
  }

  async models(): Promise<{ id: string; label: string }[]> {
    const { items } = await this.json(ModelsSchema, 'GET', '/v1/models');
    return items.map(({ id, displayName }) => ({
      id,
      label: displayName ?? id,
    }));
  }

  /** Answers when the key is good, and throws what the vendor said otherwise. */
  async check(): Promise<void> {
    await this.json(z.unknown(), 'GET', '/v1/me');
  }

  /** The events of a run after `lastEventId`; ends when the vendor ends the stream. */
  async *events(
    agentId: string,
    runId: string,
    lastEventId: string | null,
    signal: AbortSignal,
  ): AsyncGenerator<ServerSentEvent> {
    const silent = new AbortController();
    const watch = setTimeout(() => silent.abort(), STREAM_SILENCE_MS);
    try {
      const response = await this.request(
        'GET',
        `${runPath(agentId, runId)}/stream`,
        {
          signal: AbortSignal.any([signal, silent.signal]),
          headers: {
            accept: 'text/event-stream',
            ...(lastEventId === null ? {} : { 'last-event-id': lastEventId }),
          },
        },
      );
      if (response.body === null) {
        return;
      }
      try {
        for await (const event of serverSentEvents(response.body)) {
          watch.refresh();
          yield event;
        }
      } catch (error) {
        throw noAnswer(error);
      }
    } finally {
      clearTimeout(watch);
      silent.abort();
    }
  }

  private async json<T>(
    schema: z.ZodType<T>,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const response = await this.request(method, path, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body,
    });
    const answer: unknown = await response.json().catch((error: unknown) => {
      throw noAnswer(error);
    });
    const parsed = schema.safeParse(answer);
    if (!parsed.success) {
      throw new CloudApiError(
        0,
        'unread_answer',
        'The cloud gave an answer Geniro cannot read',
        { cause: parsed.error },
      );
    }
    return parsed.data;
  }

  private async request(
    method: string,
    path: string,
    {
      signal,
      body,
      headers,
    }: {
      signal: AbortSignal;
      body?: unknown;
      headers?: Record<string, string>;
    },
  ): Promise<Response> {
    const key = await this.options.key();
    if (key === null) {
      throw new CloudApiError(401, 'no_key', 'There is no API key');
    }
    const response = await fetch(new URL(path, this.options.baseUrl), {
      method,
      signal,
      // The key goes to this one address and nowhere it may be sent on to.
      redirect: 'error',
      headers: {
        authorization: `Bearer ${key}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch((error: unknown) => {
      throw noAnswer(error);
    });
    if (response.ok) {
      return response;
    }
    const said = ErrorSchema.safeParse(await response.json().catch(() => null));
    throw new CloudApiError(
      response.status,
      said.data?.error.code ?? null,
      said.data?.error.message ?? `It answered ${response.status}`,
    );
  }
}

function noAnswer(cause: unknown): CloudApiError {
  return new CloudApiError(0, null, 'It does not answer', { cause });
}

function promptBody({ text, images }: CloudPrompt): object {
  return images.length === 0 ? { text } : { text, images };
}

function agentPath(agentId: string): string {
  return `/v1/agents/${encodeURIComponent(agentId)}`;
}

function runPath(agentId: string, runId: string): string {
  return `${agentPath(agentId)}/runs/${encodeURIComponent(runId)}`;
}
