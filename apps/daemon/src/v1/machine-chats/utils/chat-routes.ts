/**
 * What becomes of a request about a chat that runs on another machine.
 * - `read`: asked there; answered from the copy while the machine is silent.
 * - `act`: done there or refused, also a read that only that machine can answer.
 * - `both`: done there, then here with the copy.
 * - `files`: answered here once the chat's files are.
 * - `media`: played from the copy, or from there while the copy lacks it.
 * - `here`: this Mac's own matter.
 * - `place`: names no chat but where it runs, or will: what that machine's CLI offers.
 */
export type ChatRoute =
  'read' | 'act' | 'both' | 'files' | 'media' | 'here' | 'place';

type Marks = Readonly<Record<string, readonly [ChatRoute, string][]>>;

/** Every route that can name a chat, by controller. A route of none is listed in the spec beside this. */
const MARKS: Marks = {
  ArtifactsController: [
    ['files', 'page'],
    ['media', 'media'],
    ['here', 'preview'],
  ],
  ChatController: [
    [
      'read',
      'getHistory getCallMessages searchChat readOverview readState readTimeline readWaterfall readArtifacts readSurfaceMedia readSurface readArtifactAnswers readTeamNotes readOutcomes exportChat readAttachment readMetrics readTotals',
    ],
    [
      'act',
      'listPlanLimits readPlanLimits readNamedPaths readProcesses readLocalImage readLocalImageSizes readLocalFile readShellOutput rename updateSettings killShell stopDetachedProcesses tellStoppedMonitor saveSurfaceDrafts pressSurface saveArtifactAnswers pressAction dismissAction sendMessage cancel retry trustFolder',
    ],
    ['both', 'archive unarchive delete'],
    [
      'here',
      'createChat listChats reorderPinned setNotes markSeen markRead setGroup setPinned setColor getThreadAnalysis analyzeThread applyRecommendations keepRecommendationsAsReport',
    ],
  ],
  GoalsController: [
    ['read', 'list output'],
    ['act', 'add edit runCheck stopCheck close reopen'],
  ],
  ReviewCommentsController: [
    ['read', 'list'],
    ['act', 'add keepContexts edit remove send'],
  ],
  ThreadMessagesController: [
    ['read', 'list'],
    ['act', 'remove'],
  ],
  ThreadMessageDeliveryController: [['act', 'deliver']],
  ThreadSuggestedReplyController: [['act', 'suggest report']],
  AnswerImagesController: [['act', 'answer verdict']],
  RunPullRequestFixController: [['act', 'set']],
  TeamsController: [
    ['read', 'getRunNodes getRunTeam'],
    [
      'act',
      'setPoolMember setMemberSettings setMemberConnections setMemberAutoCompact setMemberApproval cancelRun cancelResetWakes sendMessage moveStage pressAction pressSurface sendReview dismissAction sendCallMessage resumeStalledCall retryAgentChat trustRunFolder trustCallFolder stopStalledCall',
    ],
    ['both', 'deleteRun'],
    ['here', 'listRuns reopenChat run'],
  ],
  SavedAgentRunsController: [
    ['act', 'leave dropStart'],
    ['here', 'start join'],
  ],
  KnowledgeController: [
    ['read', 'runSearch'],
    ['here', 'list'],
  ],
  SkillsController: [['place', 'listSkills listVocabulary']],
  CapabilitiesController: [['place', 'getCapabilities']],
  McpController: [
    ['place', 'listMcpServers setEnabled'],
    [
      'here',
      'handleGateway getGatewayNotAllowed deleteGatewayNotAllowed handle handleConversation getNotAllowed deleteNotAllowed getConversationNotAllowed deleteConversationNotAllowed',
    ],
  ],
  MachinesController: [['here', 'placeOf bring undoBring']],
  ChatSignInsController: [['here', 'begin giveCode cancel']],
  MachineExchangeController: [
    ['here', 'own start copy ask finished file workedFile'],
  ],
  ThreadLessonsController: [['here', 'state reflect']],
  LessonSegmentsController: [['here', 'list']],
  LessonsController: [['here', 'list reflection']],
  RecommendationsTextController: [['here', 'measure']],
  SystemAnalysesController: [['here', 'apply']],
  ProjectChatController: [['here', 'reopen']],
  AttentionItemsController: [['here', 'create update']],
  CommandCenterController: [['here', 'dismissDone startRun failed']],
  BackgroundJobsController: [['here', 'list run']],
  PluginsController: [['here', 'forRun run press preview check picture']],
  PluginMessagesController: [['here', 'press start']],
  PullRequestFollowsController: [
    ['read', 'list'],
    ['act', 'setFix send merged'],
    ['here', 'report'],
  ],
  HandoffController: [
    ['act', 'resolve'],
    ['here', 'launch'],
  ],
  HeldRunsController: [['here', 'answer']],
  ExternalChatsController: [['here', 'read follow send answer stop']],
  SharesController: [['here', 'list share']],
  StatsController: [
    ['act', 'resolveLineBaseline recordMemberCommits recordLineSnapshot'],
  ],
  TasksController: [['here', 'create update startRun finished']],
  EpicsController: [['here', 'ofThread startRun']],
  SchedulesController: [['here', 'start']],
};

const ROUTES: ReadonlyMap<string, ChatRoute> = new Map(
  Object.entries(MARKS).flatMap(([controller, marks]) =>
    marks.flatMap(([route, methods]) =>
      methods
        .split(' ')
        .map((method): [string, ChatRoute] => [
          `${controller}.${method}`,
          route,
        ]),
    ),
  ),
);

export function markedRoutes(): string[] {
  return [...ROUTES.keys()];
}

/** Null for a route that names no chat. */
export function chatRouteOf(
  controller: string,
  method: string,
): ChatRoute | null {
  return ROUTES.get(`${controller}.${method}`) ?? null;
}

/** The window's own socket events, the same way. TWIN: the `@SubscribeMessage` handlers of `NotificationsGateway`. */
export const SOCKET_EVENTS: Readonly<
  Record<string, 'act' | 'watch' | 'here' | 'none'>
> = {
  join: 'watch',
  leave: 'watch',
  verdict: 'act',
  card_report: 'here',
  browser_host: 'none',
  browser_reply: 'none',
  home_here: 'none',
  debug_subscribe: 'none',
  echo: 'none',
};
