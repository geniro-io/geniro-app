import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';

import {
  KNOWLEDGE_MANAGE_ACTIONS,
  type KnowledgeAudience,
  type KnowledgeHead,
  type KnowledgeManageAction,
  type KnowledgeManageArgs,
  type KnowledgeManageInput,
  type KnowledgeManageOutcome,
  type KnowledgeMovePreview,
  type KnowledgeNamedPlan,
  type KnowledgeReference,
} from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { conditionsOf } from '../../knowledge/utils/knowledge-audience';
import { placeKeysOf, placeOfKey } from '../../knowledge/utils/knowledge-text';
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
  type ResourceCardContext,
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from './resource-card.service';

/** A card's plan as it is stored: written by `prepare`, read back at the press. */
const KnowledgeCardPlanSchema = z.object({
  action: z.enum(KNOWLEDGE_MANAGE_ACTIONS),
  documents: z.array(
    z.object({
      id: z.string(),
      rev: z.number(),
      consent: z.string(),
      named: z.string(),
    }),
  ),
  reach: z.array(z.string()),
  to: z.string().optional(),
  handle: z.string().optional(),
  version: z.number().optional(),
  archiveFirst: z.literal(true).optional(),
});

const PRIMARY: Readonly<Record<KnowledgeManageAction, string>> = {
  move: 'Move',
  rename: 'Rename',
  archive: 'Archive',
  restore: 'Restore',
  delete: 'Delete for good',
  index: 'List in every new chat',
  search_only: 'Stop listing',
  restore_version: 'Bring back this version',
};

type Label = (key: string) => Promise<string>;

/** A step as its card pins it, without the documents. */
type KnowledgeCardStep = Omit<KnowledgeManageInput, 'documents'>;

/** One document of a card, with the handle the card showed it under. */
interface KnowledgeCardPin {
  id: string;
  rev: number;
  consent: string;
  named: string;
}

/** What a press reads back off its card; `reach` is the places the chat saw. */
interface KnowledgeCardPress {
  step: KnowledgeCardStep;
  pins: KnowledgeCardPin[];
  reach: string[];
}

function plural(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

/** How a card's own line names the documents it acts on. */
function documentsWords(heads: readonly KnowledgeHead[]): string {
  return heads.length === 1
    ? (heads[0] as KnowledgeHead).handle
    : plural(heads.length, 'document');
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
 * showed, and only while the user still lets agents change knowledge. What
 * the press answers names a document as the card did and a place outside the
 * chat's reach by its key alone: a document may have gone since where the
 * chat cannot see it.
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

  async prepare(
    args: KnowledgeManageArgs,
    { runId }: ResourceCardContext,
  ): Promise<ResourceCardPrepared> {
    if (
      !this.knowledge.isOnFor(runId) ||
      !this.knowledge.ofRun(runId).agentsMayWrite
    ) {
      return refusal(
        'KNOWLEDGE_READ_ONLY',
        'the user lets agents read knowledge, not change it — tell the user what should change',
      );
    }
    const { scope } = args;
    if (scope === undefined) {
      return refusal('NOT_FOUND', 'the call reached no knowledge place');
    }
    const step: KnowledgeCardStep = {
      action: args.action,
      ...(args.to === undefined ? {} : { to: args.to }),
      ...(args.handle === undefined ? {} : { handle: args.handle }),
      ...(args.version === undefined ? {} : { version: args.version }),
      ...(args.action === 'delete' ? { archiveFirst: true as const } : {}),
    };
    const knowledge = this.knowledge.ofRun(runId);
    const plan = await knowledge.planNamed(
      scope,
      args.documents.map(({ handle, rev, archived }) => ({
        handle: handle.trim(),
        status:
          args.action === 'restore' || archived === true
            ? 'archived'
            : 'active',
        ...(rev === undefined ? {} : { rev }),
      })),
      step,
    );
    const reach = placeKeysOf(scope);
    const seen = new Set(reach);
    if (plan.kind !== 'plan') {
      return refusalOf(plan, step, seen);
    }
    const acting = plan.steps.filter(({ changes }) => changes);
    if (acting.length === 0) {
      return refusal(
        'NOTHING_TO_DO',
        `${plan.steps.map(({ head }) => head.handle).join(', ')} already ${plan.steps.length === 1 ? 'stands' : 'stand'} as asked; nothing changed`,
      );
    }
    const pins: KnowledgeCardPin[] = acting.map(({ head, consent }) => ({
      id: head.id,
      rev: head.rev,
      consent,
      named: head.handle,
    }));
    return {
      ok: true,
      card: {
        toolName: HOST_KNOWLEDGE_MANAGE_TOOL,
        plan: { ...step, documents: pins, reach },
        ...(step.to === undefined || seen.has(step.to)
          ? {}
          : {
              told: `${PRIMARY.move} ${documentsWords(acting.map(({ head }) => head))} to ${step.to}`,
            }),
        input: await this.cardOf(
          knowledge,
          args,
          acting.map(({ head }) => head),
          new Map(
            acting.flatMap(({ head, preview }) =>
              preview === null ? [] : [[head.id, preview]],
            ),
          ),
          seen,
          plan.steps.length - acting.length,
        ),
      },
    };
  }

  async write(
    plan: Record<string, unknown>,
    { runId }: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const knowledge = this.knowledge.ofRun(runId);
    const pressed = readPlan(plan);
    if (pressed === null) {
      return notSaved('the card no longer reads as a knowledge step');
    }
    const { step, pins, reach } = pressed;
    return outcomeOf(
      await knowledge.manage({
        ...step,
        documents: pins.map(({ id, rev, consent }) => ({ id, rev, consent })),
        byAgent: true,
      }),
      pressed,
      async (key) =>
        reach.includes(key)
          ? `${await knowledge.placeLabel(key)} (${key})`
          : key,
    );
  }

  private async cardOf(
    knowledge: KnowledgeService,
    args: KnowledgeManageArgs,
    heads: readonly KnowledgeHead[],
    previews: ReadonlyMap<string, KnowledgeMovePreview>,
    seen: ReadonlySet<string>,
    alreadyDone: number,
  ): Promise<ResourceCardInput> {
    const label: Label = (key) => knowledge.placeLabel(key);
    const first = heads[0] as KnowledgeHead;
    const single = heads.length === 1;
    const name = documentsWords(heads);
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
        const readerLabel = async (key: string) =>
          seen.has(key) || key === to ? label(key) : null;
        const readersWords = (audience: KnowledgeAudience) =>
          audienceWords(audience, readerLabel);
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
          if (head.status === 'archived') {
            const history =
              preview.earlierVersions === 0
                ? ''
                : `, with its ${plural(preview.earlierVersions, 'earlier version')}`;
            add({
              kind: 'none',
              label: `${owner}Nobody reads it now`,
              detail: `— it is archived; once restored it is read by ${(await Promise.all(preview.gains.map(readersWords))).join('; ')}${history}`,
            });
            continue;
          }
          for (const audience of preview.gains) {
            const who = await readersWords(audience);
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
              detail: await readersWords(audience),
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
              await Promise.all(preview.gains.map(readersWords))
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
              '— documents, teams or projects this chat cannot see hold or name this handle too; “Who can read it” on the Knowledge page lists them',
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
          detail: '— out of search and every new chat’s list',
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
            {
              places: conditionsOf(placeOfKey(head.placeKey)),
              except: [],
            },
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
        summary = `List ${name} in every new chat of ${where}`;
        add({
          kind: 'affected',
          label: 'Listed in every new chat',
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
        summary = `Stop listing ${name} in new chats`;
        add({
          kind: 'affected',
          label: 'Not listed in new chats',
          detail: '— agents still find it by searching',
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
  const listing = head.listed
    ? 'listed in every new chat'
    : 'not listed in new chats';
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
      return row(
        `${listing} · ${place}`,
        `listed in every new chat · ${place}`,
      );
    case 'search_only':
      return row(`${listing} · ${place}`, `not listed in new chats · ${place}`);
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

/**
 * Why no card was shown, in what the calling chat may see: a handle taken
 * where it cannot look is refused with neither a free one nor that place's
 * name.
 */
function refusalOf(
  plan: Exclude<KnowledgeNamedPlan, { kind: 'plan' }>,
  step: KnowledgeCardStep,
  seen: ReadonlySet<string>,
): ResourceCardPrepared {
  switch (plan.kind) {
    case 'missing':
      return refusal(
        'NOT_FOUND',
        plan.status === 'archived'
          ? `no archived document ${plan.handle} this chat can see — find it with ${HOST_KNOWLEDGE_SEARCH_TOOL} with status "archived"`
          : `no active document ${plan.handle} this chat can see — find it with ${HOST_KNOWLEDGE_SEARCH_TOOL}, or pass archived: true for an archived one`,
      );
    case 'stale':
      return refusal(
        'KNOWLEDGE_STALE',
        `${plan.handle} is at rev ${plan.rev} now, not the one you read — read it again before acting on it`,
      );
    case 'refused':
      return plan.code === 'HANDLE_TAKEN' &&
        step.to !== undefined &&
        !seen.has(step.to)
        ? refusal(
            'HANDLE_TAKEN',
            `that handle cannot be used in ${step.to}; nothing was overwritten — ask the user which handle to give it there`,
          )
        : refusal(plan.code, plan.reason);
  }
}

/** Whether the calling chat reads the text a reference sits in: it stands in every place that text asks for. */
function readableBy(
  reference: KnowledgeReference,
  seen: ReadonlySet<string>,
): boolean {
  return reference.readers.every((key) => seen.has(key));
}

/** An audience in words; a place `label` gives no name for is one the chat cannot see. */
async function audienceWords(
  audience: KnowledgeAudience,
  label: (key: string) => Promise<string | null>,
): Promise<string> {
  const where = await Promise.all(audience.places.toReversed().map(label));
  const who =
    where.length === 0
      ? 'every chat'
      : `chats of ${where.map((name) => name ?? 'a place this chat cannot see').join(' in ')}`;
  const names = await Promise.all(audience.except.map(label));
  const apart = names.filter((name) => name !== null);
  if (apart.length < names.length) {
    apart.push('places this chat cannot see');
  }
  return apart.length === 0
    ? who
    : `${who}, apart from those of ${listed(apart)}`;
}

/** "A", "A and B", "A, B and C". */
function listed(names: readonly string[]): string {
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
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

function readPlan(plan: Record<string, unknown>): KnowledgeCardPress | null {
  const read = KnowledgeCardPlanSchema.safeParse(plan);
  if (!read.success) {
    return null;
  }
  const { documents, reach, ...step } = read.data;
  return { step, pins: documents, reach };
}

/** What a press came to; `where` words a place as the calling chat may read it. */
async function outcomeOf(
  outcome: KnowledgeManageOutcome,
  { step, pins }: KnowledgeCardPress,
  where: Label,
): Promise<HostResourceOutcome> {
  switch (outcome.kind) {
    case 'refused':
      if (outcome.code === 'KNOWLEDGE_READ_ONLY') {
        return notSaved(
          'the user no longer lets agents change knowledge, so this card no longer applies; nothing was written',
        );
      }
      return movedOn(pins);
    case 'stale':
      return movedOn(pins);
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
            `- ${fromHandle} in ${await where(from)}, rev ${head.rev}: deleted for good.`,
          );
          continue;
        }
        const now = `${head.handle} in ${await where(head.place)}, rev ${head.rev}, ${head.status}${head.listed ? '' : ', not listed in new chats'}`;
        lines.push(
          step.action === 'move' || step.action === 'rename'
            ? `- ${fromHandle} in ${await where(from)} → ${now}.`
            : `- ${now}.`,
        );
      }
      return { status: 'saved', note: lines.join('\n') };
    }
  }
}

/** A press whose card no longer holds: said of the documents as the card named them, never of what they are now. */
function movedOn(pins: readonly KnowledgeCardPin[]): HostResourceOutcome {
  return notSaved(
    `KNOWLEDGE_CHANGED: ${pins.map(({ named }) => named).join(', ')} or what this step does changed since the card was shown; nothing was written — find it again and ask again`,
  );
}
