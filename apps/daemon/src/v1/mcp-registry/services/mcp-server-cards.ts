import { createHash } from 'node:crypto';

import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { HOST_NOUN, SECRETS_NOUN } from '../../../utils/host-noun';
import {
  HOST_DELETE_MCP_SERVER_TOOL,
  HOST_MOVE_MCP_SERVERS_TOOL,
  HOST_SAVE_MCP_SERVER_TOOL,
  HOST_SWITCH_MCP_SERVER_TOOL,
  type HostResourceOutcome,
  type ResourceCardChange,
  type ResourceCardConsequence,
  type ResourceCardRow,
} from '../../agents/chat.types';
import {
  type ResourceCardAdapter,
  type ResourceCardPrepared,
  type ResourceCardPress,
  ResourceCardService,
} from '../../agents/services/resource-card.service';
import { notSavedOf } from '../../agents/utils/resource-card-values';
import { ProjectsService } from '../../projects/services/projects.service';
import {
  MCP_MOVE_COPY_KEYS_ANSWER,
  type McpAgentMoveArgs,
  type McpAgentPlaceArgs,
  type McpAgentSaveArgs,
  type McpAgentSwitchArgs,
  type McpMoveItem,
  type McpServerFile,
  type McpServerInput,
} from '../mcp-registry.types';
import { fileLinesOf, saveInputOf } from '../utils/mcp-agent-view';
import { registryFileOf } from '../utils/mcp-cli-definition';
import {
  mcpServerFileOf,
  mcpServerFileText,
  readMcpServerText,
  secretNamesOf,
  targetOf,
} from '../utils/mcp-server-file';
import { McpAgentToolsService } from './mcp-agent-tools.service';
import {
  type McpCandidate,
  McpDiscoveryService,
} from './mcp-discovery.service';
import { McpRegistryService } from './mcp-registry.service';
import { McpServerStoreService } from './mcp-server-store.service';

const KEYS_NOTICE = `The agent never sees a key: you type each one on the Connections page, where it goes to ${SECRETS_NOUN}.`;

function whereOf(projectName: string | null): string {
  return projectName === null ? 'Every project' : `Project ${projectName}`;
}

function runsNotice(server: Pick<McpServerFile, 'kind'>): string {
  return server.kind === 'command'
    ? `Approving lets agents start this command on your ${HOST_NOUN}, with your files and logins, whenever they use the server.`
    : 'Approving lets agents send requests to this address, with the keys and sign-in you give it.';
}

/** `save_mcp_server`: a new server, or a change to one, approved as the card shows it. */
@Injectable()
export class SaveMcpServerCard
  implements ResourceCardAdapter<McpAgentSaveArgs>, OnModuleInit
{
  readonly toolName = HOST_SAVE_MCP_SERVER_TOOL;
  private readonly logger = new Logger(SaveMcpServerCard.name);

  constructor(
    private readonly agent: McpAgentToolsService,
    private readonly registry: McpRegistryService,
    private readonly store: McpServerStoreService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(
    args: McpAgentSaveArgs,
    { runId }: { runId: string },
  ): Promise<ResourceCardPrepared> {
    const elsewhere = this.agent.keptElsewhere(runId);
    if (elsewhere !== null) {
      return elsewhere;
    }
    const list = await this.agent.listFor(runId, args);
    if (!list.ok) {
      return list;
    }
    const { projectId, projectName } = list;
    const current = await this.store.files(projectId).get(args.name);
    if (current !== null && current.value === null) {
      return {
        ok: false,
        code: 'MCP_SERVER_INVALID',
        message: `${args.name}'s file does not read (${current.error ?? 'invalid'}): the user fixes it on the Connections page`,
      };
    }
    const read = saveInputOf(args, current?.value ?? null);
    if (!read.ok) {
      return read;
    }
    const { file } = mcpServerFileOf(
      args.name,
      read.input,
      current?.value ?? null,
    );
    const text = mcpServerFileText(file, current?.text ?? null);
    const checked = readMcpServerText(text, args.name);
    if (!checked.ok) {
      return { ok: false, code: 'INVALID_ARGS', message: checked.error };
    }
    const approved =
      current?.approvedText === null || current?.approvedText === undefined
        ? null
        : readMcpServerText(current.approvedText, args.name);
    const was = approved?.ok === true ? approved.value : null;
    const changes = was === null ? [] : changesOf(was, checked.value);
    if (
      current !== null &&
      was !== null &&
      changes.length === 0 &&
      current.state === 'approved'
    ) {
      return {
        ok: false,
        code: 'NOTHING_CHANGED',
        message: `${args.name} already reads exactly so`,
      };
    }
    const keys = secretNamesOf(checked.value);
    const notices = [runsNotice(checked.value)];
    if (keys.env.length + keys.headers.length > 0) {
      notices.push(KEYS_NOTICE);
    }
    if (current !== null && was === null) {
      notices.push(
        'It was never approved: approving makes every line above run.',
      );
    }
    const rows: ResourceCardRow[] = [
      { label: 'Where', value: whereOf(projectName) },
      ...(was === null ? fileLinesOf(checked.value) : []),
    ];
    return {
      ok: true,
      card: {
        toolName: this.toolName,
        plan: {
          projectId,
          name: args.name,
          baseHash: current?.hash ?? null,
          input: read.input,
          text,
        },
        input: {
          resource: 'mcp_server',
          action: current === null ? 'create' : 'change',
          name: args.name,
          summary: `${current === null ? 'Add' : 'Change'} connection ${args.name} (${projectName === null ? 'global' : `project ${projectName}`})`,
          primary: current === null ? 'Add and approve' : 'Save and approve',
          rows,
          ...(changes.length === 0 ? {} : { changes }),
          notices,
          macOnly: true,
        },
      },
    };
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { projectId, name, baseHash, input, text } = plan as {
      projectId: string | null;
      name: string;
      baseHash: string | null;
      input: McpServerInput;
      text: string;
    };
    try {
      const current = await this.store.files(projectId).get(name);
      if (baseHash === null) {
        if (current !== null) {
          return {
            status: 'not-saved',
            reason: `a server named ${name} was added since the card was shown`,
          };
        }
        await this.registry.add(projectId, name, input);
        return { status: 'saved', id: name };
      }
      if (current === null || current.hash !== baseHash) {
        return {
          status: 'not-saved',
          reason: `${name} changed since the card was shown`,
        };
      }
      const written = await this.registry.edit(
        projectId,
        name,
        baseHash,
        input,
      );
      if (written.text !== text) {
        return {
          status: 'not-saved',
          reason: `${name} was saved but reads differently from the card, so it was not approved: the user reviews it on the Connections page`,
        };
      }
      await this.registry.approve(projectId, name, written.hash);
      void this.registry
        .check(projectId, name)
        .catch((error: unknown) =>
          this.logger.debug(
            `${name} was not checked: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
      return { status: 'saved', id: name };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}

/** Each line of the file whose value the change moves, was → becomes. */
function changesOf(
  was: McpServerFile,
  becomes: McpServerFile,
): ResourceCardChange[] {
  const before = new Map(fileLinesOf(was).map((line) => [line.label, line]));
  const after = new Map(fileLinesOf(becomes).map((line) => [line.label, line]));
  const changes: ResourceCardChange[] = [];
  for (const label of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(label);
    const next = after.get(label);
    if (old?.value === next?.value) {
      continue;
    }
    changes.push({
      label,
      was: old?.value ?? null,
      becomes: next?.value ?? null,
      tag:
        old === undefined
          ? 'added'
          : next === undefined
            ? 'removed'
            : 'changed',
      ...((old ?? next)?.path === true ? { path: true as const } : {}),
    });
  }
  return changes;
}

/** `delete_mcp_server`: the file, its approved copy and backups, and its Keychain item. */
@Injectable()
export class DeleteMcpServerCard
  implements ResourceCardAdapter<McpAgentPlaceArgs>, OnModuleInit
{
  readonly toolName = HOST_DELETE_MCP_SERVER_TOOL;

  constructor(
    private readonly agent: McpAgentToolsService,
    private readonly registry: McpRegistryService,
    private readonly store: McpServerStoreService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(
    args: McpAgentPlaceArgs,
    { runId }: { runId: string },
  ): Promise<ResourceCardPrepared> {
    const elsewhere = this.agent.keptElsewhere(runId);
    if (elsewhere !== null) {
      return elsewhere;
    }
    const found = await this.agent.serverFor(runId, args);
    if (!found.ok) {
      return found;
    }
    const { projectId, projectName, stored } = found.server;
    const server = stored.value;
    const secrets = server === null ? null : secretNamesOf(server);
    const keys =
      server !== null &&
      secrets !== null &&
      (server.auth === 'oauth' ||
        secrets.env.length + secrets.headers.length > 0);
    const copiesOff = (server?.movedFrom ?? []).filter(
      (from) => from.on !== true,
    );
    const consequences: ResourceCardConsequence[] = [
      { kind: 'affected', label: 'Agents lose its tools' },
      {
        kind: 'deleted',
        label: 'Its file, its approved copy and their backups',
      },
      keys
        ? {
            kind: 'deleted',
            label: `Its keys and sign-in, from ${SECRETS_NOUN}`,
          }
        : { kind: 'none', label: 'No keys or sign-in to delete' },
    ];
    if (copiesOff.length > 0) {
      consequences.push({
        kind: 'affected',
        label: "Its copies in your agent apps load again on Geniro's turns",
        detail: copiesOff
          .map(
            (from) =>
              `${from.cli}${from.profile === null ? '' : ` · ${this.agent.profileName(from.profile)}`}`,
          )
          .join(', '),
      });
    }
    return {
      ok: true,
      card: {
        toolName: this.toolName,
        plan: { projectId, name: stored.key, hash: stored.hash },
        input: {
          resource: 'mcp_server',
          action: 'delete',
          name: stored.key,
          summary: `Delete connection ${stored.key} (${projectName === null ? 'global' : `project ${projectName}`})`,
          primary: 'Delete server',
          rows: [
            { label: 'Where', value: whereOf(projectName) },
            ...(server === null
              ? []
              : [
                  {
                    label: server.kind === 'remote' ? 'Address' : 'Runs',
                    value: targetOf(server),
                    path: true as const,
                  },
                ]),
          ],
          consequences,
        },
      },
    };
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { projectId, name, hash } = plan as {
      projectId: string | null;
      name: string;
      hash: string;
    };
    try {
      const current = await this.store.files(projectId).get(name);
      if (current === null) {
        return { status: 'not-saved', reason: `${name} is gone already` };
      }
      if (current.hash !== hash) {
        return {
          status: 'not-saved',
          reason: `${name} changed since the card was shown`,
        };
      }
      await this.registry.remove(projectId, name);
      return { status: 'saved', id: name };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}

/** `switch_mcp_server`: a server's own switch, or a global server's in one project. */
@Injectable()
export class SwitchMcpServerCard
  implements ResourceCardAdapter<McpAgentSwitchArgs>, OnModuleInit
{
  readonly toolName = HOST_SWITCH_MCP_SERVER_TOOL;

  constructor(
    private readonly agent: McpAgentToolsService,
    private readonly registry: McpRegistryService,
    private readonly store: McpServerStoreService,
    private readonly projects: ProjectsService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(
    args: McpAgentSwitchArgs,
    { runId }: { runId: string },
  ): Promise<ResourceCardPrepared> {
    const elsewhere = this.agent.keptElsewhere(runId);
    if (elsewhere !== null) {
      return elsewhere;
    }
    const word = (on: boolean): string => (on ? 'On' : 'Off');
    if (args.where === 'everywhere') {
      const found = await this.agent.serverFor(runId, args);
      if (!found.ok) {
        return found;
      }
      const { projectId, projectName, stored } = found.server;
      if (stored.value === null) {
        return {
          ok: false,
          code: 'MCP_SERVER_INVALID',
          message: `${args.name}'s file does not read`,
        };
      }
      if (stored.value.enabled === args.on) {
        return {
          ok: false,
          code: 'NOTHING_CHANGED',
          message: `${args.name} is ${word(args.on).toLowerCase()} already`,
        };
      }
      return {
        ok: true,
        card: {
          toolName: this.toolName,
          plan: {
            where: 'everywhere',
            projectId,
            name: stored.key,
            on: args.on,
          },
          input: {
            resource: 'mcp_server',
            action: 'change',
            name: stored.key,
            summary: `Turn connection ${stored.key} ${word(args.on).toLowerCase()} (${projectName === null ? 'global' : `project ${projectName}`})`,
            primary: args.on ? 'Turn on' : 'Turn off',
            changes: [
              {
                label:
                  projectName === null
                    ? 'For every chat and team'
                    : `For project ${projectName}`,
                was: word(!args.on),
                becomes: word(args.on),
                tag: 'changed',
              },
            ],
          },
        },
      };
    }
    if (args.scope === 'project') {
      return {
        ok: false,
        code: 'INVALID_ARGS',
        message:
          "where: project switches a global server in one project; a project's own server is switched with where: everywhere",
      };
    }
    const projectId = args.project ?? (await this.agent.runProjectId(runId));
    if (projectId === null) {
      return {
        ok: false,
        code: 'NO_PROJECT',
        message:
          'this chat belongs to no project: name one with project (its id)',
      };
    }
    const named = await this.agent.projectName(projectId);
    if (!named.ok) {
      return named;
    }
    const stored = await this.store.files(null).get(args.name);
    if (stored === null) {
      return {
        ok: false,
        code: 'MCP_SERVER_NOT_FOUND',
        message: `no global MCP server named ${args.name}`,
      };
    }
    const off = await this.projects.mcpRegistryDisabled(projectId);
    const isOn = !off.includes(args.name);
    if (isOn === args.on) {
      return {
        ok: false,
        code: 'NOTHING_CHANGED',
        message: `${args.name} is ${word(args.on).toLowerCase()} in project ${named.name} already`,
      };
    }
    return {
      ok: true,
      card: {
        toolName: this.toolName,
        plan: { where: 'project', projectId, name: args.name, on: args.on },
        input: {
          resource: 'mcp_server',
          action: 'change',
          name: args.name,
          summary: `Turn connection ${args.name} ${word(args.on).toLowerCase()} in project ${named.name}`,
          primary: args.on ? 'Turn on' : 'Turn off',
          changes: [
            {
              label: `In project ${named.name}`,
              was: word(isOn),
              becomes: word(args.on),
              tag: 'changed',
            },
          ],
        },
      },
    };
  }

  async write(
    plan: Record<string, unknown>,
    _press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { where, projectId, name, on } = plan as {
      where: 'everywhere' | 'project';
      projectId: string | null;
      name: string;
      on: boolean;
    };
    try {
      if (where === 'everywhere') {
        await this.registry.setEnabled(projectId, name, on);
        return { status: 'saved', id: name };
      }
      if (projectId === null) {
        return { status: 'not-saved', reason: 'no project to switch it in' };
      }
      const off = await this.projects.mcpRegistryDisabled(projectId);
      const next = on
        ? off.filter((entry) => entry !== name)
        : [...new Set([...off, name])];
      await this.registry.setProjectDisabled(projectId, next);
      return { status: 'saved', id: name };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}

interface MovePlanItem {
  item: McpMoveItem;
  /** The server's name as the card showed it. */
  name: string;
  target: string;
  /** What the move writes for this server, as the card showed it. */
  file: string;
}

/** The file a move writes for a server found in the CLIs, keys as marks. */
function movedFileOf(candidate: McpCandidate): McpServerFile {
  return registryFileOf(
    candidate.name,
    candidate.definition,
    candidate.signIn,
    [],
  );
}

function movedFileHashOf(candidate: McpCandidate): string {
  return createHash('sha256')
    .update(JSON.stringify(movedFileOf(candidate)))
    .digest('hex');
}

/** `move_mcp_servers`: servers the CLIs define, moved into Geniro as the card shows them. */
@Injectable()
export class MoveMcpServersCard
  implements ResourceCardAdapter<McpAgentMoveArgs>, OnModuleInit
{
  readonly toolName = HOST_MOVE_MCP_SERVERS_TOOL;
  private readonly logger = new Logger(MoveMcpServersCard.name);

  constructor(
    private readonly agent: McpAgentToolsService,
    private readonly registry: McpRegistryService,
    private readonly discovery: McpDiscoveryService,
    private readonly resources: ResourceCardService,
  ) {}

  onModuleInit(): void {
    this.resources.register(this);
  }

  async prepare(
    args: McpAgentMoveArgs,
    { runId }: { runId: string },
  ): Promise<ResourceCardPrepared> {
    const elsewhere = this.agent.keptElsewhere(runId);
    if (elsewhere !== null) {
      return elsewhere;
    }
    const { candidates } = await this.discovery.candidates(
      this.agent.profiles(),
    );
    const plan: MovePlanItem[] = [];
    const names: string[] = [];
    const rows: ResourceCardRow[] = [];
    const copies: string[] = [];
    let commands = false;
    let keys = false;
    for (const wanted of args.servers) {
      if (wanted.to === 'global' && wanted.project !== undefined) {
        return {
          ok: false,
          code: 'INVALID_ARGS',
          message:
            'a global move names no project: leave project out, or set to project',
        };
      }
      const server = candidates.find(
        (entry) => entry.key === wanted.key && !entry.moved,
      );
      if (server === undefined) {
        return {
          ok: false,
          code: 'MCP_SERVER_NOT_FOUND',
          message: `no server with key ${wanted.key} is left to move — read_mcp_servers with include_cli lists them`,
        };
      }
      if (server.blocked !== null) {
        return {
          ok: false,
          code: 'MCP_SERVER_BLOCKED',
          message: `${server.name}: ${server.blocked}`,
        };
      }
      if (server.keyInDefinition) {
        return {
          ok: false,
          code: 'KEY_IN_ARGUMENTS',
          message: `${server.name} has a key written into its address or command line: the user adds it by hand on the Connections page, with the key in a secret field`,
        };
      }
      let item: McpMoveItem = {
        key: server.key,
        ...(wanted.name === undefined ? {} : { name: wanted.name }),
      };
      let where: string;
      if (wanted.to === 'global') {
        item = { ...item, toGlobal: true };
        where = 'Every project';
      } else if (wanted.to === 'project' || wanted.project !== undefined) {
        const projectId =
          wanted.project ?? (await this.agent.runProjectId(runId));
        if (projectId === null) {
          return {
            ok: false,
            code: 'NO_PROJECT',
            message:
              'this chat belongs to no project: name one with project (its id), or move it to global',
          };
        }
        const named = await this.agent.projectName(projectId);
        if (!named.ok) {
          return named;
        }
        item = { ...item, projectId };
        where = `Project ${named.name}`;
      } else if (server.destination === 'no_project') {
        return {
          ok: false,
          code: 'NO_PROJECT',
          message: `${server.name} is defined for a folder with no Geniro project: pass to: global, or to: project with a project`,
        };
      } else {
        where =
          server.destination === 'global'
            ? 'Every project'
            : `Project ${server.projectName ?? ''}`.trim();
      }
      if (
        server.nameTaken &&
        server.inGeniro === null &&
        wanted.name === undefined
      ) {
        return {
          ok: false,
          code: 'MCP_SERVER_NAME_TAKEN',
          message: `${server.name} is taken in its list: pass another name`,
        };
      }
      const label = wanted.name ?? server.name;
      plan.push({
        item,
        name: label,
        target: server.target,
        file: movedFileHashOf(server),
      });
      commands ||= server.kind === 'command';
      keys ||= server.secretCount > 0;
      names.push(label);
      rows.push({
        label,
        value: `→ ${where} · ${server.kind === 'remote' ? 'address' : 'runs'} ${server.target}`,
        path: true,
      });
      if (server.inGeniro === null) {
        for (const line of fileLinesOf(movedFileOf(server)).slice(1)) {
          rows.push({
            label:
              args.servers.length === 1
                ? line.label
                : `${label} · ${line.label}`,
            value: line.value,
            ...(line.path === true ? { path: true } : {}),
          });
        }
      }
      for (const source of server.sources.filter(
        (entry) => !entry.moved && entry.ticked,
      )) {
        copies.push(
          `${source.cli} · ${source.profileName ?? 'Default profile'}`,
        );
      }
    }
    const notices = [
      commands
        ? `Approving lets agents start these commands on your ${HOST_NOUN}, with your files and logins, whenever they use them.`
        : 'Approving lets agents send requests to these addresses.',
    ];
    if (copies.length > 0) {
      notices.push(
        `Their copies in your agent apps are switched off on Geniro's turns: ${[...new Set(copies)].join(', ')}.`,
      );
    }
    return {
      ok: true,
      card: {
        toolName: this.toolName,
        plan: { items: plan },
        input: {
          resource: 'mcp_server',
          action: 'import',
          name:
            plan.length === 1 ? (names[0] ?? '') : `${plan.length} connections`,
          summary: `Move ${names.join(', ')} from your agent apps into Geniro`,
          primary:
            plan.length === 1
              ? 'Move and approve'
              : `Move ${plan.length} and approve`,
          rows,
          notices,
          macOnly: true,
          ...(keys
            ? {
                option: {
                  answer: MCP_MOVE_COPY_KEYS_ANSWER,
                  label: 'Copy keys from the agent app',
                  detail: `Geniro reads them from the agent app’s settings straight into ${SECRETS_NOUN}; the agent never sees them.`,
                },
              }
            : {}),
        },
      },
    };
  }

  async write(
    plan: Record<string, unknown>,
    press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const { items } = plan as { items: MovePlanItem[] };
    try {
      const profiles = this.agent.profiles();
      const { candidates } = await this.discovery.candidates(profiles);
      const skipped: string[] = [];
      const moving: McpMoveItem[] = [];
      for (const { item, name, target, file } of items) {
        const server = candidates.find(
          (entry) => entry.key === item.key && !entry.moved,
        );
        if (
          server === undefined ||
          server.target !== target ||
          movedFileHashOf(server) !== file
        ) {
          skipped.push(
            `${name}: changed in the agent app since the card was shown`,
          );
        } else {
          moving.push(item);
        }
      }
      const result =
        moving.length === 0
          ? { moved: [], skipped: [] }
          : await this.registry.move(moving, profiles);
      skipped.push(
        ...result.skipped.map(
          (entry) =>
            `${items.find(({ item }) => item.key === entry.key)?.name ?? entry.key}: ${entry.reason}`,
        ),
      );
      const copied: string[] = [];
      if (press.answer === MCP_MOVE_COPY_KEYS_ANSWER) {
        for (const id of result.moved) {
          const place = placeOfId(id);
          try {
            await this.registry.copySecrets(place.projectId, place.name);
            copied.push(place.name);
          } catch (error) {
            this.logger.debug(
              `keys of ${id} not copied: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }
      if (result.moved.length === 0) {
        return {
          status: 'not-saved',
          reason: skipped.join('; ') || 'nothing was moved',
        };
      }
      const note = [
        `Moved: ${result.moved.map((id) => placeOfId(id).name).join(', ')}.`,
        skipped.length === 0 ? null : `Not moved: ${skipped.join('; ')}.`,
        press.answer === MCP_MOVE_COPY_KEYS_ANSWER
          ? `Keys copied for: ${copied.join(', ') || 'none'}.`
          : null,
      ]
        .filter((line): line is string => line !== null)
        .join(' ');
      return { status: 'saved', note };
    } catch (error) {
      return notSavedOf(error);
    }
  }
}

/** A registry id back into its list and name. */
function placeOfId(id: string): { projectId: string | null; name: string } {
  const parts = id.split('/');
  return parts[0] === 'project'
    ? { projectId: parts[1] ?? null, name: parts.slice(2).join('/') }
    : { projectId: null, name: parts.slice(1).join('/') };
}
