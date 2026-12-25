import { BaseException } from '@packages/common';

import {
  HOST_SAVE_PROJECT_TOOL,
  type HostResourceOutcome,
  type ResourceCardInput,
} from '../../agents/chat.types';
import type { RunGroupDao } from '../../agents/dao/run-group.dao';
import type {
  ResourceCardAdapter,
  ResourceCardPrepared,
} from '../../agents/services/resource-card.service';
import { resolveValidDirectory } from '../../agents/utils/resolve-directory';
import type { TaskStatus } from '../../tasks/tasks.types';
import { CONFIG_DIR_TOKEN_PREFIX } from '../../teams/utils/config-dir-redaction';
import {
  type ExpectableProjectField,
  type ProjectCardSeams,
  type ProjectCreateInput,
  type ProjectExpectation,
  type SaveProjectArgs,
} from '../projects.types';
import {
  AUTOPILOT_CREATE_DEFAULTS,
  type CardField,
  type CardNames,
  changeRows,
  createRows,
  folderOfToken,
  noticesOf,
} from '../utils/project-card';
import type { ProjectPatch, ProjectsService } from './projects.service';

/** The fields a change card may show, in the order its rows read. */
const CHANGE_FIELDS: readonly ExpectableProjectField[] = [
  'name',
  'folder',
  'groupId',
  'agentKind',
  'teamSlug',
  'approval',
  'model',
  'effort',
  'contextWindow',
  'modelParameters',
  'configDir',
  'createWorktree',
  'autopilotEnabled',
  'autopilotIntakeStatus',
  'autopilotMaxConcurrent',
];

type Refusal = { ok: false; code: string; message: string };

function refusal(code: string, message: string): Refusal {
  return { ok: false, code, message };
}

function definedOnly(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined),
  );
}

function reasonOf(error: BaseException): string {
  switch (error.code) {
    case 'PROJECT_CHANGED':
      return 'the project changed after this card was shown';
    case 'PROJECT_NOT_FOUND':
      return 'the project is gone';
    default:
      return error.message;
  }
}

/**
 * `save_project` — a project's card and its write: a create, or a change to the
 * named project. Every check the write makes runs in `prepare`, so a write that
 * would fail never reaches a card.
 */
export class SaveProjectCardAdapter implements ResourceCardAdapter<SaveProjectArgs> {
  readonly toolName = HOST_SAVE_PROJECT_TOOL;

  constructor(
    private readonly projects: ProjectsService,
    private readonly groups: RunGroupDao,
    private readonly seams: ProjectCardSeams,
  ) {}

  async prepare(args: SaveProjectArgs): Promise<ResourceCardPrepared> {
    try {
      return await this.planOf(args);
    } catch (error) {
      if (error instanceof BaseException) {
        return refusal(error.code, error.message);
      }
      throw error;
    }
  }

  async write(plan: Record<string, unknown>): Promise<HostResourceOutcome> {
    try {
      if (plan.mode === 'create') {
        const created = await this.projects.create(
          plan.input as ProjectCreateInput,
        );
        return {
          status: 'saved',
          id: created.id,
          note: 'Board key ' + created.taskKey + '.',
        };
      }
      const projectId = String(plan.projectId);
      const updated = await this.projects.update(
        projectId,
        plan.patch as ProjectPatch,
        undefined,
        plan.expected as ProjectExpectation,
      );
      return {
        status: 'saved',
        id: projectId,
        note: 'Board key ' + updated.taskKey + '.',
      };
    } catch (error) {
      if (error instanceof BaseException) {
        return {
          status: 'not-saved',
          reason:
            error.code === 'PROJECT_CHANGED'
              ? await this.movedReasonOf(
                  String(plan.projectId),
                  plan.expected as ProjectExpectation,
                )
              : reasonOf(error),
        };
      }
      throw error;
    }
  }

  /** Which shown fields moved and what they hold now, so the agent describes the project as it stands. */
  private async movedReasonOf(
    projectId: string,
    expected: ProjectExpectation,
  ): Promise<string> {
    const project = await this.projects.get(projectId).catch(() => null);
    if (project === null) {
      return 'the project is gone';
    }
    const moved = Object.entries(expected)
      .filter(
        ([field, shown]) =>
          JSON.stringify(project[field as ExpectableProjectField] ?? null) !==
          JSON.stringify(shown ?? null),
      )
      .map(([field]) =>
        field === 'configDir'
          ? 'configDir changed'
          : field +
            ' is now ' +
            JSON.stringify(project[field as ExpectableProjectField] ?? null),
      );
    return moved.length === 0
      ? 'the project changed after this card was shown'
      : 'the project changed after this card was shown: ' + moved.join(', ');
  }

  private async planOf(args: SaveProjectArgs): Promise<ResourceCardPrepared> {
    let configDir: string | undefined;
    if (args.configDir !== undefined) {
      const folder = await this.folderOf(args.configDir);
      if (folder === null) {
        return refusal(
          'CONFIG_DIR_UNKNOWN',
          'configDir "' +
            args.configDir +
            '" names no CLI profile: pass the token from list_projects or read_teams',
        );
      }
      configDir = folder;
    }
    if (
      args.teamSlug !== undefined &&
      !(await this.seams.teamExists(args.teamSlug))
    ) {
      return refusal(
        'TEAM_NOT_FOUND',
        'no team named ' + args.teamSlug + ' in the library',
      );
    }
    const wanted = definedOnly({
      name: args.name,
      folder:
        args.folder === undefined
          ? undefined
          : resolveValidDirectory(args.folder, {
              errorCode: 'INVALID_PROJECT_FOLDER',
              noun: 'project folder',
            }),
      groupId: args.groupId,
      agentKind: args.agentKind,
      model: args.model,
      effort: args.effort,
      contextWindow: args.contextWindow,
      modelParameters: args.modelParameters,
      approval: args.approval,
      configDir,
      teamSlug: args.teamSlug,
      createWorktree: args.createWorktree,
      autopilotEnabled: args.autopilotEnabled,
      autopilotIntakeStatus: args.autopilotIntakeStatus,
      autopilotMaxConcurrent: args.autopilotMaxConcurrent,
    });
    return args.projectId === undefined
      ? this.createCard(wanted)
      : this.changeCard(args.projectId, wanted);
  }

  /** The folder a token names: a profile the user has, or a project's own run configuration. */
  private async folderOf(token: string): Promise<string | null> {
    if (!token.startsWith(CONFIG_DIR_TOKEN_PREFIX)) {
      return null;
    }
    const known = [
      ...this.seams.profileDirs(),
      ...(await this.projects.list())
        .map((project) => project.configDir)
        .filter((dir): dir is string => dir !== null),
    ];
    return folderOfToken(token, known);
  }

  private async createCard(
    wanted: Record<string, unknown>,
  ): Promise<ResourceCardPrepared> {
    const input = wanted as unknown as ProjectCreateInput;
    await this.projects.checkCreate(input);
    const names = await this.namesFor([input.groupId ?? null]);
    const fields = new Set<CardField>(Object.keys(wanted) as CardField[]);
    const card: ResourceCardInput = {
      resource: 'project',
      action: 'create',
      name: input.name,
      summary: 'Create project ' + input.name,
      primary: 'Create project',
      rows: createRows(wanted, names),
      notices: noticesOf(
        {
          autopilotEnabled: input.autopilotEnabled === true,
          autopilotIntakeStatus:
            input.autopilotIntakeStatus ?? AUTOPILOT_CREATE_DEFAULTS.intake,
          autopilotMaxConcurrent:
            input.autopilotMaxConcurrent ??
            AUTOPILOT_CREATE_DEFAULTS.maxConcurrent,
          approval: input.approval ?? null,
        },
        fields,
      ),
    };
    return {
      ok: true,
      card: {
        toolName: HOST_SAVE_PROJECT_TOOL,
        plan: { mode: 'create', input: wanted },
        input: card,
      },
    };
  }

  private async changeCard(
    projectId: string,
    wanted: Record<string, unknown>,
  ): Promise<ResourceCardPrepared> {
    const current = await this.projects.get(projectId);
    const changed = CHANGE_FIELDS.filter(
      (field) =>
        wanted[field] !== undefined &&
        JSON.stringify(current[field] ?? null) !==
          JSON.stringify(wanted[field]),
    );
    if (changed.length === 0) {
      return refusal(
        'NOTHING_TO_CHANGE',
        current.name + ' already holds every value named',
      );
    }
    const patch = Object.fromEntries(
      changed.map((field) => [field, wanted[field]]),
    ) as ProjectPatch;
    const expected = Object.fromEntries(
      changed.map((field) => [field, current[field]]),
    ) as ProjectExpectation;
    await this.projects.checkChange(projectId, patch, expected);
    const names = await this.namesFor([
      current.groupId,
      typeof wanted.groupId === 'string' ? wanted.groupId : null,
    ]);
    const merged = (field: ExpectableProjectField): unknown =>
      wanted[field] === undefined ? current[field] : wanted[field];
    const card: ResourceCardInput = {
      resource: 'project',
      action: 'change',
      name: current.name,
      summary: 'Change project ' + current.name,
      primary: 'Save changes',
      changes: changeRows(
        changed.map((field) => ({
          field,
          was: current[field],
          becomes: wanted[field],
        })),
        names,
        {
          was: current.agentKind,
          becomes:
            wanted.agentKind === undefined
              ? current.agentKind
              : wanted.agentKind,
        },
      ),
      notices: noticesOf(
        {
          autopilotEnabled: merged('autopilotEnabled') === true,
          autopilotIntakeStatus: merged('autopilotIntakeStatus') as TaskStatus,
          autopilotMaxConcurrent: Number(merged('autopilotMaxConcurrent')),
          approval: (merged('approval') as string | null) ?? null,
        },
        new Set<CardField>(changed),
      ),
    };
    return {
      ok: true,
      card: {
        toolName: HOST_SAVE_PROJECT_TOOL,
        plan: { mode: 'change', projectId, patch, expected },
        input: card,
      },
    };
  }

  /** The names a card shows for the group and profile it names. */
  private async namesFor(
    groupIds: readonly (string | null)[],
  ): Promise<CardNames> {
    const groupNames = new Map<string, string>();
    for (const groupId of groupIds) {
      if (groupId !== null) {
        const group = await this.groups.getById(groupId);
        groupNames.set(groupId, group?.name ?? groupId);
      }
    }
    return {
      groupName: (groupId) => groupNames.get(groupId) ?? groupId,
      profileName: (configDir) => this.seams.profileName(configDir),
    };
  }
}
