import type {
  KnowledgeAudience,
  KnowledgeHead,
  KnowledgeManageAction,
  KnowledgeManageArgs,
  KnowledgeMovePreview,
  KnowledgeNamedPlan,
  KnowledgeReference,
} from '../../knowledge/knowledge.types';
import { GLOBAL_PLACE_KEY } from '../../knowledge/utils/knowledge-text';
import type {
  ResourceCardCheck,
  ResourceCardKnowledge,
  ResourceCardRoute,
} from '../chat.types';

/** One document a step changes, with what the store says the step does to it. */
export type KnowledgeActingStep = Extract<
  KnowledgeNamedPlan,
  { kind: 'plan' }
>['steps'][number];

type Label = (key: string) => Promise<string>;
type CheckItem = ResourceCardCheck['items'][number];

/** What no reference search reads, so a clean answer never claims it. */
const UNSEEN =
  'Not checked: project files, memory notes, board cards, saved and scheduled prompts, Manager instructions, open chats';

const PRIMARY: Readonly<Record<KnowledgeManageAction, string>> = {
  move: 'Move',
  rename: 'Rename',
  archive: 'Archive',
  restore: 'Restore',
  delete: 'Delete for good',
  index: 'List it',
  search_only: 'Stop listing',
  restore_version: 'Bring back',
};

const PRIMARY_OF_SEVERAL: Readonly<
  Partial<Record<KnowledgeManageAction, string>>
> = {
  move: 'Move',
  archive: 'Archive',
  restore: 'Restore',
  delete: 'Delete',
  index: 'List',
};

/** The filled button of a step on `count` documents. */
export function knowledgePrimaryOf(
  action: KnowledgeManageAction,
  count: number,
): string {
  const several = PRIMARY_OF_SEVERAL[action];
  return count === 1 || several === undefined
    ? PRIMARY[action]
    : `${several} all ${count}`;
}

export function plural(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

function capitalized(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** "A", "A and B", "A, B and C". */
function listed(names: readonly string[]): string {
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}

function grouped<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
): [T, ...T[]][] {
  const groups = new Map<string, [T, ...T[]]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [item]);
    } else {
      group.push(item);
    }
  }
  return [...groups.values()];
}

/** Whether the calling chat reads the text a reference sits in: it stands in every place that text asks for. */
function readableBy(
  reference: KnowledgeReference,
  seen: ReadonlySet<string>,
): boolean {
  return reference.readers.every((key) => seen.has(key));
}

function sourceWords(reference: KnowledgeReference): string {
  switch (reference.kind) {
    case 'document':
      return `document “${reference.label}”`;
    case 'project':
      return `project ${reference.label}’s instructions`;
    case 'team':
      return `team ${reference.label}’s instructions`;
    case 'overlay':
      return `team ${reference.label}`;
    case 'agent':
      return `agent ${reference.label}’s instructions`;
    case 'label':
      return `label ${reference.label}’s instructions`;
    case 'task_type':
      return `task type ${reference.label}’s instructions`;
    case 'instructions':
      return 'your custom instructions';
  }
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

interface Mention {
  head: KnowledgeHead;
  reference: KnowledgeReference;
}

function effectWords(
  { head, reference }: Mention,
  sources: number,
  titles: number,
): string {
  if (head.status === 'archived') {
    return 'It is archived, so they do not find it now either';
  }
  const one =
    sources === 1 &&
    (reference.kind === 'document' || reference.kind === 'overlay');
  const readers = one ? 'its readers' : 'they';
  const who =
    reference.reach === 'all'
      ? capitalized(readers)
      : `In some chats ${readers}`;
  switch (reference.effect) {
    case 'loses':
      return `${who} will stop finding ${titles > 1 ? 'them' : one ? 'this document' : 'it'}`;
    case 'redirects':
      return `${who} will find another document of the same short name instead`;
    case 'captures':
      return `${who} will find this document instead of the one meant there`;
  }
}

/** The texts the chat can see that find a document differently afterwards, a line for each thing that happens to them. */
function mentionItems(
  mentions: readonly Mention[],
  several: boolean,
  oldName: boolean,
): CheckItem[] {
  return grouped(mentions, (mention) =>
    JSON.stringify([
      mention.reference.effect,
      mention.reference.reach,
      mention.head.status,
      ...(several ? [mention.reference.kind, mention.reference.id] : []),
    ]),
  ).map((group): CheckItem => {
    const [first] = group;
    const sources = [
      ...new Set(group.map(({ reference }) => sourceWords(reference))),
    ];
    const titles = [...new Set(group.map(({ head }) => `“${head.title}”`))];
    const named = several
      ? `: ${listed(titles)}`
      : oldName && first.reference.effect !== 'captures'
        ? ', by the old name'
        : '';
    return {
      text: `${capitalized(listed(sources))}${named}. ${effectWords(first, sources.length, titles.length)}`,
      ...(first.head.status === 'archived' ? {} : { warn: true as const }),
    };
  });
}

/**
 * The card of one `knowledge_manage` step as the user reads it. A place or a
 * text the calling chat cannot see (`seen`) is never named, except the one
 * the agent itself asked to move to.
 */
export async function knowledgeStepCard({
  args,
  steps,
  seen,
  label,
  replacedBy,
  alreadyDone,
}: {
  args: KnowledgeManageArgs;
  steps: readonly KnowledgeActingStep[];
  seen: ReadonlySet<string>;
  label: Label;
  /** The document an archive or a delete names in its stead; null when it names a file or nothing. */
  replacedBy: KnowledgeHead | null;
  /** How many of the documents asked for already stand as asked. */
  alreadyDone: number;
}): Promise<ResourceCardKnowledge> {
  const [only] = steps as [KnowledgeActingStep, ...KnowledgeActingStep[]];
  const several = steps.length > 1;
  const it = several ? 'them' : 'it';
  const its = several ? 'their' : 'its';
  const placeName = async (key: string): Promise<string> =>
    capitalized(await label(key));
  const readersOf = async (key: string): Promise<string> =>
    key === GLOBAL_PLACE_KEY ? 'every chat' : `chats of ${await label(key)}`;
  const places = [...new Set(steps.map(({ head }) => head.placeKey))];
  const [firstPlace = GLOBAL_PLACE_KEY] = places;
  const archived = steps.filter(({ head }) => head.status === 'archived');
  const routes: ResourceCardRoute[] = [];
  const checks: ResourceCardCheck[] = [];
  let after = '';

  switch (args.action) {
    case 'move': {
      const to = args.to ?? GLOBAL_PLACE_KEY;
      const target =
        to === GLOBAL_PLACE_KEY ? 'Every chat' : await placeName(to);
      const from =
        places.length > 1
          ? plural(places.length, 'place')
          : firstPlace === GLOBAL_PLACE_KEY
            ? 'Every chat'
            : await placeName(firstPlace);
      const allArchived = archived.length === steps.length;
      routes.push({
        label: several ? 'Who reads them' : 'Who reads it',
        was: allArchived ? `${from}, before it was archived` : from,
        becomes: allArchived ? `${target}, once restored` : target,
      });
      const renamed =
        args.handle !== undefined && args.handle !== only.head.handle;
      if (renamed) {
        routes.push({
          label: 'Short name',
          was: only.head.handle,
          becomes: args.handle as string,
        });
      }
      const kept = renamed
        ? 'Text stays the same.'
        : several
          ? 'Texts and short names stay the same.'
          : 'Text and short name stay the same.';
      after = allArchived
        ? `${several ? 'They stay' : 'It stays'} archived. Once restored, ${await readersOf(to)} will find ${it}.`
        : `${capitalized(await readersOf(to))} will find ${it}. ${kept}`;
      break;
    }
    case 'rename':
      routes.push({
        label: 'Short name',
        was: only.head.handle,
        becomes: args.handle ?? only.head.handle,
      });
      after = 'Only the short name changes. Text and history stay.';
      break;
    case 'archive':
      after = several
        ? 'Agents stop finding them. You can restore each in Knowledge.'
        : 'Agents stop finding it. You can restore it in Knowledge.';
      break;
    case 'restore': {
      routes.push({
        label: several ? 'Who reads them' : 'Who reads it',
        was: 'Nobody',
        becomes:
          places.length > 1
            ? listed(await Promise.all(places.map(placeName)))
            : capitalized(await readersOf(firstPlace)),
      });
      after = several
        ? 'Agents find them again, with their texts and every version.'
        : `Agents find it again, with its text${only.earlierVersions === 0 ? '' : ` and all ${only.earlierVersions + 1} versions`}.`;
      break;
    }
    case 'delete':
      after = several
        ? `Deletes ${steps.length} documents with every version. This cannot be undone.`
        : `Deletes its text${only.earlierVersions === 0 ? '' : ` and all ${only.earlierVersions + 1} versions`}. This cannot be undone.`;
      break;
    case 'index': {
      const unreviewed = steps.filter(({ head }) => head.approvedAt === null);
      if (unreviewed.length > 0) {
        checks.push({
          label: 'Your review',
          items: [
            {
              text: several
                ? `${unreviewed.length} of them not reviewed yet: an agent wrote them. Listing them approves their text`
                : 'Not reviewed yet: an agent wrote it. Listing it approves its text',
              warn: true,
            },
          ],
        });
      }
      after =
        places.length > 1 || firstPlace === GLOBAL_PLACE_KEY
          ? `${places.length > 1 ? 'New chats of their places' : 'Every new chat'} will start with ${its} title${several ? 's' : ''}.`
          : `New ${await readersOf(firstPlace)} will start with ${its} title${several ? 's' : ''}.`;
      break;
    }
    case 'search_only':
      after = `New chats start without ${its} title${several ? 's' : ''}. Agents still find ${it} by searching.`;
      break;
    case 'restore_version':
      routes.push({
        label: 'Version',
        was: `${only.head.rev}, in use now`,
        becomes: String(args.version ?? '?'),
      });
      after = `Agents read the text of version ${args.version ?? '?'}. Version ${only.head.rev} stays in Versions.`;
      break;
  }

  if (args.action === 'rename' && only.head.status === 'active') {
    const readers = await Promise.all(
      (only.preview?.gains ?? []).map((audience) =>
        audienceWords(audience, async (key) =>
          seen.has(key) ? label(key) : null,
        ),
      ),
    );
    if (readers.length > 0) {
      checks.push({
        label: 'Who reads it',
        items: [
          {
            text: `${capitalized(listed(readers))} will find it too`,
            warn: true,
          },
        ],
      });
    }
  }

  const widened = steps.filter(
    ({ head, preview, earlierVersions }) =>
      earlierVersions > 0 &&
      (preview?.gains.length ?? 0) > 0 &&
      (args.action === 'move' || head.status === 'active'),
  );
  const [onlyWidened] = widened;
  if (onlyWidened !== undefined) {
    const versions = several
      ? `The earlier versions of ${plural(widened.length, 'document')}`
      : plural(onlyWidened.earlierVersions, 'earlier version');
    const open =
      several || onlyWidened.earlierVersions > 1 ? 'open them' : 'open it';
    checks.push({
      label: several ? 'Goes with them' : 'Goes with it',
      items: [
        {
          text: `${versions}. ${capitalized(its)} new readers can ${open} too`,
          warn: true,
        },
      ],
    });
  }

  const same = await sameNameItems(steps, seen, label, args);
  if (same.length > 0) {
    checks.push({ label: 'Same short name', items: same });
  }

  const mentioned = mentionCheck(args.action, steps, seen, several, args);
  if (mentioned !== null) {
    checks.push(mentioned);
  }
  if (alreadyDone > 0) {
    checks.push({
      label: 'Left out',
      items: [
        {
          text: `${plural(alreadyDone, 'more document')}, already as asked`,
        },
      ],
    });
  }

  return {
    step: args.action,
    documents: await Promise.all(
      steps.map(async ({ head }) => ({
        id: head.id,
        title: head.title,
        place: await placeName(head.placeKey),
        bytes: head.bodyBytes,
        lastReadAt: head.lastReadAt?.toISOString() ?? null,
        archived: head.status === 'archived',
      })),
    ),
    routes,
    reason: args.reason,
    ...(args.action === 'archive' || args.action === 'delete'
      ? {
          replacedBy:
            replacedBy !== null
              ? { kind: 'document' as const, title: replacedBy.title }
              : args.replacedBy === undefined
                ? null
                : { kind: 'path' as const, path: args.replacedBy },
          lost: args.lost ?? '',
        }
      : {}),
    checks,
    after,
  };
}

/** The documents of other places a moved or renamed one meets under its short name. */
async function sameNameItems(
  steps: readonly KnowledgeActingStep[],
  seen: ReadonlySet<string>,
  label: Label,
  args: KnowledgeManageArgs,
): Promise<CheckItem[]> {
  const items: CheckItem[] = [];
  let elsewhere = false;
  const add = (item: CheckItem): void => {
    if (!items.some(({ text }) => text === item.text)) {
      items.push(item);
    }
  };
  for (const { head, preview } of steps) {
    if (preview === null) {
      continue;
    }
    const which = steps.length > 1 ? `“${head.title}”: ` : '';
    for (const key of preview.shadowedBy) {
      if (seen.has(key)) {
        add({
          text: `${which}${capitalized(await label(key))} has a document of this name. Its chats go on reading their own`,
        });
      } else {
        elsewhere = true;
      }
    }
    for (const key of preview.hides) {
      if (seen.has(key)) {
        add({
          text: `${which}${capitalized(await label(key))} has a document of this name. Chats of ${await label(args.to ?? head.placeKey)} will read this one instead`,
          warn: true,
        });
      } else {
        elsewhere = true;
      }
    }
  }
  if (elsewhere) {
    add({
      text: 'Places this chat cannot see have a document of this name too. Who can read it, in Knowledge, lists them',
      warn: true,
    });
  }
  return items;
}

/** Who names the documents. A move that breaks nothing says nothing: its short name goes with it. */
function mentionCheck(
  action: KnowledgeManageAction,
  steps: readonly KnowledgeActingStep[],
  seen: ReadonlySet<string>,
  several: boolean,
  args: KnowledgeManageArgs,
): ResourceCardCheck | null {
  const found = steps.flatMap(({ head, preview, mentions }) => {
    const source: Pick<
      KnowledgeMovePreview,
      'references' | 'incomplete'
    > | null = preview ?? mentions;
    return source === null ? [] : [{ head, source }];
  });
  if (found.length === 0) {
    return null;
  }
  const all = found.flatMap(({ head, source }) =>
    source.references.map((reference): Mention => ({ head, reference })),
  );
  const visible = all.filter(({ reference }) => readableBy(reference, seen));
  const items = mentionItems(visible, several, args.handle !== undefined);
  if (visible.length < all.length) {
    const breaks = all.some(
      ({ head, reference }) =>
        head.status === 'active' && !readableBy(reference, seen),
    );
    const named = `${visible.length === 0 ? 'Texts' : 'Other texts'} this chat cannot see name ${several ? 'these documents' : 'it'} too`;
    items.push(
      breaks
        ? {
            text: `${named}. Agents reading them will find something else or nothing`,
            warn: true,
          }
        : { text: named },
    );
  }
  for (const gap of new Set(found.flatMap(({ source }) => source.incomplete))) {
    items.push({ text: `Not checked: ${gap}`, warn: true });
  }
  if (items.length === 0) {
    if (action === 'move') {
      return null;
    }
    items.push({ text: 'No instructions or other documents' });
  }
  return { label: 'Mentioned in', items, unseen: UNSEEN };
}
