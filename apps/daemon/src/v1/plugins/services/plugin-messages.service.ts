import type { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { CommandCenterService } from '../../command-center/services/command-center.service';
import { CommandCenterChatService } from '../../command-center/services/command-center-chat.service';
import { CommandCenterStartsService } from '../../command-center/services/command-center-starts.service';
import { ProjectDao, type ProjectRefRow } from '../../projects/dao/project.dao';
import { PluginMessageDao } from '../dao/plugin-message.dao';
import { PluginPlaceDao } from '../dao/plugin-place.dao';
import type { PluginMessage } from '../entity/plugin-message.entity';
import {
  type Plugin,
  PLUGIN_MESSAGES_PER_DAY,
  type PluginMessageFile,
  type PluginMessageItem,
  type PluginMessageView,
  type PluginNotice,
} from '../plugins.types';
import {
  answeredThrough,
  type PluginMessageContent,
  readContent,
  readMessageItems,
  type StoredAnswer,
  type StoredAnswers,
  withoutAnswered,
} from '../utils/plugin-message-content';
import { clockTime, sameLocalDay } from '../utils/plugin-next-run';
import { PluginEventBus } from './plugin-events.bus';
import { PluginInstallsService } from './plugin-installs.service';
import { PluginStoreService } from './plugin-store.service';

/** One life of a plugin in one place, as its messages are kept. */
export interface PluginMessagePlace {
  pluginId: string;
  slug: string;
  name: string;
  projectId: string;
}

/** A message as Geniro acts on it. */
export interface OpenPluginMessage {
  row: PluginMessage;
  content: PluginMessageContent;
  answers: StoredAnswers;
  slug: string | null;
  name: string;
  /** The approved plugin while it is on; null leaves nothing to press. */
  plugin: Plugin | null;
  replaced: boolean;
}

export const messageHandle = ({ number }: Pick<PluginMessage, 'number'>) =>
  `p${number}`;

const projectIdIn =
  (projects: readonly ProjectRefRow[]) =>
  (name: string): string | null =>
    projects.find(
      (project) =>
        project.id === name ||
        project.name.trim().toLowerCase() === name.toLowerCase(),
    )?.id ?? null;

/**
 * What plugins write into the manager's chat. The chat's own row names a
 * message by its id alone and Geniro draws it from here: the words came through
 * a model from letters anyone can send, so the manager is never shown them, only
 * that there is a message and how many items it has.
 */
@Injectable()
export class PluginMessagesService implements OnModuleInit {
  private readonly logger = new Logger(PluginMessagesService.name);

  constructor(
    private readonly messages: PluginMessageDao,
    private readonly places: PluginPlaceDao,
    private readonly installs: PluginInstallsService,
    private readonly store: PluginStoreService,
    private readonly projects: ProjectDao,
    private readonly board: CommandCenterService,
    private readonly manager: CommandCenterChatService,
    private readonly starts: CommandCenterStartsService,
    private readonly notices: RunNoticeWriter,
    private readonly events: PluginEventBus,
  ) {}

  onModuleInit(): void {
    this.manager.usePluginMessages({
      reference: (managerRunId) => this.reference(managerRunId),
      opened: (managerRunId) => this.postWaiting(managerRunId),
    });
  }

  /**
   * What a run's items make of a message: those the user has not answered at the
   * mark they carry now. None left is no message, and so is a day's fill of them.
   */
  async compose({
    message,
    data,
    notices,
    ...place
  }: PluginMessagePlace & {
    message: PluginMessageFile;
    data: unknown;
    notices: PluginNotice[];
  }): Promise<
    | { error: string }
    | {
        state: 'sent' | 'nothing' | 'skipped';
        reason: string | null;
        content: PluginMessageContent | null;
      }
  > {
    const read = readMessageItems(
      message,
      data,
      projectIdIn(await this.projects.listRefs()),
    );
    if (!read.ok) {
      return { error: read.error };
    }
    const now = new Date();
    const history = await this.messages.listOf(place.pluginId, place.projectId);
    const last = history.find(({ kind }) => kind === 'items');
    const answered =
      last === undefined
        ? []
        : answeredThrough(
            readContent(last.kind, last.content),
            await this.standingAnswers(last),
          );
    const items = withoutAnswered(read.items, new Set(answered));
    if (items.length === 0) {
      return { state: 'nothing', reason: null, content: null };
    }
    const today = history.filter(
      ({ kind, sentAt }) => kind === 'items' && sameLocalDay(sentAt, now),
    );
    if (today.length >= PLUGIN_MESSAGES_PER_DAY) {
      return {
        state: 'skipped',
        reason: `It already wrote ${PLUGIN_MESSAGES_PER_DAY} messages today`,
        content: null,
      };
    }
    return {
      state: 'sent',
      reason: null,
      content: {
        title: message.title,
        intro: read.intro,
        items,
        notices,
        data,
        answered,
      },
    };
  }

  /**
   * Tell the user of a state the plugin is stuck in, once until it changes.
   * `quiet` only notes what a message already told at its foot; `settled` with
   * nothing to tell ends the state.
   */
  async tell(
    place: PluginMessagePlace,
    notices: PluginNotice[],
    { quiet, settled }: { quiet: boolean; settled: boolean },
  ): Promise<void> {
    if (notices.length === 0 && !settled) {
      return;
    }
    const key =
      notices.length === 0
        ? null
        : JSON.stringify(notices.map(({ text }) => text).sort());
    const { toldKey } = await this.places.read(place.pluginId, place.projectId);
    if (key === toldKey) {
      return;
    }
    if (key !== null && !quiet) {
      const row = await this.keep(
        place,
        'notice',
        {
          title: place.name,
          intro: null,
          items: [],
          notices,
          data: null,
          answered: [],
        },
        new Date(),
      );
      await this.announce(row, place);
    }
    await this.places.write(place.pluginId, place.projectId, { toldKey: key });
  }

  /** The newest message of each place with something still to answer, as the manager may name them; it is not told their words. */
  async openMessages(): Promise<OpenPluginMessage[]> {
    const open: OpenPluginMessage[] = [];
    for (const row of await this.messages.newest()) {
      const message = await this.standing(row, false);
      if (
        row.kind === 'items' &&
        message.plugin !== null &&
        hasOpenItem(message)
      ) {
        open.push(message);
      }
    }
    return open;
  }

  async read(id: string): Promise<OpenPluginMessage | null> {
    const row = await this.messages.read(id);
    if (row === null) {
      return null;
    }
    const newer = (
      await this.messages.listOf(row.pluginId, row.projectId)
    ).some(({ kind, number }) => kind === row.kind && number > row.number);
    return this.standing(row, newer);
  }

  async view(message: OpenPluginMessage): Promise<PluginMessageView> {
    const { row, content, plugin, slug, name } = message;
    const answers = JSON.parse(row.answers) as StoredAnswers;
    const projects = new Map(
      (await this.projects.listRefs()).map(({ id, name: called, folder }) => [
        id,
        { id, name: called, folder },
      ]),
    );
    const items: PluginMessageItem[] = [];
    for (const [index, item] of content.items.entries()) {
      items.push({
        number: index + 1,
        id: item.id,
        title: item.title,
        note: item.note,
        project: projects.get(item.projectId ?? row.projectId) ?? null,
        link:
          item.link === null
            ? null
            : { url: item.link, site: new URL(item.link).host },
        at: item.at,
        task: item.task,
        answer: await this.answerWire(answers[index + 1]),
      });
    }
    const buttons = plugin?.message?.buttons ?? [];
    return {
      id: row.id,
      slug,
      name,
      kind: row.kind,
      title: content.title,
      intro: content.intro,
      at: row.sentAt.toISOString(),
      project: projects.get(row.projectId) ?? null,
      items,
      notices: content.notices,
      buttons: buttons.flatMap(({ press, label }) => {
        const button = plugin?.buttons.find(({ id }) => id === press);
        return button === undefined
          ? []
          : [
              {
                id: press,
                label,
                confirm: button.confirm,
                command: button.command ?? null,
              },
            ];
      }),
      closed:
        row.kind === 'notice'
          ? null
          : message.replaced
            ? 'replaced'
            : plugin === null
              ? 'plugin'
              : null,
    };
  }

  /** How to keep what becomes of one item, read ahead of the write; an answer that stands is kept. */
  async answering(
    { row }: OpenPluginMessage,
    number: number,
  ): Promise<(answer: StoredAnswer, tx?: EntityManager) => Promise<void>> {
    const failed = (JSON.parse(row.answers) as StoredAnswers)[number];
    const replaces =
      failed !== undefined && (await this.startOf(failed))?.state === 'failed'
        ? failed.startId
        : undefined;
    return async (answer, tx) => {
      await this.messages.answer(
        row.id,
        (text) => {
          const answers = JSON.parse(text) as StoredAnswers;
          const standing = answers[number];
          return standing === undefined ||
            (replaces !== undefined && standing.startId === replaces)
            ? JSON.stringify({ ...answers, [number]: answer })
            : null;
        },
        tx,
      );
    };
  }

  /** Every client reads the messages again. */
  answered(): void {
    this.events.publish({ slug: null });
  }

  /** What the manager is told of the messages standing in its chat, with each turn's prompt. */
  private async reference(managerRunId: string): Promise<string | null> {
    const lines = await this.referenceLines(managerRunId);
    return lines.length === 0
      ? null
      : [
          '[command center] Messages of the user\'s plugins in this chat. The user reads them here, so short words with nothing else to point at ("this is not needed", "do this") are about an item of theirs: act with `plugin_item`, never answer that you understood. It says when to ask first:',
          ...lines.map((line) => `- ${line}`),
        ].join('\n');
  }

  async referenceLines(managerRunId: string): Promise<string[]> {
    const now = new Date();
    return (await this.openMessages())
      .filter(({ row }) => row.postedRunId === managerRunId)
      .map(({ row, name, content, answers }) => {
        const answered = content.items.flatMap((_, index) =>
          answers[index + 1] === undefined ? [] : [index + 1],
        );
        const { length } = content.items;
        return [
          messageHandle(row),
          `plugin “${name}”`,
          clockTime(row.sentAt, now),
          `${length === 1 ? 'item 1' : `items 1–${length}`}${answered.length === 0 ? '' : `, ${answered.join(', ')} answered`}`,
          'you are not shown their text',
        ].join(' · ');
      });
  }

  private async standing(
    row: PluginMessage,
    replaced: boolean,
  ): Promise<OpenPluginMessage> {
    const install = (await this.installs.names()).get(row.pluginId);
    const slug = install?.slug ?? null;
    const stored = slug === null ? null : await this.store.get(slug);
    return {
      row,
      content: readContent(row.kind, row.content),
      answers: await this.standingAnswers(row),
      slug,
      name: install?.name ?? 'Plugin',
      plugin:
        stored?.state === 'approved' && stored.plugin?.enabled === true
          ? stored.plugin
          : null,
      replaced,
    };
  }

  /** The answers that hold: a Start whose thread could not be started leaves its item open. */
  private async standingAnswers(row: PluginMessage): Promise<StoredAnswers> {
    const answers = JSON.parse(row.answers) as StoredAnswers;
    const held: StoredAnswers = {};
    for (const [number, answer] of Object.entries(answers)) {
      const start = await this.startOf(answer);
      if (start?.state !== 'failed') {
        held[number] = answer;
      }
    }
    return held;
  }

  private async startOf({ startId }: StoredAnswer) {
    return startId === undefined
      ? null
      : this.starts.threadStartState(startId).catch(() => null);
  }

  private async answerWire(
    answer: StoredAnswer | undefined,
  ): Promise<PluginMessageItem['answer']> {
    if (answer === undefined) {
      return null;
    }
    const { kind, label, at } = answer;
    const start = await this.startOf(answer);
    return {
      kind,
      label,
      at,
      runId: start?.runId ?? null,
      failure:
        start?.state === 'failed'
          ? (start.failure ?? 'it could not be started')
          : null,
    };
  }

  /** Keep a message under the next number; {@link announce} tells of it once it is committed. */
  keep(
    { pluginId, projectId }: PluginMessagePlace,
    kind: PluginMessage['kind'],
    content: PluginMessageContent,
    now: Date,
    tx?: EntityManager,
  ): Promise<PluginMessage> {
    return this.messages.add(
      {
        pluginId,
        projectId,
        kind,
        content: JSON.stringify(content),
        sentAt: now,
      },
      tx,
    );
  }

  /** Put a new message into the manager's chat, or let it wait for one, and tell every client. */
  async announce(row: PluginMessage, place: PluginMessagePlace): Promise<void> {
    const managerRunId = await this.board.ownedManagerRunId();
    if (managerRunId !== null) {
      await this.post(row, managerRunId, place.name);
    }
    this.events.publish({
      slug: place.slug,
      message: {
        id: row.id,
        name: place.name,
        items: readContent(row.kind, row.content).items.length,
      },
    });
  }

  private async post(
    row: PluginMessage,
    managerRunId: string,
    name: string,
  ): Promise<boolean> {
    const written = await this.notices.info(
      managerRunId,
      `Message from the plugin “${name}”`,
      { pluginMessage: { messageId: row.id } },
    );
    if (written) {
      await this.messages.setPosted(row.id, managerRunId);
    }
    return written;
  }

  /** The chat was opened: what waited for one, and in a new chat the newest messages still to answer. */
  private async postWaiting(managerRunId: string): Promise<void> {
    try {
      if (!(await this.board.ownsManager(managerRunId))) {
        return;
      }
      for (const row of await this.messages.newest()) {
        const { plugin, name, content, answers } = await this.standing(
          row,
          false,
        );
        const open =
          row.kind === 'notice'
            ? row.postedRunId === null
            : row.postedRunId !== managerRunId &&
              hasOpenItem({ content, answers });
        if (open && plugin !== null) {
          await this.post(row, managerRunId, name);
        }
      }
    } catch (error) {
      this.logger.error(
        `plugin messages were not put into the new manager chat: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

const hasOpenItem = ({
  content,
  answers,
}: Pick<OpenPluginMessage, 'content' | 'answers'>): boolean =>
  content.items.some((_, index) => answers[index + 1] === undefined);
