import 'reflect-metadata';

import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { beforeAll, describe, expect, it } from 'vitest';

import { NotificationsGateway } from '../../notifications/gateways/notifications.gateway';
import { chatRouteOf, markedRoutes, SOCKET_EVENTS } from './chat-routes';

/**
 * Routes that name no chat, in their address, body or query. A new route goes
 * either here or, when it can name one, into `MARKS`: left out of both, a press
 * on a chat of another machine would be done on this Mac, where nothing runs.
 */
const OF_NO_CHAT: Readonly<Record<string, string>> = {
  BackgroundJobsController: 'allowances',
  AgentLibraryController: 'list create get save places makeIndependent remove',
  LibraryMigrationController: 'read dismiss',
  AgentActivityController: 'read',
  AgentOptionsController: 'set',
  ChatSearchController: 'searchAllChats',
  ChatController: 'sweepArchived readAppProcesses uploadFile copyFile',
  GeniroToolsController: 'set',
  KeptSessionsController: 'getConfig setConfig',
  McpController:
    'saySame recheckServer copyPluginServer readConfig writeConfig addServer',
  MemoryCheckController: 'pairs check',
  MemoryImportController: 'preview triage triageAgents import',
  ProfileIdentityController: 'read',
  PullRequestStandingsController: 'due report',
  ResourceAlertsController: 'list stop dismiss setConfig',
  RunGroupsController: 'list create update reorder release remove',
  SkillsController: 'modelPrice listSessions clearCaches',
  AppSettingsController: 'put changed',
  CliAuthController:
    'readNeeded reportAccountReadings checkSavedLogin logout startLogin startMcpLogin getLogin submitCode returned cancel',
  AttentionItemsController: 'list remove',
  CommandCenterController:
    'read open setInstructions discard listNotices reportNoticeReadings dismissNotice listStarts readStart readStartGroup declineStart listPermissions endPermission',
  DiagnosticsController:
    'readLog setChannels recordUiLog recordUiFreeze buildReport',
  CodeAccountsController:
    'access cancel install list resolve setDefault signInWithToken signOut start status',
  EmbeddingsController: 'setConfig status clear',
  ExternalChatsController: 'start list unknown',
  ExternalStartsController: 'folder',
  KnowledgeConfigController: 'setConfig',
  KnowledgeController:
    'create counts export revision approve reject restoreRevision read update remove archiveAndDelete archive restore index searchOnly movePreview move revisions revisionFigures',
  LessonSegmentsController: 'estimate spend',
  LessonsConfigController: 'setConfig',
  LessonsController: 'history save reject updateRule moveUp undo edit approve',
  MachineExchangeController: 'facts',
  MachineIntakeController:
    'read giveClock give equip renew forget unended dismiss',
  MachineKeysController: 'create end load remove',
  MachineSetupController: 'read press giveCode',
  MachinesController: 'list set look',
  McpOAuthCallbackController: 'callback',
  McpRegistryController:
    'list overview add edit remove approve moveServer addToProject setEnabled setCopy setSecrets copySecrets check signIn signInState cancelSignIn signOut setClient discovered matchingCopies move toGlobal setProjectDisabled accountConnections switchAccountConnection connectTracker',
  MachineSyncController: 'read take erase',
  MemoriesController:
    'list create export forgetAll indexPreview reviewSummary reviewPage reviewIds forgetBatch batches restoreBatch listFindings dismissFinding merge keep unkeep index searchOnly read update',
  MemoryConfigController: 'setConfig',
  MemoryPurgeController: 'purge',
  PluginDataController: 'list remove',
  PluginMessagesController: 'read',
  PluginPagesController: 'page',
  PluginsController:
    'list forProject admits schedulesWaiting proposalTools previewProposal proposalFile detail fileContent tools approve saveFile patch remove',
  ProjectsController: 'list create forFolder read rearm update remove',
  PullRequestFollowsController: 'due setConfig',
  SchedulesController:
    'list create claimDue finishedWorktrees failed read update remove fireHistory runNow dismissMissed notified',
  SharesController:
    'setConfig check startSignIn signInStatus cancelSignIn revokeAll link revoke',
  SlackCompanyController: 'cancel check deleteBot join release seenTo setApp',
  SlackSignInController: 'callback',
  SlackController:
    'status connect startSetup finishSetup retrySignOut cancelSetup disconnect issueCode channels',
  SpeechController: 'setConfig status prepare partial transcribe',
  StatsController:
    'readToolUsage readToolUsageSubject readScriptTurns setToolUsageConfig readUsage readTeamStats readTeamFigures readTeamImprovements readTeamResults readTeamVersions readTeamVersionReach restoreTeamVersion',
  StorageController: 'usage job clean',
  SuggestedRepliesConfigController: 'setConfig',
  SuggestedRepliesController: 'status figures',
  SystemAnalysesController: 'scope list start',
  EpicsController: 'dueChecks read approve decline',
  LabelInstructionsController: 'list create update remove',
  TaskQueueController: 'read',
  TriggersController:
    'list create due finishedWorktrees start failed update remove',
  TaskTrackersController: 'connections issues take refresh unlink',
  TaskViewsController: 'list create rename remove',
  TasksController:
    'list reconcile reorder listAwaitingMerge read moveStatus reportPullRequestMerged reportPrepareFailure workplace remove addAttachment attachFile uploadFile detachFile readImage readFile',
  HeldRunsController: 'list',
  LibraryExchangeController: 'options export preview import',
  ProjectChatController: 'find list start discard',
  ProjectInstructionSizesController: 'measure',
  TeamsController:
    'list listUnreadable create createOfAgents measureInstructionSizes uploadAvatar getAvatar get readHealth measureFreshSessionBases readMemberHealth listProjectCliProfiles createBased saveDefinition saveChanges place places loggedChanges makeIndependent save delete getChat listChats startChat discardChat getAnalysis checkAnalysisJudge countAnalysisRuns listAnalyses analyze',
};

interface Route {
  id: string;
  path: string;
}

const routes: Route[] = [];

beforeAll(async () => {
  const source = join(import.meta.dirname, '../../..');
  const files = readdirSync(source, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.controller.ts'))
    .toSorted();
  for (const path of files) {
    const exported = (await import(join(source, path))) as Record<
      string,
      unknown
    >;
    for (const controller of Object.values(exported)) {
      if (
        typeof controller !== 'function' ||
        !Reflect.hasMetadata(PATH_METADATA, controller)
      ) {
        continue;
      }
      const base = [Reflect.getMetadata(PATH_METADATA, controller)].flat();
      const methods = controller.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(methods)) {
        const handler = methods[name];
        if (
          typeof handler === 'function' &&
          Reflect.hasMetadata(METHOD_METADATA, handler)
        ) {
          routes.push({
            id: `${controller.name}.${name}`,
            path: [...base, Reflect.getMetadata(PATH_METADATA, handler)]
              .flat()
              .join('/'),
          });
        }
      }
    }
  }
});

describe('where a request about a chat of another machine is answered', () => {
  it('is said for every route of the daemon', () => {
    const ofNone = Object.entries(OF_NO_CHAT).flatMap(([controller, methods]) =>
      methods.split(' ').map((method) => `${controller}.${method}`),
    );
    const known = [...markedRoutes(), ...ofNone].toSorted();
    expect(new Set(known).size).toBe(known.length);
    expect(routes.map(({ id }) => id).toSorted()).toEqual(known);
  });

  it('is never left out of a route whose address names a chat', () => {
    const unmarked = routes.filter(({ id, path }) => {
      const [controller = '', method = ''] = id.split('.');
      return (
        path.includes(':runId') && chatRouteOf(controller, method) === null
      );
    });
    expect(unmarked).toEqual([]);
  });

  it('has the lines and the commits of a chat counted by the machine that holds its folder', () => {
    expect(
      ['resolveLineBaseline', 'recordMemberCommits', 'recordLineSnapshot'].map(
        (method) => chatRouteOf('StatsController', method),
      ),
    ).toEqual(['act', 'act', 'act']);
  });

  it('is said for every event a window sends over its socket', () => {
    const gateway = NotificationsGateway.prototype as unknown as Record<
      string,
      unknown
    >;
    const events = Object.getOwnPropertyNames(gateway).flatMap((name) => {
      const handler = gateway[name];
      const event: unknown =
        typeof handler === 'function'
          ? Reflect.getMetadata('message', handler)
          : undefined;
      return typeof event === 'string' ? [event] : [];
    });
    expect(events.toSorted()).toEqual(Object.keys(SOCKET_EVENTS).toSorted());
  });
});
