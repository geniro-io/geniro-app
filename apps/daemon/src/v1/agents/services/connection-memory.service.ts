import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { InternalException } from '@packages/common';
import { z } from 'zod';

import { environment } from '../../../environments';
import { atomicWriteSync } from '../../../utils/atomic-file';
import { type AgentKind, AgentKindSchema } from '../../runs/runs.types';

/** `<userData>/` file of what Geniro remembers of the connections agent apps list. */
export const CONNECTION_MEMORY_FILE_NAME = 'mcp-servers/connection-memory.json';

const ConnectionRefSchema = z.object({
  agent: AgentKindSchema,
  configDir: z.string().nullable(),
  name: z.string(),
});
/** One connection as one account lists it. */
export type ConnectionRef = z.infer<typeof ConnectionRefSchema>;

const FileSchema = z.object({
  version: z.literal(1),
  /** What the user said is one connection, or is not: equal ids are one. */
  said: z.array(ConnectionRefSchema.extend({ id: z.string() })),
  /** What was seen working once, by account. */
  worked: z.array(
    z.object({
      agent: AgentKindSchema,
      configDir: z.string().nullable(),
      names: z.array(z.string()),
    }),
  ),
});
type FileContent = z.infer<typeof FileSchema>;

const isRef = (a: ConnectionRef, b: ConnectionRef): boolean =>
  a.agent === b.agent && a.configDir === b.configDir && a.name === b.name;

/**
 * Which connections of different accounts the user said are one or are not, and
 * which ones ever worked, so one that lost its sign-in is told from one nobody
 * signed in to. Names alone: no address, no command, no key.
 */
@Injectable()
export class ConnectionMemory {
  private readonly logger = new Logger(ConnectionMemory.name);
  private readonly file: string;
  private content: FileContent | null = null;

  constructor(options: { file?: string } = {}) {
    this.file =
      options.file ??
      join(environment.userDataDir, CONNECTION_MEMORY_FILE_NAME);
  }

  /** The id the user's word gave this connection, or null where they said nothing. */
  saidOf(ref: ConnectionRef): string | null {
    return this.load().said.find((entry) => isRef(entry, ref))?.id ?? null;
  }

  /** Makes these one connection, or each a connection of its own. */
  say(refs: readonly ConnectionRef[], same: boolean): void {
    const content = this.load();
    const one = randomUUID();
    this.save({
      ...content,
      said: [
        ...content.said.filter(
          (entry) => !refs.some((ref) => isRef(entry, ref)),
        ),
        ...refs.map(({ agent, configDir, name }) => ({
          agent,
          configDir,
          name,
          id: same ? one : randomUUID(),
        })),
      ],
    });
  }

  everWorked({ agent, configDir, name }: ConnectionRef): boolean {
    return this.workedOn(agent, configDir).includes(name);
  }

  /** Remembers what works now. Never throws: a listing is worth more than the note. */
  noteWorking(
    agent: AgentKind,
    configDir: string | null,
    names: readonly string[],
  ): void {
    const known = this.workedOn(agent, configDir);
    const fresh = names.filter((name) => !known.includes(name));
    if (fresh.length === 0) {
      return;
    }
    const content = this.load();
    try {
      this.save({
        ...content,
        worked: [
          ...content.worked.filter(
            (entry) => entry.agent !== agent || entry.configDir !== configDir,
          ),
          { agent, configDir, names: [...known, ...fresh].sort() },
        ],
      });
    } catch (err) {
      this.logger.warn(err instanceof Error ? err.message : String(err));
    }
  }

  private workedOn(
    agent: AgentKind,
    configDir: string | null,
  ): readonly string[] {
    return (
      this.load().worked.find(
        (entry) => entry.agent === agent && entry.configDir === configDir,
      )?.names ?? []
    );
  }

  private save(content: FileContent): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      atomicWriteSync(this.file, `${JSON.stringify(content, null, 2)}\n`);
    } catch (err) {
      throw new InternalException(
        'CONNECTION_MEMORY_NOT_SAVED',
        `${this.file} could not be written: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    this.content = content;
  }

  private load(): FileContent {
    this.content ??= this.read();
    return this.content;
  }

  private read(): FileContent {
    try {
      return FileSchema.parse(JSON.parse(readFileSync(this.file, 'utf8')));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.logger.warn(
          `${this.file} cannot be read, so nothing in it is known: ${String(err)}`,
        );
      }
      return { version: 1, said: [], worked: [] };
    }
  }
}
