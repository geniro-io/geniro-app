import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';

import { MachineClient } from '../../machines/services/machine-client.service';
import type { OpenLink } from '../../machines/services/machine-links.service';
import type { PlaceSource } from '../../machines/utils/machine-state';

/** A first chat may have the whole repository to fetch. */
const PLACE_TIMEOUT_MS = 15 * 60_000;

/** TWIN: what `placeChat` answers, `apps/ui/src/main/machine-chats/chat-place.ts`. */
const placedSchema = z.object({
  cwd: z.string().min(1),
  projectId: z.string().nullable(),
  startSha: z.string().nullable(),
});
export type PlacedChat = z.infer<typeof placedSchema>;

/** Where a chat works on its machine. That machine's own process runs git; its daemon runs none. */
@Injectable()
export class MachinePlacementService {
  private readonly logger = new Logger(MachinePlacementService.name);

  constructor(private readonly client: MachineClient) {}

  /** The chat's folder, cut from its repository; the same one for the same chat. */
  async place(
    link: OpenLink,
    runId: string,
    source: PlaceSource,
  ): Promise<PlacedChat> {
    return placedSchema.parse(
      await this.client.call(
        link,
        'geniro:placeMachineChat',
        [{ runId, ...source }],
        { guest: false, timeoutMs: PLACE_TIMEOUT_MS },
      ),
    );
  }

  /** The chat is over there: its folder goes, unless it holds work that would be lost. That machine looks again by itself. */
  async release(link: OpenLink, runId: string): Promise<void> {
    await this.client
      .call(link, 'geniro:releaseMachineChat', [runId], { guest: false })
      .catch((error: unknown) => {
        this.logger.warn(
          `the folder of ${runId} stays on its machine: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
  }
}
