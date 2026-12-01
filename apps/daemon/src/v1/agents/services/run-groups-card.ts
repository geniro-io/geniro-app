import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  HOST_DELETE_GROUP_TOOL,
  HOST_SAVE_GROUP_TOOL,
  type HostResourceOutcome,
  RESOURCE_CARD_UNSET,
  type ResourceCardChange,
  type ResourceCardInput,
  type RunGroupColor,
  type RunGroupWire,
} from '../chat.types';
import {
  notSavedOf,
  refusalOf,
  resourceRowHash,
} from '../utils/resource-card-values';
import {
  type ResourceCardAdapter,
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from './resource-card.service';
import {
  MAX_GROUPS,
  resolveAutoCwd,
  RunGroupsService,
} from './run-groups.service';

export interface SaveGroupArgs {
  id?: string;
  name: string;
  color?: RunGroupColor;
  autoCwd?: string | null;
  autoTeamId?: string | null;
}

export interface DeleteGroupArgs {
  id: string;
}

interface GroupFields {
  name: string;
  color: RunGroupColor | null;
  autoCwd: string | null;
  autoTeamId: string | null;
}

interface SaveGroupPlan extends GroupFields {
  id: string | null;
  hash: string | null;
}

interface DeleteGroupPlan {
  id: string;
  hash: string;
}

function fieldsOf(group: RunGroupWire): GroupFields {
  return {
    name: group.name,
    color: group.color,
    autoCwd: group.autoCwd,
    autoTeamId: group.autoTeamId,
  };
}

function hashOf(group: RunGroupWire): string {
  return resourceRowHash({ ...fieldsOf(group) });
}

function sameFields(a: GroupFields, b: GroupFields): boolean {
  return (
    a.name === b.name &&
    a.color === b.color &&
    a.autoCwd === b.autoCwd &&
    a.autoTeamId === b.autoTeamId
  );
}

/** The card a `save_group` call raises, and its write: a create or a change of one sidebar group. */
@Injectable()
export class SaveGroupCard
  implements ResourceCardAdapter<SaveGroupArgs>, OnModuleInit
{
  readonly toolName = HOST_SAVE_GROUP_TOOL;

  constructor(
    private readonly groups: RunGroupsService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: SaveGroupArgs): Promise<ResourceCardPrepared> {
    try {
      const id = args.id ?? null;
      const current = id === null ? null : await this.groups.get(id);
      if (current === null && (await this.groups.list()).length >= MAX_GROUPS) {
        return {
          ok: false,
          code: 'TOO_MANY_GROUPS',
          message: `a sidebar holds at most ${MAX_GROUPS} groups`,
        };
      }
      const base: GroupFields =
        current === null
          ? { name: '', color: null, autoCwd: null, autoTeamId: null }
          : fieldsOf(current);
      const next: GroupFields = {
        name: args.name,
        color: args.color ?? base.color,
        autoCwd:
          args.autoCwd === undefined
            ? base.autoCwd
            : args.autoCwd === null
              ? null
              : resolveAutoCwd(args.autoCwd),
        autoTeamId:
          args.autoTeamId === undefined ? base.autoTeamId : args.autoTeamId,
      };
      if (current !== null && sameFields(base, next)) {
        return {
          ok: false,
          code: 'NOTHING_TO_SAVE',
          message: 'nothing differs from the saved group',
        };
      }
      const plan: SaveGroupPlan = {
        id,
        ...next,
        hash: current === null ? null : hashOf(current),
      };
      return {
        ok: true,
        card: {
          toolName: this.toolName,
          plan: { ...plan },
          input:
            current === null
              ? this.createInput(next)
              : this.changeInput(base, next),
        },
      };
    } catch (error) {
      return refusalOf(error);
    }
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const saved = plan as unknown as SaveGroupPlan;
    try {
      if (saved.id === null) {
        const created = await this.groups.create({
          name: saved.name,
          color: saved.color ?? undefined,
          autoCwd: saved.autoCwd ?? undefined,
          autoTeamId: saved.autoTeamId ?? undefined,
        });
        return { status: 'saved', id: created.id };
      }
      const current = await this.groups.get(saved.id);
      if (hashOf(current) !== saved.hash) {
        return {
          status: 'not-saved',
          reason: 'the group changed since the card was shown',
        };
      }
      const updated = await this.groups.update(saved.id, {
        name: saved.name,
        color: saved.color ?? undefined,
        autoCwd: saved.autoCwd,
        autoTeamId: saved.autoTeamId,
      });
      return { status: 'saved', id: updated.id };
    } catch (error) {
      return notSavedOf(error);
    }
  }

  private createInput(next: GroupFields): ResourceCardInput {
    return {
      resource: 'group',
      action: 'create',
      name: next.name,
      summary: `Create group ${next.name}`,
      primary: 'Apply',
      rows: [
        { label: 'Name', value: next.name },
        { label: 'Colour', value: next.color ?? 'Next in the palette' },
        {
          label: 'Auto-file folder',
          value: next.autoCwd ?? RESOURCE_CARD_UNSET,
        },
        {
          label: 'Auto-file team',
          value: next.autoTeamId ?? RESOURCE_CARD_UNSET,
        },
      ],
    };
  }

  private changeInput(was: GroupFields, next: GroupFields): ResourceCardInput {
    const changes: ResourceCardChange[] = [];
    const pair = (
      label: string,
      before: string | null,
      after: string | null,
    ) => {
      if (before !== after) {
        changes.push({
          label,
          was: before ?? RESOURCE_CARD_UNSET,
          becomes: after ?? RESOURCE_CARD_UNSET,
          tag: 'changed',
        });
      }
    };
    pair('Name', was.name, next.name);
    pair('Colour', was.color, next.color);
    pair('Auto-file folder', was.autoCwd, next.autoCwd);
    pair('Auto-file team', was.autoTeamId, next.autoTeamId);
    return {
      resource: 'group',
      action: 'change',
      name: next.name,
      summary: `Save changes to group ${next.name}`,
      primary: 'Save changes',
      changes,
    };
  }
}

/** The card a `delete_group` call raises, and its write. */
@Injectable()
export class DeleteGroupCard
  implements ResourceCardAdapter<DeleteGroupArgs>, OnModuleInit
{
  readonly toolName = HOST_DELETE_GROUP_TOOL;

  constructor(
    private readonly em: EntityManager,
    private readonly groups: RunGroupsService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(args: DeleteGroupArgs): Promise<ResourceCardPrepared> {
    try {
      const group = await this.groups.get(args.id);
      const released = await this.groups.releaseCountOf(args.id);
      return {
        ok: true,
        card: {
          toolName: this.toolName,
          plan: { id: group.id, hash: hashOf(group) },
          input: {
            resource: 'group',
            action: 'delete',
            name: group.name,
            summary: `Delete group ${group.name}`,
            primary: 'Delete group',
            consequences: [
              { kind: 'deleted', label: `Group ${group.name}` },
              {
                kind: 'kept',
                label: 'Its chats and projects',
                detail: `${released.runs} chats and ${released.projects} projects move to the loose list`,
              },
            ],
          },
        },
      };
    } catch (error) {
      return refusalOf(error);
    }
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const doomed = plan as unknown as DeleteGroupPlan;
    try {
      if (hashOf(await this.groups.get(doomed.id)) !== doomed.hash) {
        return {
          status: 'not-saved',
          reason: 'the group changed since the card was shown',
        };
      }
      await this.groups.remove(doomed.id);
      return { status: 'saved', id: doomed.id };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}
