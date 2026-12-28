import { Injectable } from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import type {
  HostPluginItemAnswer,
  HostPluginItemInput,
  HostPluginItemRefusal,
} from '../../agents/chat.types';
import { RunNoticeWriter } from '../../agents/services/run-notice.writer';
import { KeyedChain } from '../../agents/utils/keyed-chain';
import { AnswerForUserService } from '../../command-center/services/answer-for-user.service';
import { CommandCenterService } from '../../command-center/services/command-center.service';
import { CommandCenterStartsService } from '../../command-center/services/command-center-starts.service';
import {
  namesNumber,
  wordsWithin,
} from '../../command-center/utils/users-words';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { PluginMessageView } from '../plugins.types';
import type { StoredMessageItem } from '../utils/plugin-message-content';
import {
  messageHandle,
  type OpenPluginMessage,
  PluginMessagesService,
} from './plugin-messages.service';
import { PluginRunnerService } from './plugin-runner.service';

const START_ACTION = 'start';

function refused(
  code: HostPluginItemRefusal,
  reason: string,
): HostPluginItemAnswer {
  return { status: 'refused', code, reason };
}

/**
 * What becomes of the items of a plugin's message: a button of the plugin's, or
 * a thread started with the item's words, pressed by the user or by the manager
 * on the user's word. The manager names an item by its number and is answered
 * without a word of it.
 */
@Injectable()
export class PluginItemsService {
  /** What is done with one item goes in turn, so two devices never act on it twice. */
  private readonly turns = new KeyedChain();

  constructor(
    private readonly messages: PluginMessagesService,
    private readonly runner: PluginRunnerService,
    private readonly starts: CommandCenterStartsService,
    private readonly board: CommandCenterService,
    private readonly answers: AnswerForUserService,
    private readonly projects: ProjectDao,
    private readonly notices: RunNoticeWriter,
  ) {}

  async read(id: string): Promise<PluginMessageView> {
    return this.messages.view(await this.messageOrThrow(id));
  }

  /** Press one of the plugin's buttons on an item; the item is answered once it ended well. */
  press(
    id: string,
    number: number,
    buttonId: string,
  ): Promise<PluginMessageView> {
    return this.turns.run(`${id}:${number}`, () =>
      this.pressOnce(id, number, buttonId),
    );
  }

  private async pressOnce(
    id: string,
    number: number,
    buttonId: string,
  ): Promise<PluginMessageView> {
    const message = await this.messageOrThrow(id);
    const item = this.openItem(message, number);
    const button = message.plugin?.message?.buttons.find(
      ({ press }) => press === buttonId,
    );
    if (button === undefined || message.slug === null) {
      throw new NotFoundException(
        'PLUGIN_BUTTON_NOT_FOUND',
        `This message has no button ${buttonId}`,
      );
    }
    const press = await this.runner.pressItem(
      message.slug,
      buttonId,
      message.row.projectId,
      { data: message.content.data, row: item.row },
    );
    if (press.error !== null) {
      throw new BadRequestException(
        'PLUGIN_BUTTON_FAILED',
        `${button.label} did not work: ${press.error}`,
      );
    }
    const keep = await this.messages.answering(message, number);
    await keep({
      kind: 'button',
      label: button.label,
      at: new Date().toISOString(),
    });
    this.messages.answered();
    return this.read(id);
  }

  /** The user confirmed Start: a thread in that project with the item's words. */
  start(
    id: string,
    number: number,
    projectId: string,
  ): Promise<PluginMessageView> {
    return this.turns.run(`${id}:${number}`, () =>
      this.startOnce(id, number, projectId),
    );
  }

  private async startOnce(
    id: string,
    number: number,
    projectId: string,
  ): Promise<PluginMessageView> {
    const message = await this.messageOrThrow(id);
    const item = this.openItem(message, number);
    const managerRunId = await this.board.ownedManagerRunId();
    if (item.task === null || managerRunId === null) {
      throw new BadRequestException(
        'PLUGIN_ITEM_NO_TASK',
        'There is nothing to start from this item',
      );
    }
    if (!(await this.projects.isLive(projectId))) {
      throw new NotFoundException('PROJECT_NOT_FOUND', 'No such project');
    }
    const keep = await this.messages.answering(message, number);
    await this.starts.startFromPlugin(
      { managerRunId, projectId, title: item.title, brief: item.task },
      (startId, tx) =>
        keep(
          {
            kind: 'start',
            label: 'Started',
            at: new Date().toISOString(),
            startId,
          },
          tx,
        ),
    );
    this.messages.answered();
    return this.read(id);
  }

  /** The manager's `plugin_item`: what is open, or an action on the item the user named. */
  async forManager(
    managerRunId: string,
    { message: handle, number, action, words = '' }: HostPluginItemInput,
  ): Promise<HostPluginItemAnswer> {
    if (!(await this.board.ownsManager(managerRunId))) {
      return refused('NOT_MANAGER', 'only the manager acts on these');
    }
    const lines = await this.messages.referenceLines(managerRunId);
    const open = (await this.messages.openMessages()).filter(
      ({ row }) => row.postedRunId === managerRunId,
    );
    if (action === undefined) {
      return {
        status: 'listed',
        messages: open.map((message, index) => ({
          message: messageHandle(message.row),
          line: lines[index] ?? messageHandle(message.row),
          actions: actionsOf(message),
        })),
      };
    }
    const message = open.find(({ row }) => messageHandle(row) === handle);
    if (message === undefined) {
      return refused(
        'NO_SUCH_MESSAGE',
        `Nothing is open under ${handle ?? 'no handle'}. Open now: ${open.map(({ row }) => messageHandle(row)).join(', ') || 'none'}.`,
      );
    }
    const said = await this.answers.saidThisTurn(managerRunId);
    if (said.length === 0) {
      return refused(
        'NOT_USERS_WORDS',
        'The user did not open this turn, so nothing here is their word. Act only when they name an item.',
      );
    }
    const after = said.filter(
      ({ saidAt }) => saidAt > message.row.sentAt.getTime(),
    );
    if (after.length === 0) {
      return refused(
        'OLDER_THAN_MESSAGE',
        'The user wrote before this message came, so they cannot have meant it. Ask them.',
      );
    }
    if (!after.some(({ text }) => wordsWithin(text, words) !== null)) {
      return refused(
        'NOT_USERS_WORDS',
        'Pass in `words` what the user wrote in this turn to name the item, copied exactly.',
      );
    }
    if (
      open.length > 1 &&
      !after.some(
        ({ text }) =>
          wordsWithin(text, message.name) !== null ||
          wordsWithin(text, messageHandle(message.row)) !== null,
      )
    ) {
      return refused(
        'WHICH_MESSAGE',
        `Several plugins have a message open (${open.map(({ name }) => `“${name}”`).join(', ')}) and the user's words name none of them. Ask which one.`,
      );
    }
    const { items } = message.content;
    const item = number === undefined ? undefined : items[number - 1];
    if (number === undefined || item === undefined) {
      return refused(
        'NO_SUCH_ITEM',
        `It has items 1–${items.length}${number === undefined ? '; name one' : `, not ${number}`}.`,
      );
    }
    if (
      !namesNumber(words, number) &&
      // Start presses nothing: its card asks the user, and one item leaves nothing to mix up.
      (action !== START_ACTION || items.length > 1)
    ) {
      return refused(
        'NOT_USERS_WORDS',
        `Those words do not name item ${number}. Ask the user with a question whose options name it, "Item ${number}: …" and "Leave it": the option they pick is their word.`,
      );
    }
    if (message.answers[number] !== undefined) {
      return refused('ALREADY_ANSWERED', `Item ${number} is answered already.`);
    }
    if (action === START_ACTION) {
      return this.askToStart(managerRunId, message, number, item);
    }
    const button = message.plugin?.message?.buttons.find(
      ({ press }) => press === action,
    );
    if (button === undefined) {
      return refused(
        'NO_SUCH_ACTION',
        `Its actions are ${actionsOf(message).join(', ') || 'none'}.`,
      );
    }
    if (
      message.plugin?.buttons.find(({ id }) => id === action)?.confirm === true
    ) {
      return refused(
        'ONLY_USER',
        `“${button.label}” asks the user to confirm. Tell them to press it on the message.`,
      );
    }
    try {
      await this.press(message.row.id, number, action);
    } catch {
      return refused(
        'FAILED',
        `“${button.label}” did not work. The plugin's block says why; tell the user to look there.`,
      );
    }
    return { status: 'done', number, action };
  }

  private async askToStart(
    managerRunId: string,
    { row }: OpenPluginMessage,
    number: number,
    item: StoredMessageItem,
  ): Promise<HostPluginItemAnswer> {
    if (item.task === null) {
      return refused(
        'NO_SUCH_ACTION',
        `Item ${number} has nothing to start; the plugin gave it no task.`,
      );
    }
    const shown = await this.notices.info(
      managerRunId,
      `Start a thread from item ${number}?`,
      { pluginStart: { messageId: row.id, number } },
    );
    return shown
      ? { status: 'card_shown', number }
      : refused('FAILED', 'The Start card could not be shown.');
  }

  private async messageOrThrow(id: string): Promise<OpenPluginMessage> {
    const message = await this.messages.read(id);
    if (message === null) {
      throw new NotFoundException(
        'PLUGIN_MESSAGE_NOT_FOUND',
        'This message is no longer kept',
      );
    }
    return message;
  }

  private openItem(
    message: OpenPluginMessage,
    number: number,
  ): StoredMessageItem {
    const item = message.content.items[number - 1];
    if (item === undefined) {
      throw new NotFoundException('PLUGIN_ITEM_NOT_FOUND', 'No such item');
    }
    if (message.replaced) {
      throw new ConflictException(
        'PLUGIN_MESSAGE_CLOSED',
        'A newer message took the place of this one',
      );
    }
    if (message.plugin === null) {
      throw new ConflictException(
        'PLUGIN_MESSAGE_CLOSED',
        'The plugin is gone, switched off or changed since',
      );
    }
    if (message.answers[number] !== undefined) {
      throw new ConflictException(
        'PLUGIN_ITEM_ANSWERED',
        'This item is answered already',
      );
    }
    return item;
  }
}

function actionsOf({ plugin, content }: OpenPluginMessage): string[] {
  return [
    ...(plugin?.message?.buttons ?? []).map(({ press }) => press),
    ...(content.items.some(({ task }) => task !== null) ? [START_ACTION] : []),
  ];
}
