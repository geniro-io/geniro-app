import { Inject, Injectable } from '@nestjs/common';

import {
  type KeychainCommandRunner,
  KeychainStore,
} from '../../agents/utils/keychain-store';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  MCP_KEYCHAIN_SERVICE,
  MCP_REGISTRY_COMMAND_RUNNER,
  type McpSecretBundle,
} from '../mcp-registry.types';

/**
 * One Keychain item per registry server: service `geniro.mcp`, account the
 * server id (`global/<name>`, `project/<projectId>/<name>`), the value base64
 * of a {@link McpSecretBundle} so the `security -i` line stays inert.
 */
@Injectable()
export class McpSecretsService {
  private readonly store: KeychainStore;

  constructor(@Inject(MCP_REGISTRY_COMMAND_RUNNER) run: KeychainCommandRunner) {
    this.store = new KeychainStore(run, {
      service: MCP_KEYCHAIN_SERVICE,
      what: 'MCP server secrets',
      code: 'MCP_KEYCHAIN',
      accountName: 'MCP server id',
      account: /^(?:global|project\/[A-Za-z0-9-]{1,64})\/[a-z0-9]+(?:[-_][a-z0-9]+)*$/,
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

  /** Add or replace these values, keeping every other value the item holds. */
  async putSecrets(
    id: string,
    values: { env?: Record<string, string>; headers?: Record<string, string> },
  ): Promise<void> {
    const current = (await this.read(id)) ?? {};
    const next: McpSecretBundle = {
      ...current,
      secrets: {
        env: { ...current.secrets?.env, ...values.env },
        headers: { ...current.secrets?.headers, ...values.headers },
      },
    };
    registerBundle(next);
    await this.store.write(
      id,
      Buffer.from(JSON.stringify(next), 'utf8').toString('base64'),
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
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as McpSecretBundle)
      : {};
  } catch {
    return {};
  }
}

function registerBundle(bundle: McpSecretBundle): void {
  for (const value of [
    ...Object.values(bundle.secrets?.env ?? {}),
    ...Object.values(bundle.secrets?.headers ?? {}),
  ]) {
    registerSecret(value, 'MCP server secret');
  }
}
