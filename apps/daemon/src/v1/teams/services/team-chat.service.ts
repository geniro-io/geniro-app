import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { NotFoundException } from '@packages/common';
import { parse } from 'yaml';

import type { ChangeChatSummary, RunWire } from '../../agents/chat.types';
import { ChatService } from '../../agents/services/chat.service';
import { ThreadAnalysisService } from '../../agents/services/thread-analysis.service';
import type {
  KnowledgeReferenceSource,
  KnowledgeReferenceTexts,
} from '../../knowledge/knowledge.types';
import { KnowledgeService } from '../../knowledge/services/knowledge.service';
import {
  mentionsHandle,
  textWithin,
} from '../../knowledge/utils/knowledge-audience';
import type { TeamMemoryFate } from '../../memory/memory.types';
import { MemoryService } from '../../memory/services/memory.service';
import type {
  KnowledgeFate,
  KnowledgeRenamed,
} from '../../projects/projects.types';
import type { StartTeamChatInput, TeamWire } from '../teams.types';
import { composeTeamChatInstructions } from '../utils/team-chat-instructions';
import { TeamExecutorService } from './team-executor.service';
import { TeamLibraryService } from './team-library.service';
import { TeamOverlayService } from './team-overlay.service';
import { TeamStoreService } from './team-store.service';

/** A run's cwd is stored canonicalized; the library path may not be. */
function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * The conversation behind the team builder's chat panel — the user
 * describing a change in prose to an agent that changes the team through
 * `save_team_change`.
 *
 * It starts an ORDINARY CHAT rather than a second execution path: the agent
 * reads the file and its sibling teams with its own file tools from a
 * working directory, which is exactly what a chat already is, and `ChatService`
 * gives each of its turns the save (`TeamBuilderBroker`). So this composes
 * `ChatService` the way `TaskRunsService`
 * does for a board card's worktree. That is also why the dependency points
 * this way — `TeamsModule` imports `AgentsModule`, never the reverse.
 *
 * What this service knows and a chat cannot is the SUBJECT: where the library
 * keeps its files, and what a team document may contain. Both reach the
 * agent as a brief on the run (`Run.teamInstructions`), pointing at a JSON
 * Schema the store writes beside the teams. `ChatService` re-composes it
 * before each turn through the source this service installs (`useTeamBrief`),
 * so an open conversation is never briefed on an older format.
 */
@Injectable()
export class TeamChatService implements OnModuleInit {
  private readonly logger = new Logger(TeamChatService.name);

  private schemaPath: Promise<string> | undefined;

  constructor(
    private readonly store: TeamStoreService,
    private readonly chats: ChatService,
    private readonly analyses: ThreadAnalysisService,
    private readonly memory: MemoryService,
    private readonly knowledge: KnowledgeService,
    private readonly overlays: TeamOverlayService,
    private readonly executor: TeamExecutorService,
    private readonly library: TeamLibraryService,
  ) {}

  onModuleInit(): void {
    this.chats.useTeamBrief((slug, cwd, projectId) =>
      this.briefFor(slug, cwd, projectId),
    );
    this.chats.useTeamRunFacts((runId) => this.executor.liveFactsOf(runId));
    const placeOf = (slug: string): Promise<string | null> =>
      this.store.baseSlugOf(slug);
    this.memory.useTeamPlace(placeOf);
    this.knowledge.useTeamPlace(placeOf);
    this.knowledge.useTeamTexts({
      nameOf: (slug) => this.store.nameOf(slug),
      referencesTo: (handles) => this.knowledgeReferences(handles),
    });
  }

  /**
   * The library teams, the teams based on them and the saved agents whose text
   * names one of the knowledge `handles`, each with the runs that read it. A
   * file that cannot be read is said only as "some": whoever hears it may not
   * see that team or agent.
   */
  private async knowledgeReferences(
    handles: readonly string[],
  ): Promise<KnowledgeReferenceTexts> {
    const sources: KnowledgeReferenceSource[] = [];
    let missed = false;
    const unreadable = () => {
      missed = true;
      return null;
    };
    for (const slug of await this.store.slugs()) {
      const wire = await this.store.get(slug).catch(unreadable);
      const overlays = await this.overlays
        .overlaySources(slug)
        .catch(unreadable);
      const name = wire?.team.name ?? slug;
      const text = textWithin(wire?.team);
      const changes = (overlays ?? []).map(({ source, ...overlay }) => ({
        ...overlay,
        text: source === null ? '' : textWithin(parse(source)),
      }));
      if (overlays?.some((overlay) => overlay.source === null)) {
        missed = true;
      }
      for (const handle of handles) {
        if (mentionsHandle(text, handle)) {
          sources.push({
            kind: 'team',
            label: name,
            id: slug,
            audience: { projectId: null, teamSlug: slug },
            handle,
          });
        }
        for (const overlay of changes) {
          if (mentionsHandle(overlay.text, handle)) {
            sources.push({
              kind: 'overlay',
              label: overlay.name,
              id: overlay.slug,
              audience: { projectId: overlay.projectId, teamSlug: slug },
              handle,
            });
          }
        }
      }
    }
    const saved = await this.store.agents.list();
    for (const { id, agent, projectId } of saved.agents) {
      const text = textWithin(agent);
      for (const handle of handles) {
        if (mentionsHandle(text, handle)) {
          sources.push({
            kind: 'agent',
            label: agent.name,
            id,
            audience: projectId === null ? null : { projectId, teamSlug: null },
            handle,
          });
        }
      }
    }
    return {
      sources,
      unread: [
        ...(missed ? ['some teams’ texts, which could not be read'] : []),
        ...(saved.unreadable.length > 0
          ? ['some saved agents’ instructions, which could not be read']
          : []),
      ],
    };
  }

  /**
   * The brief a chat editing `slug` from `cwd` is given, composed from the
   * team as it stands. A file that no longer validates is still briefed, under
   * the name it states (its slug when even the YAML is broken): that is when
   * the agent is told to repair it.
   */
  private async briefFor(
    slug: string,
    cwd: string,
    projectId: string | null,
    name?: string,
  ): Promise<string> {
    const location = this.store.locate(slug);
    const overlays = await this.overlays
      .builderRefs(slug, projectId)
      .catch((error: unknown) => {
        this.logger.warn(
          `team chat ${slug} briefed without its overlays: ${error instanceof Error ? error.message : String(error)}`,
        );
        return { otherOverlays: [] };
      });
    return composeTeamChatInstructions({
      path: location.path,
      slug,
      name: name ?? (await this.nameOf(slug)),
      schemaPath: await this.schemaReference(),
      memory: this.memory.enabled,
      knowledge: this.knowledge.agentsMayWrite,
      inLibrary: canonical(cwd) === canonical(location.directory),
      ...overlays,
    });
  }

  /**
   * Written once per launch, since the schema only changes with the daemon,
   * and again whenever the file has gone since.
   */
  private async schemaReference(): Promise<string> {
    const written = this.schemaPath;
    if (written !== undefined) {
      const path = await written.catch(() => null);
      if (path !== null && existsSync(path)) {
        return path;
      }
    }
    this.schemaPath = this.store.writeSchemaReference();
    return this.schemaPath;
  }

  /** The team's builder chat, archived ones included, or null — never creates one. */
  find(slug: string): Promise<RunWire | null> {
    return this.chats.findTeamChat(slug);
  }

  /** Every chat about the team, newest first, archived ones included; 404 for a team the library lacks. */
  async list(slug: string): Promise<ChangeChatSummary[]> {
    await this.nameOf(slug);
    return this.chats.listTeamChats(slug);
  }

  /**
   * A new chat about the team, started with the composer settings given — the
   * earlier ones stay as they are, so a second press is a second conversation.
   */
  async start(slug: string, input: StartTeamChatInput): Promise<RunWire> {
    return this.create(slug, await this.nameOf(slug), input);
  }

  /**
   * The team's name, or its slug when its file states none; 404 without the
   * file. A file that no longer loads has a name all the same: its chat is
   * where it is repaired.
   */
  private async nameOf(slug: string): Promise<string> {
    return (await this.store.nameOf(slug)) ?? slug;
  }

  /**
   * An earlier chat about the team, made ready for the user to come back to:
   * briefed on the team as it stands and editing the shared team alone (a
   * project's own chat changes its overlay). 404 for a chat about another team.
   */
  async reopen(slug: string, runId: string): Promise<RunWire> {
    const name = await this.nameOf(slug);
    const chat = await this.chats.findTeamChat(slug, runId);
    if (chat === null) {
      throw new NotFoundException(
        'TEAM_CHAT_NOT_FOUND',
        `no chat ${runId} about team ${slug}`,
      );
    }
    await this.chats.bindTeamChatProject(chat.id, null);
    await this.chats.refreshTeamInstructions(
      chat.id,
      await this.briefFor(
        slug,
        chat.cwd ?? this.store.locate(slug).directory,
        null,
        name,
      ),
    );
    return chat;
  }

  private async create(
    slug: string,
    name: string,
    input: StartTeamChatInput,
  ): Promise<RunWire> {
    const location = this.store.locate(slug);
    const teamInstructions = await this.briefFor(
      slug,
      location.directory,
      null,
      name,
    );
    return this.chats.createChat({
      ...input,
      // The dock's own default may be a mode this CLI does not offer.
      approval: this.chats.offeredApproval(input.agentKind, input.approval),
      // The LIBRARY directory, not the file: a cwd is a directory, and putting
      // the agent in the library is also what lets it read a sibling team
      // as an example. Which file is its own is the brief's job to say.
      cwd: location.directory,
      // Named at creation so the thread is findable in a sidebar listing every
      // other conversation — and so `ChatTitleService` leaves it alone, that
      // service only ever replacing a title it derived itself.
      title: `Team: ${name}`,
      editsTeamSlug: slug,
      teamInstructions,
    });
  }

  /**
   * **Destructive and irreversible**: delete a team and every chat about
   * it — its builder chats and its analyses.
   *
   * A chat whose only subject is a file that no longer exists has nothing left
   * to talk about — and its agent still carries a brief naming that file, so
   * leaving it behind means a thread that answers every message about a
   * team it cannot read. This is the one way these runs differ from a
   * board task's, where the conversation deliberately outlives the card.
   *
   * The cascade lives HERE rather than on the store for two reasons that point
   * the same way: `TeamStoreService` is a plain file store built from an
   * options bag with no DI at all, so it cannot reach a chat; and the route
   * may not orchestrate two services for itself
   * (`.claude/rules/daemon-module-structure.md`).
   *
   * The file goes FIRST, so a slug the library does not hold is its 404 and no
   * chat is destroyed for a team that was never there.
   */
  /**
   * Cut a based team loose: it takes a copy of the documents and memory it
   * shared, then everything it runs with now.
   */
  makeIndependent(slug: string): Promise<TeamWire> {
    return this.store.makeIndependent(slug, async (basedOn) => {
      await this.knowledge.copyTeam(basedOn, slug);
      await this.memory.copyTeam(basedOn, slug);
    });
  }

  /**
   * Delete a team with what the user chose for the entries filed under it;
   * the library file goes first, so a refused delete leaves them as they were.
   */
  async deleteTeam(
    slug: string,
    memories: TeamMemoryFate,
    knowledge: KnowledgeFate = 'global',
    forgetUpTo?: Date,
  ): Promise<KnowledgeRenamed[]> {
    await this.library.refuseDeleteInUse(slug);
    await this.store.delete(slug);
    await this.chats.deleteTeamChats(slug);
    await this.analyses.deleteTeamAnalyses(slug);
    await this.memory.settleDeletedTeam(slug, memories, forgetUpTo);
    return (await this.knowledge.settleDeletedTeam(slug, knowledge)).renamed;
  }
}
