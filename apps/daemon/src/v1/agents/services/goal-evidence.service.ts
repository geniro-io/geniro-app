import { createHash } from 'node:crypto';
import { basename } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { BadRequestException, NotFoundException } from '@packages/common';

import type {
  GoalCheckKind,
  GoalShown,
  GoalsWriteOutcome,
  RunGoal,
} from '../chat.types';
import { checkKind, readShown, userDecides } from '../utils/goal-check-rules';
import { goalIdOf } from '../utils/goal-wire';
import { AttachmentStoreService } from './attachment-store.service';
import { ChatArtifactsService } from './chat-artifacts.service';
import { CodeStampService } from './code-stamp.service';
import { type CodeRead, GoalsService } from './goals.service';
import { LocalImageService } from './local-image.service';

/** What an agent sends beside its words when it says a goal is met. */
export interface GoalAttachments {
  /** The path of a picture on this Mac. */
  picture?: string;
  /** The id of a page this chat published. */
  page?: string;
}

/** What came of showing the user a goal only they confirm. */
export type ShowOutcome =
  | { status: 'waiting_for_user'; goal: RunGoal }
  | { status: 'refused'; reason: string }
  | { status: 'closed'; outcome: GoalsWriteOutcome };

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

/** Whether the bytes start as a picture does, whatever the file is called. */
function isPicture(bytes: Buffer): boolean {
  return (
    bytes.subarray(0, 4).equals(PNG) ||
    bytes.subarray(0, 3).equals(JPEG) ||
    bytes.subarray(0, 4).toString('latin1') === 'GIF8' ||
    (bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
      bytes.subarray(8, 12).toString('latin1') === 'WEBP')
  );
}

/**
 * What the user confirms a goal by: a picture or a page an agent puts before
 * them, or its words alone. It proves nothing here; only the user's close does.
 * What is shown cannot change afterwards: a picture is copied into the chat's
 * own files as it is read, a page is held at its version, and the id is made of
 * the content, so a press names exactly what was on the screen.
 */
@Injectable()
export class GoalEvidenceService {
  private readonly logger = new Logger(GoalEvidenceService.name);

  constructor(
    private readonly goals: GoalsService,
    private readonly stamps: CodeStampService,
    private readonly images: LocalImageService,
    private readonly files: AttachmentStoreService,
    private readonly artifacts: ChatArtifactsService,
  ) {}

  /**
   * An agent says a goal is met. Null leaves it to the goal's command or the
   * agent's word: nothing of it is the user's to confirm.
   */
  async show(
    runId: string,
    id: string,
    text: string,
    sent: GoalAttachments,
  ): Promise<ShowOutcome | null> {
    const wanted = id.trim().toLowerCase();
    const row = (await this.goals.checkRows(runId)).find(
      ({ goal }) => goalIdOf(goal.number) === wanted,
    );
    if (row === undefined || !userDecides(row.check)) {
      return sent.picture === undefined && sent.page === undefined
        ? null
        : refused(
            `${id} is not a goal the user confirms by a picture or a page. Name the file or the page in evidence, or first give the goal the check {"kind": "picture"} or {"kind": "page"}`,
          );
    }
    const { goal, check } = row;
    if (goal.status !== 'open') {
      return null;
    }
    const kind = checkKind(check);
    const wrong = attachmentRefusal(id, kind, sent);
    if (wrong !== null) {
      return refused(wrong);
    }
    const standing = readShown(check.shown);
    const code = await this.codeOf(runId, check.folder);
    if (sent.picture !== undefined) {
      return this.showPicture(runId, id, text, sent.picture, standing, code);
    }
    let page: GoalShown['page'] = null;
    if (sent.page !== undefined) {
      const found = (await this.artifacts.read(runId)).artifacts.find(
        ({ artifactId }) => artifactId === sent.page,
      );
      if (found === undefined) {
        return refused(
          `this chat published no page "${sent.page}" — publish it with show_artifact first, then send its id`,
        );
      }
      const { artifactId, version, title } = found;
      page = { artifactId, version, title };
    }
    return this.put(runId, id, kind, code, {
      id: shownId([kind, page?.artifactId, page?.version, text]),
      text,
      at: new Date().toISOString(),
      picture: null,
      page,
    });
  }

  /** The user confirmed a goal: what the code was, where nothing shown says it. Never throws. */
  async confirmed(runId: string, goal: RunGoal | undefined): Promise<void> {
    const check = goal?.check;
    if (
      goal === undefined ||
      check === undefined ||
      !userDecides(check) ||
      check.shown !== undefined
    ) {
      return;
    }
    try {
      const code = await this.codeOf(runId, check.folder);
      if (code !== null) {
        await this.goals.stampConfirmed(runId, goal.id, code);
      }
    } catch (err) {
      this.logger.warn(
        `run ${runId}: the code ${goal.id} was confirmed on could not be kept: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async showPicture(
    runId: string,
    id: string,
    text: string,
    path: string,
    standing: GoalShown | null,
    code: CodeRead | null,
  ): Promise<ShowOutcome> {
    let bytes: Buffer;
    let mediaType: NonNullable<GoalShown['picture']>['mediaType'];
    try {
      const image = await this.images.read(runId, path);
      bytes = Buffer.from(image.data, 'base64');
      ({ mediaType } = image);
    } catch (err) {
      if (
        err instanceof BadRequestException ||
        err instanceof NotFoundException
      ) {
        return refused(`the picture was not shown: ${err.message}`);
      }
      throw err;
    }
    if (!isPicture(bytes)) {
      return refused(`the picture was not shown: ${path} holds no picture`);
    }
    const shown = shownId([
      'picture',
      createHash('sha256').update(bytes).digest('hex'),
      text,
    ]);
    // A repeat keeps the copy already shown; its id says the bytes are the same.
    const kept = standing?.id === shown ? standing.picture : null;
    const copy =
      kept === null
        ? this.files.saveDownloaded(runId, mediaType, bytes)
        : undefined;
    const outcome = await this.put(runId, id, 'picture', code, {
      id: shown,
      text,
      at: new Date().toISOString(),
      picture: kept ?? {
        attachmentId: basename(copy!),
        mediaType,
        name: basename(path.trim()),
      },
      page: null,
    }).catch((err: unknown) => {
      this.discard(runId, copy);
      throw err;
    });
    if (outcome.status !== 'waiting_for_user') {
      this.discard(runId, copy);
      return outcome;
    }
    const now = outcome.goal.check?.shown?.picture?.attachmentId;
    if (copy !== undefined && basename(copy) !== now) {
      this.discard(runId, copy);
    }
    const before = standing?.picture?.attachmentId;
    if (before !== undefined && before !== now) {
      this.discard(runId, this.files.pathOf(runId, before));
    }
    return outcome;
  }

  private async put(
    runId: string,
    id: string,
    kind: GoalCheckKind,
    code: CodeRead | null,
    shown: GoalShown,
  ): Promise<ShowOutcome> {
    const outcome = await this.goals.show(runId, id, kind, shown, code);
    const goal =
      outcome.status === 'refused'
        ? undefined
        : outcome.goals.find((entry) => entry.id === id.trim().toLowerCase());
    return goal?.status === 'open' && goal.check?.shown?.id === shown.id
      ? { status: 'waiting_for_user', goal }
      : { status: 'closed', outcome };
  }

  private discard(runId: string, path: string | undefined): void {
    if (path !== undefined) {
      this.files.removeDownloaded(runId, [path]);
    }
  }

  /** Null for a chat with no folder, whose code nothing can name. */
  private async codeOf(
    runId: string,
    folder: string,
  ): Promise<CodeRead | null> {
    return folder === '' ? null : this.stamps.read(runId, folder);
  }
}

function refused(reason: string): ShowOutcome {
  return { status: 'refused', reason };
}

function shownId(parts: readonly (string | number | undefined)[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

/** What is wrong with what came beside the words, or null. */
function attachmentRefusal(
  id: string,
  kind: GoalCheckKind,
  { picture, page }: GoalAttachments,
): string | null {
  switch (kind) {
    case 'picture':
      return picture !== undefined && page === undefined
        ? null
        : `the user confirms ${id} by a picture: send "picture", the path of an image file, and no page`;
    case 'page':
      return page !== undefined && picture === undefined
        ? null
        : `the user confirms ${id} by a page: send "page", the id of a page this chat published, and no picture`;
    default:
      return picture === undefined && page === undefined
        ? null
        : `the user decides ${id} themselves: say in evidence what they should look at, and send no picture or page`;
  }
}
