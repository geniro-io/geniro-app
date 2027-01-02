import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';

import {
  KNOWLEDGE_HANDLE_PATTERN,
  KNOWLEDGE_MANAGE_ACTIONS,
  type KnowledgeHead,
  type KnowledgeManageArgs,
  type KnowledgeManageInput,
  type KnowledgeManageOutcome,
  type KnowledgeNamedPlan,
} from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import { placeKeysOf } from '../../knowledge/utils/knowledge-text';
import type { RunPlace } from '../../projects/projects.types';
import {
  HOST_KNOWLEDGE_MANAGE_TOOL,
  HOST_KNOWLEDGE_SEARCH_TOOL,
  type HostResourceOutcome,
} from '../chat.types';
import {
  knowledgePrimaryOf,
  knowledgeStepCard,
  plural,
} from '../utils/knowledge-step-card';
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
 * chat can see, behind a card that says which document, why, what stands in
 * for it, what is lost and who still names it (`knowledgeStepCard`). A place
 * the chat cannot see is never named there. The references an archive or a
 * delete lists are not part of its consent, unlike a move's: a text that
 * names the document only later does not stop the press. The press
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
    const heads = acting.map(({ head }) => head);
    const replacedBy = await this.replacementOf(
      knowledge,
      scope,
      args.replacedBy,
      heads,
    );
    if (replacedBy !== null && 'ok' in replacedBy) {
      return replacedBy;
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
              told: `Move ${documentsWords(heads)} to ${step.to}`,
            }),
        input: {
          resource: 'knowledge',
          action: args.action === 'delete' ? 'delete' : 'change',
          name: documentsWords(heads),
          summary: await this.summaryOf(knowledge, args, heads),
          primary: knowledgePrimaryOf(args.action, heads.length),
          knowledge: await knowledgeStepCard({
            args,
            steps: acting,
            seen,
            label: (key) => knowledge.placeLabel(key),
            replacedBy,
            alreadyDone: plan.steps.length - acting.length,
          }),
        },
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

  /** One line for the log, the agent's result and a text search: the handles and places as they stand. */
  private async summaryOf(
    knowledge: KnowledgeService,
    args: KnowledgeManageArgs,
    heads: readonly KnowledgeHead[],
  ): Promise<string> {
    const label: Label = (key) => knowledge.placeLabel(key);
    const [first] = heads as [KnowledgeHead, ...KnowledgeHead[]];
    const name = documentsWords(heads);
    const places = [...new Set(heads.map((head) => head.placeKey))];
    const where =
      places.length === 1
        ? await label(first.placeKey)
        : plural(places.length, 'place');
    switch (args.action) {
      case 'move':
        return `Move ${name} to ${await label(args.to ?? first.placeKey)}`;
      case 'rename':
        return `Rename ${first.handle} to ${args.handle ?? first.handle}`;
      case 'archive':
        return `Archive ${name} in ${where}`;
      case 'restore':
        return `Restore ${name} in ${where}`;
      case 'delete':
        return `Delete ${name} in ${where} for good`;
      case 'index':
        return `List ${name} in every new chat of ${where}`;
      case 'search_only':
        return `Stop listing ${name} in new chats`;
      case 'restore_version':
        return `Bring back version ${args.version ?? '?'} of ${first.handle} in ${where}`;
    }
  }

  /**
   * The document an archive or a delete leaves in its stead: the one of that
   * handle, null when the argument is no handle but a file's path, or why it
   * cannot stand in.
   */
  private async replacementOf(
    knowledge: KnowledgeService,
    scope: RunPlace,
    named: string | undefined,
    leaving: readonly KnowledgeHead[],
  ): Promise<KnowledgeHead | ResourceCardPrepared | null> {
    if (named === undefined || !KNOWLEDGE_HANDLE_PATTERN.test(named)) {
      return null;
    }
    const found = await knowledge.reachable(scope, named, 'active');
    if (found === null) {
      return refusal(
        'NOT_FOUND',
        `no active document ${named} this chat can see to stand in — name a document ${HOST_KNOWLEDGE_SEARCH_TOOL} finds, or a file by its path, or leave replaced_by out when nothing does`,
      );
    }
    return leaving.some((head) => head.id === found.id)
      ? refusal(
          'INVALID_DOCUMENT',
          `${named} goes away in this same step, so it replaces nothing`,
        )
      : found;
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
