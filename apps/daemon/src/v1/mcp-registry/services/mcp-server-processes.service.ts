import { type ChildProcess, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';

import { buildChildEnv } from '../../agents/utils/child-env';
import { trackDetachedChild } from '../../agents/utils/child-journal';
import {
  createGroupTerminator,
  type GroupTerminator,
} from '../../agents/utils/kill-tree';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type { TextMask } from '../utils/mask-server-secrets';

export interface McpServerCommand {
  /** The registry id, for log lines. */
  id: string;
  command: string;
  /** The program of the server's file, where {@link command} is one of Geniro's that starts it. */
  shownAs?: string;
  args: readonly string[];
  /** The file's plain values and the Keychain's secret ones, merged. */
  env: Readonly<Record<string, string>>;
  folder: string;
}

/**
 * Owns the processes of the registry's command servers, like
 * `EmbeddingProcessService` owns its child: journaled, closed on shutdown and
 * from the pidfile and instance-lock hooks, and kept out of `ProcessRegistry`,
 * whose count would hold the daemon's idle exit for a server sitting idle.
 */
@Injectable()
export class McpServerProcesses implements OnApplicationShutdown {
  private readonly logger = new Logger(McpServerProcesses.name);
  private readonly running = new Map<ChildProcess, GroupTerminator>();
  private shuttingDown = false;

  /** `mask` takes the server's secrets out of what it writes before the log holds it. */
  start(
    server: McpServerCommand,
    mask: TextMask = redactSecrets,
  ): ChildProcess {
    if (this.shuttingDown) {
      throw new Error('the daemon is shutting down');
    }
    const child = spawn(server.command, [...server.args], {
      cwd: server.folder,
      detached: true,
      env: buildChildEnv({ ...server.env }),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const terminator = createGroupTerminator(child, {
      isGone: () => child.exitCode !== null || child.signalCode !== null,
    });
    trackDetachedChild(child, server.command);
    this.running.set(child, terminator);
    if (child.stderr !== null) {
      // Whole lines, so a secret split between two chunks is still found.
      createInterface({ input: child.stderr }).on('line', (line) =>
        this.logger.debug(`MCP server ${server.id}: ${mask(line.trimEnd())}`),
      );
    }
    child.once('error', (error) =>
      this.logger.warn(
        `MCP server ${server.id} could not start: ${mask(error.message)}`,
      ),
    );
    child.once('exit', () => {
      this.running.get(child)?.disarm();
      this.running.delete(child);
    });
    return child;
  }

  stop(child: ChildProcess): void {
    this.running.get(child)?.terminate();
  }

  onApplicationShutdown(): void {
    this.closeAll();
  }

  /** End every server process. Idempotent; the pidfile and lock hooks call it too. */
  closeAll(): void {
    this.shuttingDown = true;
    for (const terminator of this.running.values()) {
      terminator.terminate();
    }
  }
}
