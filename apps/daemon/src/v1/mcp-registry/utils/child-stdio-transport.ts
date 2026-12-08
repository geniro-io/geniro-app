import type { ChildProcess } from 'node:child_process';

import {
  ReadBuffer,
  serializeMessage,
} from '@modelcontextprotocol/sdk/shared/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';

/**
 * An MCP client transport over the pipes of a child the daemon spawned itself.
 * The SDK's own stdio transport spawns its child out of reach of the child
 * journal and the shutdown hooks, so command servers never use it.
 */
export class ChildStdioTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;

  private readonly buffer = new ReadBuffer();
  private closed = false;

  constructor(private readonly child: ChildProcess) {}

  start(): Promise<void> {
    const { stdout, stdin } = this.child;
    if (stdout === null || stdin === null) {
      return Promise.reject(new Error('the server process has no pipes'));
    }
    stdout.on('data', (chunk: Buffer) => {
      this.buffer.append(chunk);
      this.drain();
    });
    stdin.on('error', (error) => this.onerror?.(error));
    this.child.once('error', (error) => {
      this.onerror?.(error);
      this.finish();
    });
    this.child.once('exit', () => this.finish());
    return this.child.pid === undefined ? this.spawned() : Promise.resolve();
  }

  /** Waits for the spawn, so a command that does not start fails the connection with its own error, not a closed one. */
  private spawned(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.child.once('spawn', resolve);
      this.child.once('error', reject);
    });
  }

  send(message: JSONRPCMessage): Promise<void> {
    const stdin = this.child.stdin;
    if (this.closed || stdin === null || !stdin.writable) {
      return Promise.reject(new Error('the server process has gone'));
    }
    return new Promise((resolve) => {
      if (stdin.write(serializeMessage(message))) {
        resolve();
      } else {
        stdin.once('drain', () => resolve());
      }
    });
  }

  close(): Promise<void> {
    this.finish();
    return Promise.resolve();
  }

  private drain(): void {
    for (;;) {
      let message: JSONRPCMessage | null;
      try {
        message = this.buffer.readMessage();
      } catch (error) {
        this.onerror?.(
          error instanceof Error ? error : new Error(String(error)),
        );
        continue;
      }
      if (message === null) {
        return;
      }
      this.onmessage?.(message);
    }
  }

  private finish(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.buffer.clear();
    this.onclose?.();
  }
}
