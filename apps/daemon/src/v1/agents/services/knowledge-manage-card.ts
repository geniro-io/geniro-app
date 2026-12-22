import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  KNOWLEDGE_MANAGE_ACTIONS,
  type KnowledgeAudience,
  type KnowledgeHead,
  type KnowledgeManageAction,
  type KnowledgeManageArgs,
  type KnowledgeManageInput,
  type KnowledgeManageOutcome,
  type KnowledgeMovePreview,
  type KnowledgeReference,
} from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import {
  GLOBAL_PLACE_KEY,
  placeKeysOf,
} from '../../knowledge/utils/knowledge-text';
import {
  HOST_KNOWLEDGE_MANAGE_TOOL,
  HOST_KNOWLEDGE_SEARCH_TOOL,
  type HostResourceOutcome,
  type ResourceCardChange,
  type ResourceCardConsequence,
  type ResourceCardInput,
} from '../chat.types';
import {
  type ResourceCardAdapter,
  type ResourceCardPrepared,
  ResourceCardService,
} from './resource-card.service';

const PRIMARY: Readonly<Record<KnowledgeManageAction, string>> = {
  move: 'Move',
  rename: 'Rename',
  archive: 'Archive',
  restore: 'Restore',
  delete: 'Delete for good',
  index: 'Put in every chat',
  search_only: 'Keep to search only',
  restore_version: 'Bring back this version',
};

type Label = (key: string) => Promise<string>;

function plural(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

function notSaved(reason: string): HostResourceOutcome {
  return { status: 'not-saved', reason };
}

/**
 * `knowledge_manage` — one lifecycle step on knowledge documents the calling
 * chat can see, behind a card that names each document, where it stands and
 * what it becomes, who gains or loses it and which texts it can see would
 * find something else. What the card says of places the chat cannot see is
 * left at "elsewhere"; the user's own Knowledge page shows it whole. The press
 * writes through `KnowledgeService.manage`, the operation the Knowledge page
 * uses, with every document pinned at the rev and the consent the card
 * showed, and only while the user still lets agents change knowledge.
 */
@Injectable()
export class KnowledgeManageCard
  implements ResourceCardAdapter<KnowledgeManageArgs>, OnModuleInit
{
  readonly toolName = HOST_KNOWLEDGE_MANAGE_TOOL;

  constructor(
    private readonly knowledge: KnowledgeService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: KnowledgeManageArgs): Promise<ResourceCardPrepared> {
    if (!this.knowledge.enabled || !this.knowledge.agentsMayWrite) {
      return refusal(
        'KNOWLEDGE_READ_ONLY',
        'the user lets agents read knowledge, not change it — tell the user what should change',
      );
    }
    const { scope } = args;
    if (scope === undefined) {
      return refusal('NOT_FOUND', 'the call reached no knowledge place');
    }
    const heads: KnowledgeHead[] = [];
    for (const document of args.documents) {
      const status =
        args.action === 'restore' || document.archived === true
          ? 'archived'
          : 'active';
      const head = await this.knowledge.reachable(
        scope,
        document.handle,
        status,
      );
      if (head === null) {
        return refusal(
          'NOT_FOUND',
          status === 'archived'
            ? `no archived document ${document.handle} this chat can see — find it with ${HOST_KNOWLEDGE_SEARCH_TOOL} with status "archived"`
            : `no active document ${document.handle} this chat can see — find it with ${HOST_KNOWLEDGE_SEARCH_TOOL}, or pass archived: true for an archived one`,
        );
      }
      if (document.rev !== undefined && document.rev !== head.rev) {
        return refusal(
          'KNOWLEDGE_STALE',
          `${head.handle} is at rev ${head.rev} now, not ${document.rev} — read it again before acting on it`,
        );
      }
      heads.push(head);
    }
    const seen = new Set(placeKeysOf(scope));
    const previews = new Map<string, KnowledgeMovePreview>();
    if (args.action === 'move' || args.action === 'rename') {
      const to = args.action === 'move' ? args.to : undefined;
      for (const head of heads) {
        const preview = await this.knowledge.movePreview(head.id, {
          to: to ?? head.placeKey,
          ...(args.handle === undefined ? {} : { handle: args.handle }),
        });
        if ('code' in preview) {
          return refusal(preview.code, preview.reason);
        }
        if (preview.conflict !== null) {
          return refusal(
            'HANDLE_TAKEN',
            seen.has(preview.to)
              ? `${preview.conflict.handle} is taken in ${await this.knowledge.placeLabel(preview.to)}; nothing was overwritten — give this document another handle there, such as ${preview.conflict.suggested}`
              : `${preview.conflict.handle} cannot be used in ${await this.knowledge.placeLabel(preview.to)}; nothing was overwritten — ask the user which handle to give it there`,
          );
        }
        previews.set(head.id, preview);
      }
    }
    const step: KnowledgeManageInput = {
      action: args.action,
      documents: heads.map((head) => ({ id: head.id, rev: head.rev })),
      ...(args.to === undefined ? {} : { to: args.to }),
      ...(args.handle === undefined ? {} : { handle: args.handle }),
      ...(args.version === undefined ? {} : { version: args.version }),
      ...(args.action === 'delete' ? { archiveFirst: true as const } : {}),
    };
    const checked = await this.knowledge.checkManage(step);
    if ('code' in checked) {
      return refusal(checked.code, checked.reason);
    }
    const acting = heads.flatMap((head, index) =>
      checked.changes[index]
        ? [{ head, consent: checked.consents[index] ?? '' }]
        : [],
    );
    if (acting.length === 0) {
      return refusal(
        'NOTHING_TO_DO',
        `${heads.map((head) => head.handle).join(', ')} already ${heads.length === 1 ? 'stands' : 'stand'} as asked; nothing changed`,
      );
    }
    return {
      ok: true,
      card: {
        toolName: HOST_KNOWLEDGE_MANAGE_TOOL,
        plan: {
          ...step,
          documents: acting.map(({ head, consent }) => ({
            id: head.id,
            rev: head.rev,
            consent,
          })),
        },
        input: await this.cardOf(
          args,
          acting.map(({ head }) => head),
          previews,
          seen,
          heads.length - acting.length,
        ),
      },
    };
  }

  async write(plan: Record<string, unknown>): Promise<HostResourceOutcome> {
    if (!this.knowledge.enabled || !this.knowledge.agentsMayWrite) {
      return notSaved(
        'the user no longer lets agents change knowledge, so this card no longer applies; nothing was written',
      );
    }
    const step = readPlan(plan);
    if (step === null) {
      return notSaved('the card no longer reads as a knowledge step');
    }
    return outcomeOf(await this.knowledge.manage(step), step, (key) =>
      this.knowledge.placeLabel(key),
    );
  }

  private async cardOf(
    args: KnowledgeManageArgs,
    heads: readonly KnowledgeHead[],
    previews: ReadonlyMap<string, KnowledgeMovePreview>,
    seen: ReadonlySet<string>,
    alreadyDone: number,
  ): Promise<ResourceCardInput> {
    const label: Label = (key) => this.knowledge.placeLabel(key);
    const first = heads[0] as KnowledgeHead;
    const single = heads.length === 1;
    const name = single ? first.handle : plural(heads.length, 'document');
    const changes: ResourceCardChange[] = [];
    const consequences: ResourceCardConsequence[] = [];
    const notices: string[] = [];
    const add = (item: ResourceCardConsequence) => {
      if (
        !consequences.some(
          (held) => held.label === item.label && held.detail === item.detail,
        )
      ) {
        consequences.push(item);
      }
    };
    for (const head of heads) {
      changes.push(await changeOf(args, head, previews.get(head.id), label));
    }
    const places = [...new Set(heads.map((head) => head.placeKey))];
    const where =
      places.length === 1
        ? await label(places[0] as string)
        : plural(places.length, 'place');
    let summary = `${PRIMARY[args.action]} ${name}`;
    let primary = PRIMARY[args.action];
    switch (args.action) {
      case 'move':
      case 'rename': {
        const to =
          args.action === 'move' ? (args.to as string) : first.placeKey;
        const toLabel = await label(to);
        summary =
          args.action === 'move'
            ? `Move ${name} to ${toLabel}`
            : `Rename ${first.handle} to ${args.handle ?? first.handle}`;
        if (args.action === 'move' && !single) {
          primary = `Move ${plural(heads.length, 'document')}`;
        }
        let elsewhere = false;
        for (const head of heads) {
          const preview = previews.get(head.id);
          if (preview === undefined) {
            continue;
          }
          const owner = single ? '' : `${head.handle}: `;
          for (const audience of preview.gains) {
            const who = await audienceWords(audience, label);
            add({
              kind: 'affected',
              label: `${owner}Gains access`,
              detail: who,
            });
            notices.push(
              `Widens access: ${head.handle} will be read by ${who}.`,
            );
          }
          for (const audience of preview.loses) {
            add({
              kind: 'affected',
              label: `${owner}Loses access`,
              detail: await audienceWords(audience, label),
            });
          }
          for (const other of preview.shadowedBy) {
            if (!seen.has(other)) {
              elsewhere = true;
              continue;
            }
            add({
              kind: 'affected',
              label: `${owner}Same handle in ${await label(other)}`,
              detail: '— its own document still answers its chats',
            });
          }
          for (const other of preview.hides) {
            if (!seen.has(other)) {
              elsewhere = true;
              continue;
            }
            add({
              kind: 'affected',
              label: `${owner}Same handle in ${await label(other)}`,
              detail: `— hidden from ${toLabel}'s chats by this one`,
            });
          }
          for (const reference of preview.references) {
            if (!readableBy(reference, seen)) {
              elsewhere = true;
              continue;
            }
            add({
              kind: 'affected',
              label: `${owner}${referenceWords(reference)} names it`,
              detail: effectWords(reference),
            });
          }
          for (const gap of preview.incomplete) {
            add({ kind: 'none', label: 'Not checked', detail: `— ${gap}` });
          }
          if (preview.gains.length > 0 && preview.earlierVersions > 0) {
            const who = (
              await Promise.all(
                preview.gains.map((audience) => audienceWords(audience, label)),
              )
            ).join('; ');
            notices.push(
              `Its history moves with it: ${who} will also be able to read ${head.handle}'s ${plural(preview.earlierVersions, 'earlier version')}.`,
            );
          }
        }
        if (elsewhere) {
          add({
            kind: 'affected',
            label: 'Elsewhere',
            detail:
              '— documents, teams or projects this chat cannot see hold or name this handle too; the Place field on the Knowledge page lists them',
          });
        }
        add({
          kind: 'kept',
          label: 'The same document',
          detail: '— id, text, revision and history kept; no copy is made',
        });
        break;
      }
      case 'archive':
        summary = `Archive ${name} in ${where}`;
        add({
          kind: 'affected',
          label: 'Agents stop reading it',
          detail: '— out of search and every new chat’s index',
        });
        add({
          kind: 'kept',
          label: 'Text and history',
          detail: '— Restore brings it back',
        });
        break;
      case 'restore':
        summary = `Restore ${name} in ${where}`;
        for (const head of heads) {
          const who = await audienceWords(
            { place: head.placeKey, except: null },
            label,
          );
          add({
            kind: 'affected',
            label: single
              ? 'Agents read it again'
              : `${head.handle}: read again`,
            detail: `— by ${who}`,
          });
          notices.push(
            `Widens access: ${head.handle} will be read again by ${who}.`,
          );
        }
        break;
      case 'delete': {
        const active = heads.filter((head) => head.status === 'active');
        primary = active.length > 0 ? 'Archive and delete' : 'Delete for good';
        summary = `Delete ${name} in ${where} for good`;
        add({
          kind: 'deleted',
          label: single ? 'The document' : plural(heads.length, 'document'),
          detail: '— its text and every version',
        });
        add({
          kind: 'deleted',
          label: single ? 'Its handle' : 'Their handles',
          detail: '— freed for another document',
        });
        notices.push(
          active.length > 0
            ? `Cannot be undone. Only an archived document is deleted, so this archives ${active.map((head) => head.handle).join(', ')} first and then deletes ${single ? 'it' : 'every one'}. Archive alone keeps a document restorable.`
            : 'Cannot be undone. Restore would bring an archived document back; this removes it for good.',
        );
        break;
      }
      case 'index':
        summary = `Put ${name} in every new chat of ${where}`;
        add({
          kind: 'affected',
          label: 'Listed in every new chat’s index',
          detail: '— its text counts as your own instructions',
        });
        if (heads.some((head) => head.approvedAt === null)) {
          notices.push(
            'Approves its current text as yours: an agent wrote it and nobody reviewed it yet.',
          );
        }
        break;
      case 'restore_version': {
        const version = args.version as number;
        summary = `Bring back version ${version} of ${first.handle} in ${where}`;
        add({
          kind: 'affected',
          label: `Agents read version ${version}'s text`,
          detail: `— as rev ${first.rev + 1}, from their next read`,
        });
        add({
          kind: 'kept',
          label: 'The current text',
          detail: `— kept in its history as rev ${first.rev}`,
        });
        break;
      }
      case 'search_only':
        summary = `Keep ${name} to search only`;
        add({
          kind: 'affected',
          label: 'Left out of new chats’ index',
          detail: '— agents still find it by search',
        });
        break;
    }
    if (alreadyDone > 0) {
      add({
        kind: 'none',
        label: `${plural(alreadyDone, 'other document')} already as asked`,
      });
    }
    return {
      resource: 'knowledge',
      action: args.action === 'delete' ? 'delete' : 'change',
      name,
      summary,
      primary,
      changes,
      consequences,
      ...(notices.length === 0 ? {} : { notices: [...new Set(notices)] }),
    };
  }
}

/** One document's row: its handle and title, where it stands now and what the step makes of it. */
async function changeOf(
  args: KnowledgeManageArgs,
  head: KnowledgeHead,
  preview: KnowledgeMovePreview | undefined,
  label: Label,
): Promise<ResourceCardChange> {
  const place = await label(head.placeKey);
  const row = (was: string, becomes: string): ResourceCardChange => ({
    label: `${head.handle} — ${head.title}`,
    was,
    becomes,
    tag: args.action === 'delete' ? 'removed' : 'changed',
  });
  const indexState =
    head.approvedAt === null ? 'search only' : 'in every new chat';
  switch (args.action) {
    case 'move':
    case 'rename':
      return row(
        `${place} · ${head.handle}`,
        `${await label(preview?.to ?? head.placeKey)} · ${preview?.handle ?? head.handle}`,
      );
    case 'archive':
      return row(`active in ${place}`, `archived in ${place}`);
    case 'restore':
      return row(`archived in ${place}`, `active in ${place}`);
    case 'delete':
      return row(`${head.status} in ${place}`, 'deleted for good');
    case 'index':
      return row(`${indexState} · ${place}`, `in every new chat · ${place}`);
    case 'search_only':
      return row(`${indexState} · ${place}`, `search only · ${place}`);
    case 'restore_version':
      return row(
        `rev ${head.rev} in ${place}`,
        `rev ${head.rev + 1} in ${place}, the text of version ${args.version ?? '?'}`,
      );
  }
}

function refusal(code: string, message: string): ResourceCardPrepared {
  return { ok: false, code, message };
}

/** Whether the calling chat reads the text a reference sits in. */
function readableBy(
  reference: KnowledgeReference,
  seen: ReadonlySet<string>,
): boolean {
  return (
    reference.kind === 'instructions' ||
    reference.readers === GLOBAL_PLACE_KEY ||
    seen.has(reference.readers)
  );
}

async function audienceWords(
  audience: KnowledgeAudience,
  label: Label,
): Promise<string> {
  const who =
    audience.place === GLOBAL_PLACE_KEY
      ? 'every chat'
      : `chats of ${await label(audience.place)}`;
  return audience.except === null
    ? who
    : `${who}, apart from those of ${await label(audience.except)}`;
}

function referenceWords(reference: KnowledgeReference): string {
  switch (reference.kind) {
    case 'document':
      return `Document “${reference.label}”`;
    case 'project':
      return `Project ${reference.label}’s instructions`;
    case 'team':
      return `Team ${reference.label}’s instructions`;
    case 'overlay':
      return `Team ${reference.label}`;
    case 'instructions':
      return 'Your custom instructions';
  }
}

function effectWords(reference: KnowledgeReference): string {
  const where = reference.reach === 'all' ? '' : ' in some of its chats';
  switch (reference.effect) {
    case 'loses':
      return `— stops finding it${where}`;
    case 'redirects':
      return `— finds another document of that handle instead${where}`;
    case 'captures':
      return `— finds this document instead of the one it named${where}`;
  }
}

function readPlan(plan: Record<string, unknown>): KnowledgeManageInput | null {
  const action = plan.action;
  const documents = plan.documents;
  if (
    typeof action !== 'string' ||
    !(KNOWLEDGE_MANAGE_ACTIONS as readonly string[]).includes(action) ||
    !Array.isArray(documents)
  ) {
    return null;
  }
  const pins: { id: string; rev: number; consent: string }[] = [];
  for (const entry of documents as unknown[]) {
    const pin = entry as { id?: unknown; rev?: unknown; consent?: unknown };
    if (
      typeof pin.id !== 'string' ||
      typeof pin.rev !== 'number' ||
      typeof pin.consent !== 'string'
    ) {
      return null;
    }
    pins.push({ id: pin.id, rev: pin.rev, consent: pin.consent });
  }
  return {
    action: action as KnowledgeManageAction,
    documents: pins,
    ...(typeof plan.to === 'string' ? { to: plan.to } : {}),
    ...(typeof plan.handle === 'string' ? { handle: plan.handle } : {}),
    ...(typeof plan.version === 'number' ? { version: plan.version } : {}),
    ...(plan.archiveFirst === true ? { archiveFirst: true as const } : {}),
  };
}

async function outcomeOf(
  outcome: KnowledgeManageOutcome,
  step: KnowledgeManageInput,
  label: Label,
): Promise<HostResourceOutcome> {
  switch (outcome.kind) {
    case 'refused':
      return notSaved(`${outcome.code}: ${outcome.reason}`);
    case 'stale':
      return notSaved(
        `${outcome.document.handle} changed since the card was shown (now rev ${outcome.document.rev}); nothing was written — read it again`,
      );
    case 'unchanged': {
      const lines = outcome.documents.map(
        (head) => `- ${head.handle} already stood as asked (rev ${head.rev}).`,
      );
      if (outcome.gone.length > 0) {
        lines.push(
          `- ${plural(outcome.gone.length, 'document')} already deleted for good by an earlier press.`,
        );
      }
      return {
        status: 'saved',
        note: `Nothing to change:\n${lines.join('\n')}`,
      };
    }
    case 'done': {
      const lines: string[] = [];
      for (const { head, from, fromHandle } of outcome.documents) {
        if (outcome.deleted) {
          lines.push(
            `- ${fromHandle} in ${await label(from)} (${from}), rev ${head.rev}: deleted for good.`,
          );
          continue;
        }
        const now = `${head.handle} in ${await label(head.place)} (${head.place}), rev ${head.rev}, ${head.status}${head.approvedAt === null ? ', search only' : ''}`;
        lines.push(
          step.action === 'move' || step.action === 'rename'
            ? `- ${fromHandle} in ${await label(from)} (${from}) → ${now}.`
            : `- ${now}.`,
        );
      }
      return { status: 'saved', note: lines.join('\n') };
    }
  }
}
