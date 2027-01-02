import { Inject, Injectable } from '@nestjs/common';

import type { SecretStore } from '../../agents/utils/keychain-store';
import {
  openSecretStore,
  type SecretsPlace,
} from '../../agents/utils/secret-file-store';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  MCP_KEYCHAIN_SERVICE,
  MCP_SECRETS_PLACE,
  type McpSecretBundle,
} from '../mcp-registry.types';

type SecretValues = NonNullable<McpSecretBundle['secrets']>;

/**
 * One Keychain item per registry server: service `geniro.mcp`, account the
 * server id (`global/<name>`, `project/<projectId>/<name>`), the value base64
 * of a {@link McpSecretBundle} so the `security -i` line stays inert.
 */
@Injectable()
export class McpSecretsService {
  private readonly store: SecretStore;

  constructor(@Inject(MCP_SECRETS_PLACE) place: SecretsPlace) {
    this.store = openSecretStore(place, {
      service: MCP_KEYCHAIN_SERVICE,
      what: 'MCP server secrets',
      code: 'MCP_KEYCHAIN',
      accountName: 'MCP server id',
      account:
        /^(?:global|project\/[A-Za-z0-9-]{1,64})\/[a-z0-9]+(?:[-_][a-z0-9]+)*$/,
      value: /^[A-Za-z0-9+/]{4,65536}={0,2}$/,
    });
  }

  async read(id: string): Promise<McpSecretBundle | null> {
    const stored = await this.store.read(id);
    if (stored === null) {
      return null;
    }
    const bundle = parseBundle(stored);
    registerBundle(bundle);
    return bundle;
  }

  /**
   * Add or replace these values. With `keep`, every other env and header
   * value the item holds is dropped unless `keep` names it; an item left with
   * nothing is deleted. `renamed` maps a new name to the one its value is
   * stored under.
   */
  async putSecrets(
    id: string,
    values: SecretValues,
    keep?: { env: readonly string[]; headers: readonly string[] },
    renamed: Required<SecretValues> = { env: {}, headers: {} },
  ): Promise<void> {
    const current = (await this.read(id)) ?? {};
    const kept = (
      stored: Record<string, string> | undefined,
      names: readonly string[] | undefined,
    ): Record<string, string> =>
      Object.fromEntries(
        Object.entries(stored ?? {}).filter(
          ([name]) => names === undefined || names.includes(name),
        ),
      );
    const carried = (
      stored: Record<string, string> | undefined,
      names: Record<string, string>,
    ): Record<string, string> =>
      Object.fromEntries(
        Object.entries(names).flatMap(([name, from]) => {
          const value = stored?.[from];
          return value === undefined ? [] : [[name, value]];
        }),
      );
    const next: McpSecretBundle = {
      ...current,
      secrets: {
        env: {
          ...kept(current.secrets?.env, keep?.env),
          ...carried(current.secrets?.env, renamed.env),
          ...values.env,
        },
        headers: {
          ...kept(current.secrets?.headers, keep?.headers),
          ...carried(current.secrets?.headers, renamed.headers),
          ...values.headers,
        },
      },
    };
    await this.write(id, next);
  }

  /** Replace the whole item; one left holding nothing is deleted. */
  async write(id: string, bundle: McpSecretBundle): Promise<void> {
    const { secrets, ...rest } = bundle;
    if (
      Object.values(rest).every((value) => value === undefined) &&
      Object.keys(secrets?.env ?? {}).length +
        Object.keys(secrets?.headers ?? {}).length ===
        0
    ) {
      await this.store.delete(id);
      return;
    }
    registerBundle(bundle);
    await this.store.write(
      id,
      Buffer.from(JSON.stringify(bundle), 'utf8').toString('base64'),
    );
  }

  /** Idempotent: an item already gone is a success. */
  delete(id: string): Promise<void> {
    return this.store.delete(id);
  }
}

function parseBundle(stored: string): McpSecretBundle {
  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(stored, 'base64').toString('utf8'),
    );
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function registerBundle(bundle: McpSecretBundle): void {
  for (const value of [
    ...Object.values(bundle.secrets?.env ?? {}),
    ...Object.values(bundle.secrets?.headers ?? {}),
    bundle.tokens?.accessToken,
    bundle.tokens?.refreshToken,
    bundle.client?.clientSecret,
  ]) {
    if (typeof value === 'string') {
      registerSecret(value, 'MCP server secret');
      // A server may repeat the key without its scheme.
      registerSecret(/^\w+ (.+)$/.exec(value)?.[1], 'MCP server secret');
    }
  }
}
