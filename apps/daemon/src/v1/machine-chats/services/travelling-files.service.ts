import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, sep } from 'node:path';

import { Injectable } from '@nestjs/common';

import { environment } from '../../../environments';
import { CHAT_UPLOAD_MAX_BYTES } from '../../agents/chat.types';
import { CHAT_UPLOADS_DIR_NAME } from '../../agents/services/chat-upload-store.service';
import { MachineClient } from '../../machines/services/machine-client.service';
import type { OpenLink } from '../../machines/services/machine-links.service';
import { TaskDao } from '../../tasks/dao/task.dao';
import { taskAttachmentsRoot } from '../../tasks/utils/task-attachments';
import { parseTaskFiles } from '../../tasks/utils/task-files';

const FOLDER_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;

/**
 * Sends along the files a text for an agent of another machine names: what was
 * attached in this Geniro, and the files of the chat's card. Any other path is
 * the user's words and stays as written.
 */
@Injectable()
export class TravellingFiles {
  constructor(
    private readonly client: MachineClient,
    private readonly tasks: TaskDao,
  ) {}

  /** `text` with every file it was given standing where the machine holds it. */
  async textFor(
    link: OpenLink,
    text: string,
    taskId: string | null,
  ): Promise<string> {
    let travelled = text;
    for (const root of [
      join(environment.userDataDir, CHAT_UPLOADS_DIR_NAME),
      taskAttachmentsRoot(),
    ]) {
      for (const path of await namedUnder(root, text)) {
        travelled = replaced(travelled, path, await this.sent(link, path));
      }
    }
    for (const path of await this.filesOfCard(taskId, travelled)) {
      const stays = await whyItStays(path);
      travelled = replaced(
        travelled,
        path,
        stays === null
          ? await this.sent(link, path)
          : `${basename(path)} (on the user’s Mac, not here: ${stays})`,
      );
    }
    return travelled;
  }

  /** The longest first: one path may begin another. */
  private async filesOfCard(
    taskId: string | null,
    text: string,
  ): Promise<string[]> {
    if (taskId === null) {
      return [];
    }
    const [card] = await this.tasks.fileReferences([taskId]);
    return parseTaskFiles(card?.attachments ?? '[]')
      .map(({ path }) => path)
      .filter((path) => text.includes(path))
      .toSorted((a, b) => b.length - a.length);
  }

  private async sent(link: OpenLink, path: string): Promise<string> {
    const { path: there } = (await this.client.json(link, {
      method: 'POST',
      path: '/v1/chats/uploads',
      body: { name: basename(path), data: await readFile(path, 'base64') },
      guest: false,
    })) as { path: string };
    return there;
  }
}

/** The files under `root` that `text` names: each lies in a folder with an id for a name. */
async function namedUnder(root: string, text: string): Promise<string[]> {
  const ids = [root + sep, encodeURI(root + sep)].flatMap((start) =>
    text
      .split(start)
      .slice(1)
      .flatMap((part) => FOLDER_ID.exec(part) ?? []),
  );
  const named: string[] = [];
  for (const id of new Set(ids)) {
    const files = await readdir(join(root, id), {
      withFileTypes: true,
      recursive: true,
    }).catch(() => []);
    named.push(
      ...files
        .filter((file) => file.isFile())
        .map((file) => join(file.parentPath, file.name))
        .filter(
          (path) => text.includes(path) || text.includes(encodeURI(path)),
        ),
    );
  }
  return named;
}

/** Markdown may carry a path percent-encoded. */
function replaced(text: string, path: string, there: string): string {
  return text
    .replaceAll(path, () => there)
    .replaceAll(encodeURI(path), () => encodeURI(there));
}

async function whyItStays(path: string): Promise<string | null> {
  const file = await stat(path).catch(() => null);
  if (file === null || !file.isFile()) {
    return 'it is not there any more';
  }
  return file.size > CHAT_UPLOAD_MAX_BYTES
    ? `it is larger than ${CHAT_UPLOAD_MAX_BYTES / 1024 / 1024} MB`
    : null;
}
