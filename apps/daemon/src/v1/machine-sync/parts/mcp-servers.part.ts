import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  counted,
  inLots,
  type SyncAnswer,
  type SyncedMachine,
  SyncedPart,
} from '../../machines/adapters/synced-part';
import { idSchema } from '../../machines/utils/given-rows';
import { McpTravel } from '../../mcp-registry/services/mcp-travel.service';
import { TravellingServerSchema } from '../../mcp-registry/utils/mcp-travel';
import { HomeStores } from '../services/home-stores.service';

/** The fact that says which servers stand here from a Mac, and as what. */
const GIVEN = 'mcp-servers';

const PlaceSchema = z.object({
  project: idSchema.nullable(),
  name: z.string().max(100),
});
const StandingSchema = PlaceSchema.extend({ mark: z.string().max(100) });
type Standing = z.infer<typeof StandingSchema>;

const thereSchema = z.object({
  servers: z.array(
    StandingSchema.extend({
      lacks: z
        .string()
        .nullable()
        .describe('The program it is started with and the machine has not'),
    }),
  ),
});
type There = z.infer<typeof thereSchema>;

const givenSchema = z.object({
  servers: z.array(TravellingServerSchema),
  gone: z.array(PlaceSchema),
});
type Given = z.infer<typeof givenSchema>;

/** Geniro's MCP servers, with their keys. */
@Injectable()
export class McpServersPart extends SyncedPart<There, Given> {
  readonly id = 'mcp-servers';
  readonly title = 'MCP servers and keys';
  readonly thereSchema = thereSchema;
  readonly givenSchema = givenSchema;

  constructor(
    private readonly homes: HomeStores,
    private readonly travel: McpTravel,
  ) {
    super();
  }

  async read(home: string): Promise<There> {
    const servers: There['servers'] = [];
    for (const given of await this.given(home)) {
      const standing = await this.travel.standing(home, given);
      if (standing !== null) {
        servers.push({ ...given, ...standing });
      }
    }
    return { servers };
  }

  async take(home: string, { servers, gone }: Given): Promise<void> {
    const given = new Map(
      (await this.given(home)).map((one) => [keyOf(one), one]),
    );
    const note = (mark: (server: Given['servers'][number]) => string) => {
      for (const server of servers) {
        const place = { project: server.project, name: server.file.name };
        given.set(keyOf(place), { ...place, mark: mark(server) });
      }
    };
    // Known before it stands, so that a removal misses none; its mark comes once it does.
    note(() => '');
    await this.setGiven(home, [...given.values()]);
    for (const server of servers) {
      await this.travel.lay(home, server);
    }
    note(({ mark }) => mark);
    for (const place of gone) {
      if (given.delete(keyOf(place))) {
        await this.travel.remove(home, place);
      }
    }
    await this.setGiven(home, [...given.values()]);
  }

  override async erase(home: string): Promise<string[]> {
    for (const place of await this.given(home)) {
      await this.travel.remove(home, place);
    }
    await this.setGiven(home, []);
    return [];
  }

  async answer(
    there: There,
    { name, projects, chats }: SyncedMachine,
  ): Promise<SyncAnswer<Given>> {
    const { servers, unsure, stayed, again } = await this.travel.sharedWith(
      projects.map(({ id }) => id),
      chats > 0,
    );
    const standing = new Map(there.servers.map((one) => [keyOf(one), one]));
    const unsureOf = new Set(unsure.map(keyOf));
    const wanted = new Set([
      ...servers.map(({ project, file }) =>
        keyOf({ project, name: file.name }),
      ),
      ...unsureOf,
    ]);
    const gone = there.servers
      .filter((one) => !wanted.has(keyOf(one)))
      .map(({ project, name: server }) => ({ project, name: server }));
    const lots = inLots(
      servers.filter(({ project, file, mark }) => {
        const key = keyOf({ project, name: file.name });
        const stands = standing.get(key);
        // One whose keys cannot be read now stays as it is there.
        return (
          stands?.mark !== mark &&
          !(unsureOf.has(key) && stands !== undefined && stands.mark !== '')
        );
      }),
    );
    const lacks = new Set(
      there.servers.flatMap((one) => (one.lacks === null ? [] : [keyOf(one)])),
    );
    const ready = servers.filter(
      ({ project, file }) =>
        file.enabled && !lacks.has(keyOf({ project, name: file.name })),
    );
    const lacking = there.servers.flatMap(({ name: server, lacks }) =>
      lacks === null ? [] : [`${server} needs ${lacks}, not on ${name}.`],
    );
    return {
      gives: lots
        .map((lot, at) => ({ servers: lot, gone: at === 0 ? gone : [] }))
        .filter((lot) => lot.servers.length + lot.gone.length > 0),
      holds: ready.length === 0 ? null : counted(ready.length, 'server'),
      stayed: [...new Set([...stayed, ...lacking])],
      again,
    };
  }

  onChanged(listener: () => void): () => void {
    return this.travel.onChanged(listener);
  }

  private async given(home: string): Promise<Standing[]> {
    const known = await (await this.homes.open(home)).fact(GIVEN);
    return known === null
      ? []
      : z.array(StandingSchema).parse(JSON.parse(known));
  }

  private async setGiven(
    home: string,
    given: readonly Standing[],
  ): Promise<void> {
    await (await this.homes.open(home)).setFact(GIVEN, JSON.stringify(given));
  }
}

function keyOf({
  project,
  name,
}: {
  project: string | null;
  name: string;
}): string {
  return `${project ?? ''}/${name}`;
}
