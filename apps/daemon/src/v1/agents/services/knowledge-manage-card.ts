import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  KNOWLEDGE_MANAGE_ACTIONS,
  type KnowledgeAudience,
  type KnowledgeHead,
  type KnowledgeManageAction,
  type KnowledgeManageInput,
  type KnowledgeManageOutcome,
  type KnowledgeReference,
} from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { GLOBAL_PLACE_KEY } from '../../knowledge/utils/knowledge-text';
import type { RunPlace } from '../../projects/projects.types';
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

/** What `knowledge_manage` was asked for, with the places the call reaches. */
export interface KnowledgeManageArgs {
  action: KnowledgeManageAction;
  documents: { handle: string; rev?: number }[];
  /** `move`: `global`, `team:<slug>` or `project:<id>`. */
  to?: string;
  /** `move` or `rename` of one document: the handle it takes. */
  handle?: string;
  reason: string;
  /** Another project or team whose documents the call acts on, where the chat may name one. */
  project?: string;
  team?: string;
  /** The places the call reads, set by the tool from the run or the place it named; never an argument. */
  scope?: RunPlace;
}

interface KnowledgeManagePlan extends KnowledgeManageInput {
  [key: string]: unknown;
  handles: string[];
}

const PRIMARY: Readonly<Record<KnowledgeManageAction, string>> = {
  move: 'Move',
  rename: 'Rename',
  archive: 'Archive',
  restore: 'Restore',
  delete: 'Delete for good',
  index: 'Put in every chat',
  search_only: 'Keep to search only',
};

function plural(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

function notSaved(reason: string): HostResourceOutcome {
  return { status: 'not-saved', reason };
}

/**
 * `knowledge_manage` — one lifecycle step on knowledge documents the calling
 * chat can see, behind a card that names each document, where it goes, who
 * gains or loses it and which references stop reaching it. The press writes
 * through `KnowledgeService.manage`, the operation the Knowledge page uses,
 * with every document pinned at the rev the card showed.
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
    if (!this.knowledge.agentsMayWrite) {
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
      const head = await this.knowledge.reachable(scope, document.handle);
      if (head === null) {
        return refusal(
          'NOT_FOUND',
          `no document ${document.handle} this chat can see — find it with ${HOST_KNOWLEDGE_SEARCH_TOOL} (status "archived" for an archived one)`,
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
    const step: KnowledgeManageInput = {
      action: args.action,
      documents: heads.map((head) => ({ id: head.id, rev: head.rev })),
      ...(args.to === undefined ? {} : { to: args.to }),
      ...(args.handle === undefined ? {} : { handle: args.handle }),
      ...(args.action === 'delete' ? { archiveFirst: true as const } : {}),
    };
    const checked = await this.knowledge.checkManage(step);
    if ('code' in checked) {
      return refusal(checked.code, checked.reason);
    }
    const acting = heads.filter((_, index) => checked.changes[index]);
    if (acting.length === 0) {
      return refusal(
        'NOTHING_TO_DO',
        `${heads.map((head) => head.handle).join(', ')} already ${heads.length === 1 ? 'stands' : 'stand'} as asked; nothing changed`,
      );
    }
    const plan: KnowledgeManagePlan = {
      ...step,
      documents: acting.map((head) => ({ id: head.id, rev: head.rev })),
      handles: acting.map((head) => head.handle),
    };
    return {
      ok: true,
      card: {
        toolName: HOST_KNOWLEDGE_MANAGE_TOOL,
        plan,
        input: await this.cardOf(args, acting, heads.length - acting.length),
      },
    };
  }

  async write(plan: Record<string, unknown>): Promise<HostResourceOutcome> {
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
    alreadyDone: number,
  ): Promise<ResourceCardInput> {
    const label = (key: string) => this.knowledge.placeLabel(key);
    const first = heads[0] as KnowledgeHead;
    const name =
      heads.length === 1 ? first.handle : plural(heads.length, 'document');
    const changes: ResourceCardChange[] = [];
    const consequences: ResourceCardConsequence[] = [];
    const notices: string[] = [];
    const where = await label(first.placeKey);
    let summary = `${PRIMARY[args.action]} ${name}`;
    let primary = PRIMARY[args.action];
    switch (args.action) {
      case 'move':
      case 'rename': {
        const to =
          args.action === 'move' ? (args.to as string) : first.placeKey;
        const toLabel = await label(to);
        const references: KnowledgeReference[] = [];
        for (const head of heads) {
          const handle = args.handle ?? head.handle;
          changes.push({
            label: head.handle,
            was: `${await label(head.placeKey)} · ${head.handle}`,
            becomes: `${toLabel} · ${handle}`,
            tag: 'changed',
          });
          references.push(
            ...(await this.knowledge.lostReferences(head, {
              placeKey: to,
              handle,
            })),
          );
        }
        summary =
          args.action === 'move'
            ? `Move ${name} to ${toLabel}`
            : `Rename ${first.handle} to ${args.handle ?? first.handle}`;
        if (args.action === 'move' && heads.length > 1) {
          primary = `Move ${plural(heads.length, 'document')}`;
        }
        for (const from of new Set(heads.map((head) => head.placeKey))) {
          const preview = await this.knowledge.movePreview(
            heads.find((head) => head.placeKey === from)?.id ?? first.id,
            {
              to,
              ...(args.handle === undefined ? {} : { handle: args.handle }),
            },
          );
          if ('code' in preview) {
            continue;
          }
          for (const audience of preview.gains) {
            consequences.push({
              kind: 'affected',
              label: 'Gains access',
              detail: await audienceWords(audience, label),
            });
            notices.push(
              `Widens access: ${name} will be read by ${await audienceWords(audience, label)}.`,
            );
          }
          for (const audience of preview.loses) {
            consequences.push({
              kind: 'affected',
              label: 'Loses access',
              detail: await audienceWords(audience, label),
            });
          }
          for (const other of preview.shadowedBy) {
            consequences.push({
              kind: 'affected',
              label: `Same handle in ${await label(other)}`,
              detail: '— its own document still answers its chats',
            });
          }
          for (const other of preview.hides) {
            consequences.push({
              kind: 'affected',
              label: `Same handle in ${await label(other)}`,
              detail: `— hidden from ${toLabel}'s chats by this one`,
            });
          }
        }
        for (const reference of references) {
          consequences.push({
            kind: 'affected',
            label: `${referenceWords(reference)} names it`,
            detail:
              reference.after === 'none'
                ? '— that reference stops working'
                : '— that reference keeps working only in some chats',
          });
        }
        consequences.push({
          kind: 'kept',
          label: 'The same document',
          detail: '— id, text, revision and history kept; no copy is made',
        });
        break;
      }
      case 'archive':
        summary = `Archive ${name} in ${where}`;
        consequences.push(
          {
            kind: 'affected',
            label: 'Agents stop reading it',
            detail: '— out of search and every new chat’s index',
          },
          {
            kind: 'kept',
            label: 'Text and history',
            detail: '— Restore brings it back',
          },
        );
        break;
      case 'restore':
        summary = `Restore ${name} in ${where}`;
        consequences.push({
          kind: 'affected',
          label: 'Agents read it again',
          detail: `— in ${where}`,
        });
        notices.push(
          `Widens access: ${name} will be read again by ${await audienceWords({ place: first.placeKey, except: null }, label)}.`,
        );
        break;
      case 'delete': {
        const active = heads.some((head) => head.status === 'active');
        primary = active ? 'Archive and delete' : 'Delete for good';
        summary = `Delete ${name} in ${where} for good`;
        consequences.push(
          {
            kind: 'deleted',
            label:
              heads.length === 1
                ? 'The document'
                : plural(heads.length, 'document'),
            detail: '— its text and every version',
          },
          {
            kind: 'deleted',
            label: 'Its handle',
            detail: '— freed for another document',
          },
        );
        notices.push(
          active
            ? 'Cannot be undone. Only an archived document is deleted, so this archives it first and then deletes it. Archive alone keeps it restorable.'
            : 'Cannot be undone. Restore would bring an archived document back; this removes it for good.',
        );
        break;
      }
      case 'index':
        summary = `Put ${name} in every new chat of ${where}`;
        consequences.push({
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
      case 'search_only':
        summary = `Keep ${name} to search only`;
        consequences.push({
          kind: 'affected',
          label: 'Left out of new chats’ index',
          detail: '— agents still find it by search',
        });
        break;
    }
    if (alreadyDone > 0) {
      consequences.push({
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
      ...(changes.length === 0 ? {} : { changes }),
      consequences,
      ...(notices.length === 0 ? {} : { notices: [...new Set(notices)] }),
    };
  }
}

function refusal(code: string, message: string): ResourceCardPrepared {
  return { ok: false, code, message };
}

async function audienceWords(
  audience: KnowledgeAudience,
  label: (key: string) => Promise<string>,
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
  const pins: { id: string; rev: number }[] = [];
  for (const entry of documents as unknown[]) {
    const pin = entry as { id?: unknown; rev?: unknown };
    if (typeof pin.id !== 'string' || typeof pin.rev !== 'number') {
      return null;
    }
    pins.push({ id: pin.id, rev: pin.rev });
  }
  return {
    action: action as KnowledgeManageAction,
    documents: pins,
    ...(typeof plan.to === 'string' ? { to: plan.to } : {}),
    ...(typeof plan.handle === 'string' ? { handle: plan.handle } : {}),
    ...(plan.archiveFirst === true ? { archiveFirst: true as const } : {}),
  };
}

async function outcomeOf(
  outcome: KnowledgeManageOutcome,
  step: KnowledgeManageInput,
  label: (key: string) => Promise<string>,
): Promise<HostResourceOutcome> {
  switch (outcome.kind) {
    case 'refused':
      return notSaved(`${outcome.code}: ${outcome.reason}`);
    case 'stale':
      return notSaved(
        `${outcome.document.handle} changed since the card was shown (now rev ${outcome.document.rev}) — read it again`,
      );
    case 'unchanged':
      return {
        status: 'saved',
        note: `Nothing to change: ${outcome.documents.map((head) => head.handle).join(', ')} already stood as asked.`,
      };
    case 'done': {
      const lines: string[] = [];
      for (const { head, from, fromHandle } of outcome.documents) {
        if (outcome.deleted) {
          lines.push(
            `- ${fromHandle} in ${await label(from)}: deleted for good.`,
          );
          continue;
        }
        const now = `${head.handle} in ${await label(head.place)}, rev ${head.rev}, ${head.status}${head.approvedAt === null ? ', search only' : ''}`;
        lines.push(
          step.action === 'move' || step.action === 'rename'
            ? `- ${fromHandle} in ${await label(from)} → ${now}.`
            : `- ${now}.`,
        );
      }
      return { status: 'saved', note: lines.join('\n') };
    }
  }
}
