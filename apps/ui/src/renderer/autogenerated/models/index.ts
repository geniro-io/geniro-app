/* tslint:disable */
/* eslint-disable */
/**
 * 
 * @export
 * @interface AccountConnection
 */
export interface AccountConnection {
    /**
     * As the agent app names it; what a switch sends
     * @type {string}
     * @memberof AccountConnection
     */
    name: string;
    /**
     * The same name without the account before it
     * @type {string}
     * @memberof AccountConnection
     */
    label: string;
    /**
     * Switched off by itself for every agent
     * @type {boolean}
     * @memberof AccountConnection
     */
    off: boolean;
    /**
     * Health as the CLI reported it; `pending` is a configured but unapproved server, `loading` one the CLI was still dialling when it answered, `disabled` one switched off in the CLI’s own config, `needs_auth` an OAuth server nobody has signed in to yet
     * @type {string}
     * @memberof AccountConnection
     */
    status: AccountConnectionStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof AccountConnection
     */
    detail: string | null;
}


/**
 * @export
 */
export const AccountConnectionStatusEnum = {
    Connected: 'connected',
    Failed: 'failed',
    Pending: 'pending',
    Loading: 'loading',
    Disabled: 'disabled',
    NeedsAuth: 'needs_auth',
    Unknown: 'unknown'
} as const;
export type AccountConnectionStatusEnum = typeof AccountConnectionStatusEnum[keyof typeof AccountConnectionStatusEnum];

/**
 * 
 * @export
 * @interface AccountConnectionGroup
 */
export interface AccountConnectionGroup {
    /**
     * 
     * @type {AgentKind}
     * @memberof AccountConnectionGroup
     */
    agent: AgentKind;
    /**
     * The account in the user’s words
     * @type {string}
     * @memberof AccountConnectionGroup
     */
    account: string;
    /**
     * The account’s connections share one switch, so there is one entry and no switch for all
     * @type {boolean}
     * @memberof AccountConnectionGroup
     */
    single: boolean;
    /**
     * Every connection is off for every agent, one connected later included
     * @type {boolean}
     * @memberof AccountConnectionGroup
     */
    allOff: boolean;
    /**
     * 
     * @type {Array<AccountConnection>}
     * @memberof AccountConnectionGroup
     */
    connections: Array<AccountConnection>;
    /**
     * Whether a turn or a listing has said what is connected; false, the list may miss some
     * @type {boolean}
     * @memberof AccountConnectionGroup
     */
    read: boolean;
    /**
     * The agent app is still being asked; ask again
     * @type {boolean}
     * @memberof AccountConnectionGroup
     */
    pending: boolean;
    /**
     * 
     * @type {string}
     * @memberof AccountConnectionGroup
     */
    unavailableReason: string | null;
}


/**
 * 
 * @export
 * @interface AccountConnectionSwitchDto
 */
export interface AccountConnectionSwitchDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof AccountConnectionSwitchDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AccountConnectionSwitchDto
     */
    name: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof AccountConnectionSwitchDto
     */
    off: boolean;
}


/**
 * 
 * @export
 * @interface AccountConnectionsDto
 */
export interface AccountConnectionsDto {
    /**
     * The record of what is off cannot be read, so every one is off until a switch writes a new one
     * @type {boolean}
     * @memberof AccountConnectionsDto
     */
    unreadable: boolean;
    /**
     * One entry per installed agent app whose account brings connections Geniro can keep off
     * @type {Array<AccountConnectionGroup>}
     * @memberof AccountConnectionsDto
     */
    accounts: Array<AccountConnectionGroup>;
    /**
     * Installed agent apps, by name, whose own connections Geniro can neither list nor switch off
     * @type {Array<string>}
     * @memberof AccountConnectionsDto
     */
    notSwitchable: Array<string>;
}
/**
 * 
 * @export
 * @interface AccountConnectionsOff
 */
export interface AccountConnectionsOff {
    /**
     * 
     * @type {AgentKind}
     * @memberof AccountConnectionsOff
     */
    agent: AgentKind;
    /**
     * The connections switched off by themselves
     * @type {Array<string>}
     * @memberof AccountConnectionsOff
     */
    names: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof AccountConnectionsOff
     */
    allPrefix: string | null;
}


/**
 * 
 * @export
 * @interface AccountPlan
 */
export interface AccountPlan {
    /**
     * 
     * @type {AgentKind}
     * @memberof AccountPlan
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AccountPlan
     */
    configDir: string | null;
    /**
     * who has taken a turn on it in this run, the lead first
     * @type {Array<AccountPlanMember>}
     * @memberof AccountPlan
     */
    members: Array<AccountPlanMember>;
    /**
     * whether its CLI may be started to read it: false where only turns from before rows named their account speak for it, which may have run on another
     * @type {boolean}
     * @memberof AccountPlan
     */
    startable: boolean;
    /**
     * 'not_read': nobody has asked this account yet; 'failed': the last ask got no answer, and `plan` is then the reading before it; 'no_limits': the account answered that it has none
     * @type {string}
     * @memberof AccountPlan
     */
    state: AccountPlanStateEnum;
    /**
     * 
     * @type {PlanLimits}
     * @memberof AccountPlan
     */
    plan: PlanLimits | null;
    /**
     * for each window of `plan`, in order, whether it holds for a model the run works with there now: another model's own window, a former one's included, stops nobody here
     * @type {Array<boolean>}
     * @memberof AccountPlan
     */
    limiting: Array<boolean>;
    /**
     * 
     * @type {string}
     * @memberof AccountPlan
     */
    takenAt: string | null;
}


/**
 * @export
 */
export const AccountPlanStateEnum = {
    Read: 'read',
    NotRead: 'not_read',
    Failed: 'failed',
    NoLimits: 'no_limits'
} as const;
export type AccountPlanStateEnum = typeof AccountPlanStateEnum[keyof typeof AccountPlanStateEnum];

/**
 * 
 * @export
 * @interface AccountPlanMember
 */
export interface AccountPlanMember {
    /**
     * 
     * @type {string}
     * @memberof AccountPlanMember
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AccountPlanMember
     */
    name: string;
    /**
     * 
     * @type {boolean}
     * @memberof AccountPlanMember
     */
    lead: boolean;
}
/**
 * 
 * @export
 * @interface AccountPlanReadDto
 */
export interface AccountPlanReadDto {
    /**
     * 'asking': the answer is still awaited, and asking again waits for the same one; the rest as in the list
     * @type {string}
     * @memberof AccountPlanReadDto
     */
    state: AccountPlanReadDtoStateEnum;
    /**
     * 
     * @type {string}
     * @memberof AccountPlanReadDto
     */
    takenAt: string | null;
}


/**
 * @export
 */
export const AccountPlanReadDtoStateEnum = {
    Read: 'read',
    NotRead: 'not_read',
    Failed: 'failed',
    NoLimits: 'no_limits',
    Asking: 'asking'
} as const;
export type AccountPlanReadDtoStateEnum = typeof AccountPlanReadDtoStateEnum[keyof typeof AccountPlanReadDtoStateEnum];

/**
 * 
 * @export
 * @interface AccountReading
 */
export interface AccountReading {
    /**
     * 
     * @type {AgentKind}
     * @memberof AccountReading
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AccountReading
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof AccountReading
     */
    login: AccountReadingLoginEnum;
}


/**
 * @export
 */
export const AccountReadingLoginEnum = {
    SignedIn: 'signed-in',
    SignedOut: 'signed-out',
    Unreadable: 'unreadable',
    Unknown: 'unknown'
} as const;
export type AccountReadingLoginEnum = typeof AccountReadingLoginEnum[keyof typeof AccountReadingLoginEnum];

/**
 * 
 * @export
 * @interface AccountReadingsDto
 */
export interface AccountReadingsDto {
    /**
     * When the reading began, in epoch ms; newer evidence stands
     * @type {number}
     * @memberof AccountReadingsDto
     */
    at: number;
    /**
     * 
     * @type {Array<AccountReading>}
     * @memberof AccountReadingsDto
     */
    accounts: Array<AccountReading>;
}
/**
 * 
 * @export
 * @interface ActionOutcomePayload
 */
export interface ActionOutcomePayload {
    /**
     * 
     * @type {number}
     * @memberof ActionOutcomePayload
     */
    actionSeq: number;
    /**
     * 
     * @type {string}
     * @memberof ActionOutcomePayload
     */
    actionId: string;
    /**
     * 
     * @type {string}
     * @memberof ActionOutcomePayload
     */
    nodeId: string;
    /**
     * 
     * @type {string}
     * @memberof ActionOutcomePayload
     */
    conversationId: string;
    /**
     * 
     * @type {ActionOutcomeState}
     * @memberof ActionOutcomePayload
     */
    state: ActionOutcomeState;
    /**
     * 
     * @type {string}
     * @memberof ActionOutcomePayload
     */
    via?: ActionOutcomePayloadViaEnum;
    /**
     * 
     * @type {number}
     * @memberof ActionOutcomePayload
     */
    exitCode?: number | null;
    /**
     * 
     * @type {string}
     * @memberof ActionOutcomePayload
     */
    outputTail?: string;
    /**
     * 
     * @type {string}
     * @memberof ActionOutcomePayload
     */
    error?: string;
    /**
     * stop: every process it named had exited before the press reached it
     * @type {boolean}
     * @memberof ActionOutcomePayload
     */
    alreadyStopped?: boolean;
}


/**
 * @export
 */
export const ActionOutcomePayloadViaEnum = {
    Desktop: 'desktop',
    Remote: 'remote'
} as const;
export type ActionOutcomePayloadViaEnum = typeof ActionOutcomePayloadViaEnum[keyof typeof ActionOutcomePayloadViaEnum];


/**
 * 
 * @export
 */
export const ActionOutcomeState = {
    Pressed: 'pressed',
    Running: 'running',
    Succeeded: 'succeeded',
    Failed: 'failed',
    Stopped: 'stopped',
    Removed: 'removed',
    Dismissed: 'dismissed',
    Interrupted: 'interrupted'
} as const;
export type ActionOutcomeState = typeof ActionOutcomeState[keyof typeof ActionOutcomeState];

/**
 * 
 * @export
 * @interface ActionPressDto
 */
export interface ActionPressDto {
    /**
     * 
     * @type {ActionOutcomePayload}
     * @memberof ActionPressDto
     */
    outcome: ActionOutcomePayload;
}
/**
 * 
 * @export
 * @interface ActionPublisher
 */
export interface ActionPublisher {
    /**
     * 
     * @type {string}
     * @memberof ActionPublisher
     */
    nodeId: string;
    /**
     * 
     * @type {string}
     * @memberof ActionPublisher
     */
    conversationId: string;
    /**
     * 
     * @type {string}
     * @memberof ActionPublisher
     */
    callId?: string;
    /**
     * 
     * @type {string}
     * @memberof ActionPublisher
     */
    agentLabel?: string;
}
/**
 * 
 * @export
 * @interface ActionSpec
 */
export interface ActionSpec {
    /**
     * 
     * @type {string}
     * @memberof ActionSpec
     */
    kind: ActionSpecKindEnum;
    /**
     * message: what a press sends into the chat
     * @type {string}
     * @memberof ActionSpec
     */
    text?: string;
    /**
     * stop: the background command it was published against
     * @type {string}
     * @memberof ActionSpec
     */
    shellId?: string;
    /**
     * stop: the processes a press stops
     * @type {Array<ActionSpecTargetsInner>}
     * @memberof ActionSpec
     */
    targets?: Array<ActionSpecTargetsInner>;
    /**
     * command: never a shell line
     * @type {Array<string>}
     * @memberof ActionSpec
     */
    argv?: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof ActionSpec
     */
    cwd?: string;
    /**
     * 
     * @type {number}
     * @memberof ActionSpec
     */
    timeoutMs?: number;
    /**
     * 
     * @type {boolean}
     * @memberof ActionSpec
     */
    notifyAgent?: boolean;
}


/**
 * @export
 */
export const ActionSpecKindEnum = {
    Message: 'message',
    Stop: 'stop',
    Command: 'command'
} as const;
export type ActionSpecKindEnum = typeof ActionSpecKindEnum[keyof typeof ActionSpecKindEnum];

/**
 * 
 * @export
 * @interface ActionSpecTargetsInner
 */
export interface ActionSpecTargetsInner {
    /**
     * 
     * @type {number}
     * @memberof ActionSpecTargetsInner
     */
    pid: number;
    /**
     * the start time recorded at publish, re-checked at press
     * @type {string}
     * @memberof ActionSpecTargetsInner
     */
    startedAt: string;
    /**
     * 
     * @type {string}
     * @memberof ActionSpecTargetsInner
     */
    command: string;
}
/**
 * 
 * @export
 * @interface ActiveSpan
 */
export interface ActiveSpan {
    /**
     * 
     * @type {number}
     * @memberof ActiveSpan
     */
    startMs: number;
    /**
     * 
     * @type {number}
     * @memberof ActiveSpan
     */
    endMs: number;
}
/**
 * 
 * @export
 * @interface ActiveTask
 */
export interface ActiveTask {
    /**
     * The task
     * @type {string}
     * @memberof ActiveTask
     */
    id: string;
    /**
     * The live run working it
     * @type {string}
     * @memberof ActiveTask
     */
    runId: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof ActiveTask
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ActiveTask
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof ActiveTask
     */
    taskIdentifier: string | null;
    /**
     * The card's own title
     * @type {string}
     * @memberof ActiveTask
     */
    taskTitle: string;
    /**
     * 
     * @type {string}
     * @memberof ActiveTask
     */
    teamName: string | null;
    /**
     * When the run was last given work — its newest message sent as the user (the card's brief, resent on every start), else when the run was created
     * @type {string}
     * @memberof ActiveTask
     */
    startedAt: string;
}


/**
 * 
 * @export
 * @interface ActivityTotals
 */
export interface ActivityTotals {
    /**
     * threads (chats and team runs) created in the period
     * @type {number}
     * @memberof ActivityTotals
     */
    threadsCreated: number;
    /**
     * pull requests a thread opened in the period
     * @type {number}
     * @memberof ActivityTotals
     */
    pullRequests: number;
    /**
     * 
     * @type {number}
     * @memberof ActivityTotals
     */
    linesAdded: number | null;
    /**
     * 
     * @type {number}
     * @memberof ActivityTotals
     */
    linesRemoved: number | null;
    /**
     * true when a line figure is a lower bound: a listing was truncated, or some files were not counted
     * @type {boolean}
     * @memberof ActivityTotals
     */
    linesPartial: boolean;
    /**
     * threads that finished a turn in the period
     * @type {number}
     * @memberof ActivityTotals
     */
    activeThreads: number;
    /**
     * threads whose turns reported their working time
     * @type {number}
     * @memberof ActivityTotals
     */
    threadsWithWorkedTime: number;
    /**
     * 
     * @type {number}
     * @memberof ActivityTotals
     */
    avgWorkedMs: number | null;
}
/**
 * 
 * @export
 * @interface AddMcpServerDto
 */
export interface AddMcpServerDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof AddMcpServerDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AddMcpServerDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof AddMcpServerDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AddMcpServerDto
     */
    transport: AddMcpServerDtoTransportEnum;
    /**
     * 
     * @type {string}
     * @memberof AddMcpServerDto
     */
    command?: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof AddMcpServerDto
     */
    args?: Array<string>;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof AddMcpServerDto
     */
    env?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof AddMcpServerDto
     */
    url?: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof AddMcpServerDto
     */
    headers?: { [key: string]: string; };
}


/**
 * @export
 */
export const AddMcpServerDtoTransportEnum = {
    Stdio: 'stdio',
    Http: 'http'
} as const;
export type AddMcpServerDtoTransportEnum = typeof AddMcpServerDtoTransportEnum[keyof typeof AddMcpServerDtoTransportEnum];

/**
 * 
 * @export
 * @interface AddTaskAttachmentDto
 */
export interface AddTaskAttachmentDto {
    /**
     * 
     * @type {AttachmentMediaType}
     * @memberof AddTaskAttachmentDto
     */
    mediaType: AttachmentMediaType;
    /**
     * The image bytes, base64-encoded
     * @type {string}
     * @memberof AddTaskAttachmentDto
     */
    data: string;
    /**
     * The file’s own name, when the clipboard carried one
     * @type {string}
     * @memberof AddTaskAttachmentDto
     */
    name?: string;
}


/**
 * 
 * @export
 * @interface AgentActivityDto
 */
export interface AgentActivityDto {
    /**
     * Whether an agent is at work right now
     * @type {boolean}
     * @memberof AgentActivityDto
     */
    working: boolean;
}
/**
 * 
 * @export
 * @interface AgentApprovalCapability
 */
export interface AgentApprovalCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentApprovalCapability
     */
    agent: AgentKind;
    /**
     * Approval modes this CLI honours, in no particular order
     * @type {Array<ChatApprovalMode>}
     * @memberof AgentApprovalCapability
     */
    modes: Array<ChatApprovalMode>;
    /**
     * 
     * @type {AgentApprovalProbe}
     * @memberof AgentApprovalCapability
     */
    probe: AgentApprovalProbe | null;
}


/**
 * 
 * @export
 * @interface AgentApprovalProbe
 */
export interface AgentApprovalProbe {
    /**
     * One row per probed mode — `unknown` means not settled, never a fail
     * @type {Array<AgentApprovalProbeModesInner>}
     * @memberof AgentApprovalProbe
     */
    modes: Array<AgentApprovalProbeModesInner>;
    /**
     * 
     * @type {string}
     * @memberof AgentApprovalProbe
     */
    version: string | null;
    /**
     * 
     * @type {number}
     * @memberof AgentApprovalProbe
     */
    probedAt: number | null;
    /**
     * 
     * @type {string}
     * @memberof AgentApprovalProbe
     */
    reason: string | null;
}
/**
 * 
 * @export
 * @interface AgentApprovalProbeModesInner
 */
export interface AgentApprovalProbeModesInner {
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof AgentApprovalProbeModesInner
     */
    mode: ChatApprovalMode;
    /**
     * 
     * @type {ProbeStatus}
     * @memberof AgentApprovalProbeModesInner
     */
    status: ProbeStatus;
    /**
     * True when a client must not offer the mode until its probe passed — the daemon has no fallback to degrade it to
     * @type {boolean}
     * @memberof AgentApprovalProbeModesInner
     */
    requiresPass: boolean;
}


/**
 * 
 * @export
 * @interface AgentBackgroundWorkNote
 */
export interface AgentBackgroundWorkNote {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentBackgroundWorkNote
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentBackgroundWorkNote
     */
    note: string | null;
}


/**
 * 
 * @export
 * @interface AgentCacheResetDto
 */
export interface AgentCacheResetDto {
    /**
     * How many cached CLI answers were dropped.
     * @type {number}
     * @memberof AgentCacheResetDto
     */
    cleared: number;
}
/**
 * 
 * @export
 * @interface AgentConfigDirCapability
 */
export interface AgentConfigDirCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentConfigDirCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentConfigDirCapability
     */
    unavailableReason: string | null;
}


/**
 * 
 * @export
 * @interface AgentContextWindow
 */
export interface AgentContextWindow {
    /**
     * Passed verbatim to the CLI as that model's window setting
     * @type {string}
     * @memberof AgentContextWindow
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentContextWindow
     */
    label: string;
}
/**
 * 
 * @export
 * @interface AgentContextWindowListing
 */
export interface AgentContextWindowListing {
    /**
     * 
     * @type {Array<AgentContextWindow>}
     * @memberof AgentContextWindowListing
     */
    windows: Array<AgentContextWindow>;
    /**
     * 
     * @type {string}
     * @memberof AgentContextWindowListing
     */
    unavailableReason: string | null;
    /**
     * 
     * @type {AgentContextWindowUnavailableKind}
     * @memberof AgentContextWindowListing
     */
    unavailableKind: AgentContextWindowUnavailableKind | null;
}



/**
 * 
 * @export
 */
export const AgentContextWindowUnavailableKind = {
    NoModel: 'no-model',
    NoAxis: 'no-axis',
    FixedWindow: 'fixed-window',
    Unreadable: 'unreadable'
} as const;
export type AgentContextWindowUnavailableKind = typeof AgentContextWindowUnavailableKind[keyof typeof AgentContextWindowUnavailableKind];

/**
 * 
 * @export
 * @interface AgentCount
 */
export interface AgentCount {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentCount
     */
    kind: AgentKind;
    /**
     * 
     * @type {number}
     * @memberof AgentCount
     */
    count: number;
}


/**
 * 
 * @export
 * @interface AgentEffort
 */
export interface AgentEffort {
    /**
     * Passed verbatim to the CLI as `--effort <id>`
     * @type {string}
     * @memberof AgentEffort
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentEffort
     */
    label: string;
}
/**
 * 
 * @export
 * @interface AgentEffortListing
 */
export interface AgentEffortListing {
    /**
     * 
     * @type {Array<AgentEffort>}
     * @memberof AgentEffortListing
     */
    efforts: Array<AgentEffort>;
    /**
     * 
     * @type {string}
     * @memberof AgentEffortListing
     */
    unavailableReason: string | null;
}

/**
 * 
 * @export
 */
export const AgentFlagRunKind = {
    Chat: 'chat',
    Team: 'team',
    ThreadAnalysis: 'thread_analysis',
    TeamAnalysis: 'team_analysis',
    Lessons: 'lessons',
    LessonsCheck: 'lessons_check',
    SystemAnalysis: 'system_analysis',
    Builder: 'builder',
    Project: 'project',
    CommandCenter: 'command_center'
} as const;
export type AgentFlagRunKind = typeof AgentFlagRunKind[keyof typeof AgentFlagRunKind];

/**
 * 
 * @export
 * @interface AgentFollowUpCapability
 */
export interface AgentFollowUpCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentFollowUpCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentFollowUpCapability
     */
    unavailableReason: string | null;
    /**
     * Whether a mid-turn message stops what the agent is doing
     * @type {boolean}
     * @memberof AgentFollowUpCapability
     */
    interrupts: boolean;
}



/**
 * 
 * @export
 */
export const AgentIconName = {
    Bot: 'bot',
    Terminal: 'terminal',
    Code: 'code'
} as const;
export type AgentIconName = typeof AgentIconName[keyof typeof AgentIconName];

/**
 * 
 * @export
 * @interface AgentIdentityCapability
 */
export interface AgentIdentityCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentIdentityCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentIdentityCapability
     */
    displayName: string;
    /**
     * 
     * @type {string}
     * @memberof AgentIdentityCapability
     */
    shortName: string;
    /**
     * 
     * @type {string}
     * @memberof AgentIdentityCapability
     */
    summary: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof AgentIdentityCapability
     */
    details: Array<string>;
    /**
     * 
     * @type {AgentIconName}
     * @memberof AgentIdentityCapability
     */
    icon: AgentIconName;
    /**
     * 
     * @type {AgentMark}
     * @memberof AgentIdentityCapability
     */
    mark: AgentMark | null;
    /**
     * 
     * @type {boolean}
     * @memberof AgentIdentityCapability
     */
    callerEscalatesQuestions: boolean;
    /**
     * 
     * @type {string}
     * @memberof AgentIdentityCapability
     */
    lightModel: string | null;
    /**
     * Whether this CLI answers a one-off question outside a thread, which background work such as suggested replies asks
     * @type {boolean}
     * @memberof AgentIdentityCapability
     */
    answersOneOff: boolean;
    /**
     * The model parameter ids such a question passes to this CLI; a surface that sets one up offers no other parameter
     * @type {Array<string>}
     * @memberof AgentIdentityCapability
     */
    oneOffParameters: Array<string>;
}


/**
 * 
 * @export
 * @interface AgentInstructionSize
 */
export interface AgentInstructionSize {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentInstructionSize
     */
    agent: AgentKind;
    /**
     * Length of the composed block, exactly
     * @type {number}
     * @memberof AgentInstructionSize
     */
    totalChars: number;
    /**
     * 
     * @type {number}
     * @memberof AgentInstructionSize
     */
    approxTokens: number;
    /**
     * The paragraph breaks between parts — totalChars less the parts
     * @type {number}
     * @memberof AgentInstructionSize
     */
    separatorChars: number;
    /**
     * 
     * @type {Array<InstructionSizePart>}
     * @memberof AgentInstructionSize
     */
    parts: Array<InstructionSizePart>;
}



/**
 * 
 * @export
 */
export const AgentKind = {
    Claude: 'claude',
    CursorAgent: 'cursor-agent',
    Grok: 'grok',
    Codex: 'codex'
} as const;
export type AgentKind = typeof AgentKind[keyof typeof AgentKind];

/**
 * 
 * @export
 * @interface AgentLibraryMigrationReport
 */
export interface AgentLibraryMigrationReport {
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReport
     */
    at: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReport
     */
    backupDir: string;
    /**
     * 
     * @type {Array<AgentLibraryMigrationReportAgentsInner>}
     * @memberof AgentLibraryMigrationReport
     */
    agents: Array<AgentLibraryMigrationReportAgentsInner>;
    /**
     * 
     * @type {Array<AgentLibraryMigrationReportTeamsInner>}
     * @memberof AgentLibraryMigrationReport
     */
    teams: Array<AgentLibraryMigrationReportTeamsInner>;
    /**
     * 
     * @type {Array<AgentLibraryMigrationReportBasedInner>}
     * @memberof AgentLibraryMigrationReport
     */
    based: Array<AgentLibraryMigrationReportBasedInner>;
    /**
     * 
     * @type {Array<AgentLibraryMigrationReportProjectAgentsInner>}
     * @memberof AgentLibraryMigrationReport
     */
    projectAgents: Array<AgentLibraryMigrationReportProjectAgentsInner>;
    /**
     * 
     * @type {AgentLibraryMigrationReportSettled}
     * @memberof AgentLibraryMigrationReport
     */
    settled: AgentLibraryMigrationReportSettled;
    /**
     * 
     * @type {Array<AgentLibraryMigrationReportNotAppliedInner>}
     * @memberof AgentLibraryMigrationReport
     */
    notApplied: Array<AgentLibraryMigrationReportNotAppliedInner>;
}
/**
 * 
 * @export
 * @interface AgentLibraryMigrationReportAgentsInner
 */
export interface AgentLibraryMigrationReportAgentsInner {
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportAgentsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportAgentsInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportAgentsInner
     */
    team: string;
}
/**
 * 
 * @export
 * @interface AgentLibraryMigrationReportBasedInner
 */
export interface AgentLibraryMigrationReportBasedInner {
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportBasedInner
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportBasedInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportBasedInner
     */
    projectName: string;
}
/**
 * 
 * @export
 * @interface AgentLibraryMigrationReportNotAppliedInner
 */
export interface AgentLibraryMigrationReportNotAppliedInner {
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportNotAppliedInner
     */
    what: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportNotAppliedInner
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface AgentLibraryMigrationReportProjectAgentsInner
 */
export interface AgentLibraryMigrationReportProjectAgentsInner {
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportProjectAgentsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportProjectAgentsInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportProjectAgentsInner
     */
    projectName: string;
    /**
     * 
     * @type {boolean}
     * @memberof AgentLibraryMigrationReportProjectAgentsInner
     */
    worker: boolean;
}
/**
 * 
 * @export
 * @interface AgentLibraryMigrationReportSettled
 */
export interface AgentLibraryMigrationReportSettled {
    /**
     * 
     * @type {number}
     * @memberof AgentLibraryMigrationReportSettled
     */
    tasks: number;
    /**
     * 
     * @type {number}
     * @memberof AgentLibraryMigrationReportSettled
     */
    schedules: number;
}
/**
 * 
 * @export
 * @interface AgentLibraryMigrationReportTeamsInner
 */
export interface AgentLibraryMigrationReportTeamsInner {
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportTeamsInner
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof AgentLibraryMigrationReportTeamsInner
     */
    name: string;
}
/**
 * 
 * @export
 * @interface AgentMark
 */
export interface AgentMark {
    /**
     * 
     * @type {string}
     * @memberof AgentMark
     */
    light: string;
    /**
     * 
     * @type {string}
     * @memberof AgentMark
     */
    dark: string;
    /**
     * 
     * @type {boolean}
     * @memberof AgentMark
     */
    padded: boolean;
}
/**
 * 
 * @export
 * @interface AgentMcpAllowListCapability
 */
export interface AgentMcpAllowListCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentMcpAllowListCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpAllowListCapability
     */
    unavailableReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpAllowListCapability
     */
    accountConnectorPrefix: string | null;
}


/**
 * 
 * @export
 * @interface AgentMcpConfigDto
 */
export interface AgentMcpConfigDto {
    /**
     * 
     * @type {{ [key: string]: { [key: string]: any; }; }}
     * @memberof AgentMcpConfigDto
     */
    servers: { [key: string]: { [key: string]: any; }; } | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpConfigDto
     */
    path: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpConfigDto
     */
    version: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpConfigDto
     */
    unavailableReason: string | null;
}
/**
 * 
 * @export
 * @interface AgentMcpListingDto
 */
export interface AgentMcpListingDto {
    /**
     * 
     * @type {Array<AgentMcpServer>}
     * @memberof AgentMcpListingDto
     */
    servers: Array<AgentMcpServer>;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpListingDto
     */
    unavailableReason: string | null;
    /**
     * A cold read is running; these rows are not the answer yet. Ask again.
     * @type {boolean}
     * @memberof AgentMcpListingDto
     */
    pending: boolean;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpListingDto
     */
    interactiveOnlyNote: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpListingDto
     */
    toggleReach?: AgentMcpListingDtoToggleReachEnum | null;
    /**
     * The installed plugins behind that gap, each server copyable into the config the turns read
     * @type {Array<AgentMcpPlugin>}
     * @memberof AgentMcpListingDto
     */
    plugins: Array<AgentMcpPlugin>;
}


/**
 * @export
 */
export const AgentMcpListingDtoToggleReachEnum = {
    Folder: 'folder',
    Repository: 'repository',
    Everywhere: 'everywhere'
} as const;
export type AgentMcpListingDtoToggleReachEnum = typeof AgentMcpListingDtoToggleReachEnum[keyof typeof AgentMcpListingDtoToggleReachEnum];

/**
 * 
 * @export
 * @interface AgentMcpPlugin
 */
export interface AgentMcpPlugin {
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPlugin
     */
    name: string;
    /**
     * 
     * @type {boolean}
     * @memberof AgentMcpPlugin
     */
    enabledHere: boolean | null;
    /**
     * 
     * @type {Array<AgentMcpPluginServer>}
     * @memberof AgentMcpPlugin
     */
    servers: Array<AgentMcpPluginServer>;
    /**
     * 
     * @type {Array<AgentMcpPluginVariable>}
     * @memberof AgentMcpPlugin
     */
    variables: Array<AgentMcpPluginVariable>;
}
/**
 * 
 * @export
 * @interface AgentMcpPluginServer
 */
export interface AgentMcpPluginServer {
    /**
     * The name a copy is filed under
     * @type {string}
     * @memberof AgentMcpPluginServer
     */
    name: string;
    /**
     * What the CLI’s own app calls it — not a name its commands accept
     * @type {string}
     * @memberof AgentMcpPluginServer
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPluginServer
     */
    transport: AgentMcpPluginServerTransportEnum | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPluginServer
     */
    target: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPluginServer
     */
    copiedAs: string | null;
}


/**
 * @export
 */
export const AgentMcpPluginServerTransportEnum = {
    Stdio: 'stdio',
    Http: 'http',
    Sse: 'sse'
} as const;
export type AgentMcpPluginServerTransportEnum = typeof AgentMcpPluginServerTransportEnum[keyof typeof AgentMcpPluginServerTransportEnum];

/**
 * 
 * @export
 * @interface AgentMcpPluginVariable
 */
export interface AgentMcpPluginVariable {
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPluginVariable
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPluginVariable
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPluginVariable
     */
    description: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof AgentMcpPluginVariable
     */
    options: Array<string> | null;
    /**
     * 
     * @type {boolean}
     * @memberof AgentMcpPluginVariable
     */
    required: boolean;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpPluginVariable
     */
    defaultValue: string | null;
}
/**
 * 
 * @export
 * @interface AgentMcpServer
 */
export interface AgentMcpServer {
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    target: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    transport: AgentMcpServerTransportEnum | null;
    /**
     * Health as the CLI reported it; `pending` is a configured but unapproved server, `loading` one the CLI was still dialling when it answered, `disabled` one switched off in the CLI’s own config, `needs_auth` an OAuth server nobody has signed in to yet
     * @type {string}
     * @memberof AgentMcpServer
     */
    status: AgentMcpServerStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    detail: string | null;
    /**
     * Which of the CLI’s configuration scopes defined this server; `unknown` when the CLI’s files could not place it
     * @type {string}
     * @memberof AgentMcpServer
     */
    scope: AgentMcpServerScopeEnum;
    /**
     * True when this WORKSPACE definition overrides a same-named user one, so the user’s own server is not what this folder loads under that name
     * @type {boolean}
     * @memberof AgentMcpServer
     */
    shadowsUser: boolean;
    /**
     * Whether the next turn will leave this server out, whoever switched it off
     * @type {boolean}
     * @memberof AgentMcpServer
     */
    disabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    toggleUnavailableReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    turnToggleUnavailableReason?: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    signInUnavailableReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    approveUnavailableReason: string | null;
    /**
     * 
     * @type {number}
     * @memberof AgentMcpServer
     */
    toolCount?: number | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    plugin?: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentMcpServer
     */
    sameKey?: string | null;
    /**
     * Whether `sameKey` is the user’s word rather than what was read
     * @type {boolean}
     * @memberof AgentMcpServer
     */
    sameSaid?: boolean;
    /**
     * Whether the CLI’s own settings of this account define it, the same in every folder
     * @type {boolean}
     * @memberof AgentMcpServer
     */
    inUserConfig?: boolean;
    /**
     * Whether Geniro ever saw it work on this account, so a lost sign-in is told from one never made
     * @type {boolean}
     * @memberof AgentMcpServer
     */
    everWorked?: boolean;
}


/**
 * @export
 */
export const AgentMcpServerTransportEnum = {
    Stdio: 'stdio',
    Http: 'http',
    Sse: 'sse'
} as const;
export type AgentMcpServerTransportEnum = typeof AgentMcpServerTransportEnum[keyof typeof AgentMcpServerTransportEnum];

/**
 * @export
 */
export const AgentMcpServerStatusEnum = {
    Connected: 'connected',
    Failed: 'failed',
    Pending: 'pending',
    Loading: 'loading',
    Disabled: 'disabled',
    NeedsAuth: 'needs_auth',
    Unknown: 'unknown'
} as const;
export type AgentMcpServerStatusEnum = typeof AgentMcpServerStatusEnum[keyof typeof AgentMcpServerStatusEnum];

/**
 * @export
 */
export const AgentMcpServerScopeEnum = {
    User: 'user',
    Workspace: 'workspace',
    Unknown: 'unknown'
} as const;
export type AgentMcpServerScopeEnum = typeof AgentMcpServerScopeEnum[keyof typeof AgentMcpServerScopeEnum];

/**
 * 
 * @export
 * @interface AgentModel
 */
export interface AgentModel {
    /**
     * Model identifier; ollama/ prefixes select a local provider
     * @type {string}
     * @memberof AgentModel
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentModel
     */
    label: string;
    /**
     * The model id this alias runs as
     * @type {string}
     * @memberof AgentModel
     */
    resolvedModel?: string;
    /**
     * Known default context window in tokens; omitted when unknown
     * @type {number}
     * @memberof AgentModel
     */
    contextTokens?: number;
    /**
     * The agent exposes a separate per-model context-window selector
     * @type {boolean}
     * @memberof AgentModel
     */
    contextWindowSelectable?: boolean;
    /**
     * Reported by the CLI, a documented fallback, or local Ollama
     * @type {string}
     * @memberof AgentModel
     */
    source: AgentModelSourceEnum;
    /**
     * Why this model cannot run an agent
     * @type {string}
     * @memberof AgentModel
     */
    unavailableReason?: string;
    /**
     * 
     * @type {ModelPrice}
     * @memberof AgentModel
     */
    price?: ModelPrice | null;
}


/**
 * @export
 */
export const AgentModelSourceEnum = {
    Cli: 'cli',
    Builtin: 'builtin',
    Ollama: 'ollama'
} as const;
export type AgentModelSourceEnum = typeof AgentModelSourceEnum[keyof typeof AgentModelSourceEnum];

/**
 * 
 * @export
 * @interface AgentModelEffortCapability
 */
export interface AgentModelEffortCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentModelEffortCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentModelEffortCapability
     */
    unavailableReason: string | null;
}


/**
 * 
 * @export
 * @interface AgentModelParameter
 */
export interface AgentModelParameter {
    /**
     * The CLI’s own parameter id, sent back verbatim
     * @type {string}
     * @memberof AgentModelParameter
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentModelParameter
     */
    label: string;
    /**
     * 
     * @type {Array<AgentModelParameterValue>}
     * @memberof AgentModelParameter
     */
    values: Array<AgentModelParameterValue>;
    /**
     * 
     * @type {string}
     * @memberof AgentModelParameter
     */
    current: string | null;
    /**
     * Why this setting cannot be used here; absent when it can. The control is drawn disabled.
     * @type {string}
     * @memberof AgentModelParameter
     */
    unavailableReason?: string;
    /**
     * True when the CLI fixes this value as a conversation's session starts, so it cannot change once a chat holds one
     * @type {boolean}
     * @memberof AgentModelParameter
     */
    fixedPerSession?: boolean;
}
/**
 * 
 * @export
 * @interface AgentModelParameterListing
 */
export interface AgentModelParameterListing {
    /**
     * 
     * @type {Array<AgentModelParameter>}
     * @memberof AgentModelParameterListing
     */
    parameters: Array<AgentModelParameter>;
    /**
     * 
     * @type {string}
     * @memberof AgentModelParameterListing
     */
    unavailableReason: string | null;
}
/**
 * 
 * @export
 * @interface AgentModelParameterValue
 */
export interface AgentModelParameterValue {
    /**
     * Passed verbatim to the CLI as this parameter’s value
     * @type {string}
     * @memberof AgentModelParameterValue
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentModelParameterValue
     */
    label: string;
    /**
     * What picking it does, in the CLI’s own words
     * @type {string}
     * @memberof AgentModelParameterValue
     */
    description?: string;
}
/**
 * 
 * @export
 * @interface AgentOptionSpec
 */
export interface AgentOptionSpec {
    /**
     * 
     * @type {string}
     * @memberof AgentOptionSpec
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentOptionSpec
     */
    label: string;
    /**
     * 
     * @type {string}
     * @memberof AgentOptionSpec
     */
    description: string;
    /**
     * 
     * @type {boolean}
     * @memberof AgentOptionSpec
     */
    defaultValue: boolean;
}
/**
 * 
 * @export
 * @interface AgentOptionsCapability
 */
export interface AgentOptionsCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentOptionsCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {Array<AgentOptionSpec>}
     * @memberof AgentOptionsCapability
     */
    options: Array<AgentOptionSpec>;
}


/**
 * 
 * @export
 * @interface AgentOptionsConfigDto
 */
export interface AgentOptionsConfigDto {
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof AgentOptionsConfigDto
     */
    options: { [key: string]: { [key: string]: boolean; }; };
}
/**
 * 
 * @export
 * @interface AgentOptionsConfigDtoOutput
 */
export interface AgentOptionsConfigDtoOutput {
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof AgentOptionsConfigDtoOutput
     */
    options: { [key: string]: { [key: string]: boolean; }; };
}
/**
 * 
 * @export
 * @interface AgentSession
 */
export interface AgentSession {
    /**
     * The id the CLI resumes by
     * @type {string}
     * @memberof AgentSession
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AgentSession
     */
    cwd: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentSession
     */
    title: string | null;
    /**
     * 
     * @type {number}
     * @memberof AgentSession
     */
    updatedAt: number | null;
    /**
     * 
     * @type {string}
     * @memberof AgentSession
     */
    snippet: string | null;
}
/**
 * 
 * @export
 * @interface AgentSessionListingDto
 */
export interface AgentSessionListingDto {
    /**
     * 
     * @type {Array<AgentSession>}
     * @memberof AgentSessionListingDto
     */
    sessions: Array<AgentSession>;
    /**
     * 
     * @type {string}
     * @memberof AgentSessionListingDto
     */
    unavailableReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof AgentSessionListingDto
     */
    partialReason: string | null;
}
/**
 * 
 * @export
 * @interface AgentSkillDto
 */
export interface AgentSkillDto {
    /**
     * 
     * @type {string}
     * @memberof AgentSkillDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AgentSkillDto
     */
    description: string | null;
    /**
     * A skill directory (SKILL.md) vs a plain command file
     * @type {string}
     * @memberof AgentSkillDto
     */
    kind: AgentSkillDtoKindEnum;
    /**
     * Where it came from — this app itself, a disk scan, or the CLI session
     * @type {string}
     * @memberof AgentSkillDto
     */
    source: AgentSkillDtoSourceEnum;
}


/**
 * @export
 */
export const AgentSkillDtoKindEnum = {
    Skill: 'skill',
    Command: 'command'
} as const;
export type AgentSkillDtoKindEnum = typeof AgentSkillDtoKindEnum[keyof typeof AgentSkillDtoKindEnum];

/**
 * @export
 */
export const AgentSkillDtoSourceEnum = {
    Geniro: 'geniro',
    Project: 'project',
    User: 'user',
    Cli: 'cli'
} as const;
export type AgentSkillDtoSourceEnum = typeof AgentSkillDtoSourceEnum[keyof typeof AgentSkillDtoSourceEnum];

/**
 * 
 * @export
 * @interface AgentStartHold
 */
export interface AgentStartHold {
    /**
     * 
     * @type {string}
     * @memberof AgentStartHold
     */
    kind: AgentStartHoldKindEnum;
    /**
     * 
     * @type {number}
     * @memberof AgentStartHold
     */
    count: number | null;
}


/**
 * @export
 */
export const AgentStartHoldKindEnum = {
    Turn: 'turn',
    Commands: 'commands',
    Monitors: 'monitors',
    SubAgents: 'sub-agents',
    Card: 'card',
    Restart: 'restart'
} as const;
export type AgentStartHoldKindEnum = typeof AgentStartHoldKindEnum[keyof typeof AgentStartHoldKindEnum];

/**
 * 
 * @export
 * @interface AgentSubagentCapability
 */
export interface AgentSubagentCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentSubagentCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentSubagentCapability
     */
    unavailableReason: string | null;
}


/**
 * 
 * @export
 * @interface AgentTerminalCapability
 */
export interface AgentTerminalCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentTerminalCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentTerminalCapability
     */
    unavailableReason: string | null;
}


/**
 * 
 * @export
 * @interface AgentUsageCapability
 */
export interface AgentUsageCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentUsageCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof AgentUsageCapability
     */
    unavailableReason: string | null;
}


/**
 * 
 * @export
 * @interface AgentVocabularyDto
 */
export interface AgentVocabularyDto {
    /**
     * 
     * @type {Array<AgentModel>}
     * @memberof AgentVocabularyDto
     */
    models: Array<AgentModel> | null;
    /**
     * 
     * @type {AgentEffortListing}
     * @memberof AgentVocabularyDto
     */
    efforts: AgentEffortListing | null;
    /**
     * 
     * @type {AgentContextWindowListing}
     * @memberof AgentVocabularyDto
     */
    contextWindows: AgentContextWindowListing | null;
    /**
     * 
     * @type {AgentModelParameterListing}
     * @memberof AgentVocabularyDto
     */
    modelParameters: AgentModelParameterListing | null;
}
/**
 * 
 * @export
 * @interface AgentWithheldCommand
 */
export interface AgentWithheldCommand {
    /**
     * The name after /, as the CLI reports it
     * @type {string}
     * @memberof AgentWithheldCommand
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AgentWithheldCommand
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface AgentWithheldCommandsCapability
 */
export interface AgentWithheldCommandsCapability {
    /**
     * 
     * @type {AgentKind}
     * @memberof AgentWithheldCommandsCapability
     */
    agent: AgentKind;
    /**
     * 
     * @type {Array<AgentWithheldCommand>}
     * @memberof AgentWithheldCommandsCapability
     */
    commands: Array<AgentWithheldCommand>;
}


/**
 * 
 * @export
 * @interface AnalysisJudgeCheckDto
 */
export interface AnalysisJudgeCheckDto {
    /**
     * 
     * @type {string}
     * @memberof AnalysisJudgeCheckDto
     */
    judgeVendor: string | null;
    /**
     * members of the team
     * @type {number}
     * @memberof AnalysisJudgeCheckDto
     */
    members: number;
    /**
     * the members whose own model is the judge’s vendor
     * @type {Array<string>}
     * @memberof AnalysisJudgeCheckDto
     */
    sameVendor: Array<string>;
    /**
     * agents whose every model is another vendor’s
     * @type {Array<AgentKind>}
     * @memberof AnalysisJudgeCheckDto
     */
    alternatives: Array<AgentKind>;
}
/**
 * 
 * @export
 * @interface AnalysisRunsCountDto
 */
export interface AnalysisRunsCountDto {
    /**
     * every run of the team started in the period, archived ones included
     * @type {number}
     * @memberof AnalysisRunsCountDto
     */
    inPeriod: number;
    /**
     * the runs a team analysis over the period would read, at most maxRuns
     * @type {number}
     * @memberof AnalysisRunsCountDto
     */
    analysed: number;
    /**
     * the most runs the count applied, the limit a start would read
     * @type {number}
     * @memberof AnalysisRunsCountDto
     */
    maxRuns: number;
}
/**
 * 
 * @export
 * @interface AnalyzeTeamDto
 */
export interface AnalyzeTeamDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof AnalyzeTeamDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof AnalyzeTeamDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof AnalyzeTeamDto
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof AnalyzeTeamDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    cwd?: string;
    /**
     * The user's focus or extra instructions for this analysis
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    focus?: string;
    /**
     * Images the user attached to the focus, sent with the analysis's first message
     * @type {Array<SendMessageDtoImagesInner>}
     * @memberof AnalyzeTeamDto
     */
    images?: Array<SendMessageDtoImagesInner>;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeTeamDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof AnalyzeTeamDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * The period to read, in days: the team's runs started within it, newest first
     * @type {number}
     * @memberof AnalyzeTeamDto
     */
    days: number;
    /**
     * At most this many of those runs are read, newest first; 100 when absent
     * @type {number}
     * @memberof AnalyzeTeamDto
     */
    maxRuns?: number;
}


/**
 * 
 * @export
 * @interface AnalyzeThreadDto
 */
export interface AnalyzeThreadDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof AnalyzeThreadDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof AnalyzeThreadDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof AnalyzeThreadDto
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof AnalyzeThreadDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    cwd?: string;
    /**
     * The user's focus or extra instructions for this analysis
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    focus?: string;
    /**
     * Images the user attached to the focus, sent with the analysis's first message
     * @type {Array<SendMessageDtoImagesInner>}
     * @memberof AnalyzeThreadDto
     */
    images?: Array<SendMessageDtoImagesInner>;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof AnalyzeThreadDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof AnalyzeThreadDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
}


/**
 * 
 * @export
 * @interface AnswerHeldRunsDto
 */
export interface AnswerHeldRunsDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof AnswerHeldRunsDto
     */
    continueRunIds: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof AnswerHeldRunsDto
     */
    declineRunIds: Array<string>;
}
/**
 * 
 * @export
 * @interface AnswerWithImagesDto
 */
export interface AnswerWithImagesDto {
    /**
     * 
     * @type {string}
     * @memberof AnswerWithImagesDto
     */
    answer: string;
    /**
     * 
     * @type {Array<SendMessageDtoImagesInner>}
     * @memberof AnswerWithImagesDto
     */
    images?: Array<SendMessageDtoImagesInner>;
    /**
     * The same answer as one message with its pictures reads: what the thread keeps when it was not sent
     * @type {string}
     * @memberof AnswerWithImagesDto
     */
    unsentAnswer?: string;
}
/**
 * 
 * @export
 * @interface AppProcessThread
 */
export interface AppProcessThread {
    /**
     * 
     * @type {string}
     * @memberof AppProcessThread
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof AppProcessThread
     */
    title: string | null;
    /**
     * the CLIs this thread is running, one entry per CLI
     * @type {Array<AgentKind>}
     * @memberof AppProcessThread
     */
    agentKinds: Array<AgentKind>;
    /**
     * how many agent processes it keeps — several for a team
     * @type {number}
     * @memberof AppProcessThread
     */
    agents: number;
    /**
     * how many of its processes no agent CLI of it holds — left running detached; counted in `figures`
     * @type {number}
     * @memberof AppProcessThread
     */
    detachedProcesses: number;
    /**
     * 
     * @type {ProcessFigures}
     * @memberof AppProcessThread
     */
    figures: ProcessFigures;
}
/**
 * 
 * @export
 * @interface AppProcessesDto
 */
export interface AppProcessesDto {
    /**
     * 
     * @type {string}
     * @memberof AppProcessesDto
     */
    sampledAt: string;
    /**
     * heaviest first, by resident memory
     * @type {Array<AppProcessThread>}
     * @memberof AppProcessesDto
     */
    threads: Array<AppProcessThread>;
    /**
     * 
     * @type {ProcessFigures}
     * @memberof AppProcessesDto
     */
    geniro: ProcessFigures | null;
    /**
     * 
     * @type {ProcessFigures}
     * @memberof AppProcessesDto
     */
    leftover: ProcessFigures | null;
    /**
     * 
     * @type {ProcessFigures}
     * @memberof AppProcessesDto
     */
    total: ProcessFigures;
    /**
     * 
     * @type {string}
     * @memberof AppProcessesDto
     */
    unavailableReason: string | null;
    /**
     * the agent CLIs kept between turns, by thread, read from the registry — so filled when the process table is not
     * @type {KeptAgents}
     * @memberof AppProcessesDto
     */
    kept: KeptAgents;
}
/**
 * 
 * @export
 * @interface AppSettingsRevisionDto
 */
export interface AppSettingsRevisionDto {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsRevisionDto
     */
    revision: string;
}
/**
 * 
 * @export
 * @interface AppSettingsSnapshotDto
 */
export interface AppSettingsSnapshotDto {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDto
     */
    revision: string;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettings}
     * @memberof AppSettingsSnapshotDto
     */
    settings: AppSettingsSnapshotDtoSettings;
}
/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettings
 */
export interface AppSettingsSnapshotDtoSettings {
    /**
     * 
     * @type {Array<AppSettingsSnapshotDtoSettingsRunConfigsInner>}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    runConfigs: Array<AppSettingsSnapshotDtoSettingsRunConfigsInner>;
    /**
     * 
     * @type {Array<AppSettingsSnapshotDtoSettingsFastActionsInner>}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    fastActions: Array<AppSettingsSnapshotDtoSettingsFastActionsInner>;
    /**
     * 
     * @type {Array<AppSettingsSnapshotDtoSettingsConfigProfilesInner>}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    configProfiles: Array<AppSettingsSnapshotDtoSettingsConfigProfilesInner>;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    customInstructions: string;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsReplyLanguage}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    replyLanguage: AppSettingsSnapshotDtoSettingsReplyLanguage;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    theme: AppSettingsSnapshotDtoSettingsThemeEnum;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    commandCenterInstructions: string;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsMemory}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    memory: AppSettingsSnapshotDtoSettingsMemory;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsKnowledge}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    knowledge: AppSettingsSnapshotDtoSettingsKnowledge;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsLessons}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    lessons: AppSettingsSnapshotDtoSettingsLessons;
    /**
     * 
     * @type {number}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    keptSessionIdleMinutes: number;
    /**
     * 
     * @type {number}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    keptSessionLimit: number | null;
    /**
     * 
     * @type {number}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    agentsAtOnce: number | null;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsSemanticSearch}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    semanticSearch: AppSettingsSnapshotDtoSettingsSemanticSearch;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsCommitAttribution}
     * @memberof AppSettingsSnapshotDtoSettings
     */
    commitAttribution: AppSettingsSnapshotDtoSettingsCommitAttribution;
}


/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsThemeEnum = {
    System: 'system',
    Light: 'light',
    Dark: 'dark'
} as const;
export type AppSettingsSnapshotDtoSettingsThemeEnum = typeof AppSettingsSnapshotDtoSettingsThemeEnum[keyof typeof AppSettingsSnapshotDtoSettingsThemeEnum];

/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsCommitAttribution
 */
export interface AppSettingsSnapshotDtoSettingsCommitAttribution {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsCommitAttribution
     */
    mode: AppSettingsSnapshotDtoSettingsCommitAttributionModeEnum;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsCommitAttribution
     */
    nameTemplate: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsCommitAttribution
     */
    addressTemplate: string;
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsCommitAttribution
     */
    agentTrailer: boolean;
}


/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsCommitAttributionModeEnum = {
    Off: 'off',
    Coauthor: 'coauthor',
    Author: 'author'
} as const;
export type AppSettingsSnapshotDtoSettingsCommitAttributionModeEnum = typeof AppSettingsSnapshotDtoSettingsCommitAttributionModeEnum[keyof typeof AppSettingsSnapshotDtoSettingsCommitAttributionModeEnum];

/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsConfigProfilesInner
 */
export interface AppSettingsSnapshotDtoSettingsConfigProfilesInner {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsConfigProfilesInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsConfigProfilesInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsConfigProfilesInner
     */
    agent: AppSettingsSnapshotDtoSettingsConfigProfilesInnerAgentEnum;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsConfigProfilesInner
     */
    dir: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsConfigProfilesInner
     */
    color: AppSettingsSnapshotDtoSettingsConfigProfilesInnerColorEnum;
}


/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsConfigProfilesInnerAgentEnum = {
    Claude: 'claude',
    CursorAgent: 'cursor-agent',
    Grok: 'grok',
    Codex: 'codex'
} as const;
export type AppSettingsSnapshotDtoSettingsConfigProfilesInnerAgentEnum = typeof AppSettingsSnapshotDtoSettingsConfigProfilesInnerAgentEnum[keyof typeof AppSettingsSnapshotDtoSettingsConfigProfilesInnerAgentEnum];

/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsConfigProfilesInnerColorEnum = {
    Blue: 'blue',
    Purple: 'purple',
    Green: 'green',
    Orange: 'orange',
    Pink: 'pink',
    Indigo: 'indigo',
    Teal: 'teal',
    Red: 'red'
} as const;
export type AppSettingsSnapshotDtoSettingsConfigProfilesInnerColorEnum = typeof AppSettingsSnapshotDtoSettingsConfigProfilesInnerColorEnum[keyof typeof AppSettingsSnapshotDtoSettingsConfigProfilesInnerColorEnum];

/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsFastActionsInner
 */
export interface AppSettingsSnapshotDtoSettingsFastActionsInner {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsFastActionsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsFastActionsInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsFastActionsInner
     */
    description: string;
}
/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsKnowledge
 */
export interface AppSettingsSnapshotDtoSettingsKnowledge {
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsKnowledge
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsKnowledge
     */
    agentWrites: AppSettingsSnapshotDtoSettingsKnowledgeAgentWritesEnum;
}


/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsKnowledgeAgentWritesEnum = {
    Review: 'review',
    Direct: 'direct',
    Off: 'off'
} as const;
export type AppSettingsSnapshotDtoSettingsKnowledgeAgentWritesEnum = typeof AppSettingsSnapshotDtoSettingsKnowledgeAgentWritesEnum[keyof typeof AppSettingsSnapshotDtoSettingsKnowledgeAgentWritesEnum];

/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsLessons
 */
export interface AppSettingsSnapshotDtoSettingsLessons {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsLessons
     */
    mode: AppSettingsSnapshotDtoSettingsLessonsModeEnum;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsLessonsReflector}
     * @memberof AppSettingsSnapshotDtoSettingsLessons
     */
    reflector: AppSettingsSnapshotDtoSettingsLessonsReflector | null;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsLessonsReflector}
     * @memberof AppSettingsSnapshotDtoSettingsLessons
     */
    checker: AppSettingsSnapshotDtoSettingsLessonsReflector | null;
}


/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsLessonsModeEnum = {
    Off: 'off',
    Auto: 'auto'
} as const;
export type AppSettingsSnapshotDtoSettingsLessonsModeEnum = typeof AppSettingsSnapshotDtoSettingsLessonsModeEnum[keyof typeof AppSettingsSnapshotDtoSettingsLessonsModeEnum];

/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsLessonsReflector
 */
export interface AppSettingsSnapshotDtoSettingsLessonsReflector {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsLessonsReflector
     */
    agent: AppSettingsSnapshotDtoSettingsLessonsReflectorAgentEnum;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsLessonsReflector
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsLessonsReflector
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsLessonsReflector
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsLessonsReflector
     */
    contextWindow: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof AppSettingsSnapshotDtoSettingsLessonsReflector
     */
    modelParameters: { [key: string]: string; };
}


/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsLessonsReflectorAgentEnum = {
    Claude: 'claude',
    CursorAgent: 'cursor-agent',
    Grok: 'grok',
    Codex: 'codex'
} as const;
export type AppSettingsSnapshotDtoSettingsLessonsReflectorAgentEnum = typeof AppSettingsSnapshotDtoSettingsLessonsReflectorAgentEnum[keyof typeof AppSettingsSnapshotDtoSettingsLessonsReflectorAgentEnum];

/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsMemory
 */
export interface AppSettingsSnapshotDtoSettingsMemory {
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsMemory
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsMemory
     */
    agentWrites: AppSettingsSnapshotDtoSettingsMemoryAgentWritesEnum;
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsMemory
     */
    nativeMemoryOff: boolean;
}


/**
 * @export
 */
export const AppSettingsSnapshotDtoSettingsMemoryAgentWritesEnum = {
    Active: 'active',
    Pending: 'pending'
} as const;
export type AppSettingsSnapshotDtoSettingsMemoryAgentWritesEnum = typeof AppSettingsSnapshotDtoSettingsMemoryAgentWritesEnum[keyof typeof AppSettingsSnapshotDtoSettingsMemoryAgentWritesEnum];

/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsReplyLanguage
 */
export interface AppSettingsSnapshotDtoSettingsReplyLanguage {
}
/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsRunConfigsInner
 */
export interface AppSettingsSnapshotDtoSettingsRunConfigsInner {
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    branch: string | null;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsRunConfigsInnerTarget}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    target: AppSettingsSnapshotDtoSettingsRunConfigsInnerTarget;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    contextWindow: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    modelParameters: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    approval: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    projectId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof AppSettingsSnapshotDtoSettingsRunConfigsInner
     */
    prompt?: string;
}
/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsRunConfigsInnerTarget
 */
export interface AppSettingsSnapshotDtoSettingsRunConfigsInnerTarget {
}
/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsSemanticSearch
 */
export interface AppSettingsSnapshotDtoSettingsSemanticSearch {
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsSemanticSearch
     */
    enabled: boolean;
    /**
     * 
     * @type {AppSettingsSnapshotDtoSettingsSemanticSearchSources}
     * @memberof AppSettingsSnapshotDtoSettingsSemanticSearch
     */
    sources: AppSettingsSnapshotDtoSettingsSemanticSearchSources;
    /**
     * 
     * @type {number}
     * @memberof AppSettingsSnapshotDtoSettingsSemanticSearch
     */
    chatWindowDays: number | null;
}
/**
 * 
 * @export
 * @interface AppSettingsSnapshotDtoSettingsSemanticSearchSources
 */
export interface AppSettingsSnapshotDtoSettingsSemanticSearchSources {
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsSemanticSearchSources
     */
    memory: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsSemanticSearchSources
     */
    knowledge: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof AppSettingsSnapshotDtoSettingsSemanticSearchSources
     */
    chats: boolean;
}
/**
 * 
 * @export
 * @interface ApplyRecommendationsDto
 */
export interface ApplyRecommendationsDto {
    /**
     * 
     * @type {number}
     * @memberof ApplyRecommendationsDto
     */
    cardSeq: number;
    /**
     * 
     * @type {Array<string>}
     * @memberof ApplyRecommendationsDto
     */
    ids: Array<string>;
    /**
     * The option picked for each applied contradiction, by item id
     * @type {{ [key: string]: string; }}
     * @memberof ApplyRecommendationsDto
     */
    choices?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof ApplyRecommendationsDto
     */
    note?: string;
    /**
     * ID generated once per press and reused for retries
     * @type {string}
     * @memberof ApplyRecommendationsDto
     */
    clientMessageId: string;
}


/**
 * @export
 */
export const ApplyRecommendationsDtoChoicesEnum = {
    A: 'a',
    B: 'b',
    C: 'c',
    D: 'd'
} as const;
export type ApplyRecommendationsDtoChoicesEnum = typeof ApplyRecommendationsDtoChoicesEnum[keyof typeof ApplyRecommendationsDtoChoicesEnum];


/**
 * 
 * @export
 */
export const ApprovalMode = {
    Auto: 'auto',
    Ask: 'ask',
    AcceptEdits: 'acceptEdits',
    AutoReview: 'autoReview'
} as const;
export type ApprovalMode = typeof ApprovalMode[keyof typeof ApprovalMode];

/**
 * 
 * @export
 * @interface ApproveKnowledgeRevisionDto
 */
export interface ApproveKnowledgeRevisionDto {
    /**
     * 
     * @type {string}
     * @memberof ApproveKnowledgeRevisionDto
     */
    place?: string;
}
/**
 * 
 * @export
 * @interface ArchiveAndDeleteKnowledgeDto
 */
export interface ArchiveAndDeleteKnowledgeDto {
    /**
     * 
     * @type {number}
     * @memberof ArchiveAndDeleteKnowledgeDto
     */
    rev: number;
    /**
     * 
     * @type {string}
     * @memberof ArchiveAndDeleteKnowledgeDto
     */
    place: string;
    /**
     * 
     * @type {string}
     * @memberof ArchiveAndDeleteKnowledgeDto
     */
    handle: string;
    /**
     * 
     * @type {boolean}
     * @memberof ArchiveAndDeleteKnowledgeDto
     */
    indexed: boolean;
}
/**
 * 
 * @export
 * @interface ArtifactAnswersDto
 */
export interface ArtifactAnswersDto {
    /**
     * each answer by the name the page saved it under
     * @type {{ [key: string]: any; }}
     * @memberof ArtifactAnswersDto
     */
    values: { [key: string]: any; };
    /**
     * 
     * @type {string}
     * @memberof ArtifactAnswersDto
     */
    updatedAt: string | null;
}

/**
 * 
 * @export
 */
export const ArtifactKind = {
    Plan: 'plan',
    Report: 'report',
    Acceptance: 'acceptance',
    Review: 'review',
    Comparison: 'comparison',
    Prototype: 'prototype',
    Other: 'other'
} as const;
export type ArtifactKind = typeof ArtifactKind[keyof typeof ArtifactKind];


/**
 * 
 * @export
 */
export const AskAction = {
    Check: 'check',
    Merge: 'merge',
    Approve: 'approve'
} as const;
export type AskAction = typeof AskAction[keyof typeof AskAction];

/**
 * 
 * @export
 * @interface AskedOfChatDto
 */
export interface AskedOfChatDto {
    /**
     * The same id asked again is answered, not done again
     * @type {string}
     * @memberof AskedOfChatDto
     */
    id: string;
    /**
     * 
     * @type {AskedOfChatDtoAsk}
     * @memberof AskedOfChatDto
     */
    ask: AskedOfChatDtoAsk;
}
/**
 * @type AskedOfChatDtoAsk
 * 
 * @export
 */
export type AskedOfChatDtoAsk = AskedOfChatDtoAskOneOf | AskedOfChatDtoAskOneOf1 | AskedOfChatDtoAskOneOf10 | AskedOfChatDtoAskOneOf11 | AskedOfChatDtoAskOneOf12 | AskedOfChatDtoAskOneOf13 | AskedOfChatDtoAskOneOf14 | AskedOfChatDtoAskOneOf15 | AskedOfChatDtoAskOneOf16 | AskedOfChatDtoAskOneOf17 | AskedOfChatDtoAskOneOf18 | AskedOfChatDtoAskOneOf19 | AskedOfChatDtoAskOneOf2 | AskedOfChatDtoAskOneOf3 | AskedOfChatDtoAskOneOf4 | AskedOfChatDtoAskOneOf5 | AskedOfChatDtoAskOneOf6 | AskedOfChatDtoAskOneOf7 | AskedOfChatDtoAskOneOf8 | AskedOfChatDtoAskOneOf9;
/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf
 */
export interface AskedOfChatDtoAskOneOf {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf
     */
    kind: AskedOfChatDtoAskOneOfKindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf
     */
    messageId: string;
    /**
     * 
     * @type {boolean}
     * @memberof AskedOfChatDtoAskOneOf
     */
    byPerson: boolean;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOfKindEnum = {
    Message: 'message'
} as const;
export type AskedOfChatDtoAskOneOfKindEnum = typeof AskedOfChatDtoAskOneOfKindEnum[keyof typeof AskedOfChatDtoAskOneOfKindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf1
 */
export interface AskedOfChatDtoAskOneOf1 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf1
     */
    kind: AskedOfChatDtoAskOneOf1KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf1
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf1
     */
    messageId: string;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf1KindEnum = {
    ProgramSend: 'programSend'
} as const;
export type AskedOfChatDtoAskOneOf1KindEnum = typeof AskedOfChatDtoAskOneOf1KindEnum[keyof typeof AskedOfChatDtoAskOneOf1KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf10
 */
export interface AskedOfChatDtoAskOneOf10 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf10
     */
    kind: AskedOfChatDtoAskOneOf10KindEnum;
    /**
     * 
     * @type {number}
     * @memberof AskedOfChatDtoAskOneOf10
     */
    seq: number;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf10KindEnum = {
    LowerFlag: 'lowerFlag'
} as const;
export type AskedOfChatDtoAskOneOf10KindEnum = typeof AskedOfChatDtoAskOneOf10KindEnum[keyof typeof AskedOfChatDtoAskOneOf10KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf11
 */
export interface AskedOfChatDtoAskOneOf11 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf11
     */
    kind: AskedOfChatDtoAskOneOf11KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf11
     */
    message: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf11
     */
    action: AskedOfChatDtoAskOneOf11ActionEnum;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf11KindEnum = {
    RaiseFlag: 'raiseFlag'
} as const;
export type AskedOfChatDtoAskOneOf11KindEnum = typeof AskedOfChatDtoAskOneOf11KindEnum[keyof typeof AskedOfChatDtoAskOneOf11KindEnum];

/**
 * @export
 */
export const AskedOfChatDtoAskOneOf11ActionEnum = {
    Approve: 'approve',
    Check: 'check'
} as const;
export type AskedOfChatDtoAskOneOf11ActionEnum = typeof AskedOfChatDtoAskOneOf11ActionEnum[keyof typeof AskedOfChatDtoAskOneOf11ActionEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf12
 */
export interface AskedOfChatDtoAskOneOf12 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf12
     */
    kind: AskedOfChatDtoAskOneOf12KindEnum;
    /**
     * 
     * @type {AskedOfChatDtoAskOneOf12Wake}
     * @memberof AskedOfChatDtoAskOneOf12
     */
    wake: AskedOfChatDtoAskOneOf12Wake;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf12KindEnum = {
    Wake: 'wake'
} as const;
export type AskedOfChatDtoAskOneOf12KindEnum = typeof AskedOfChatDtoAskOneOf12KindEnum[keyof typeof AskedOfChatDtoAskOneOf12KindEnum];

/**
 * A `HostWake`: what Geniro did for its agent there
 * @export
 * @interface AskedOfChatDtoAskOneOf12Wake
 */
export interface AskedOfChatDtoAskOneOf12Wake {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf12Wake
     */
    key: string;
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof AskedOfChatDtoAskOneOf12Wake
     */
    owner: { [key: string]: any; };
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf12Wake
     */
    prompt: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf12Wake
     */
    note: string | null;
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof AskedOfChatDtoAskOneOf12Wake
     */
    row: { [key: string]: any; };
}
/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf13
 */
export interface AskedOfChatDtoAskOneOf13 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf13
     */
    kind: AskedOfChatDtoAskOneOf13KindEnum;
    /**
     * 
     * @type {AskedOfChatDtoAskOneOf13Row}
     * @memberof AskedOfChatDtoAskOneOf13
     */
    row: AskedOfChatDtoAskOneOf13Row;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf13KindEnum = {
    LessonRow: 'lessonRow'
} as const;
export type AskedOfChatDtoAskOneOf13KindEnum = typeof AskedOfChatDtoAskOneOf13KindEnum[keyof typeof AskedOfChatDtoAskOneOf13KindEnum];

/**
 * What reflecting on the chat came to, as its row holds it
 * @export
 * @interface AskedOfChatDtoAskOneOf13Row
 */
export interface AskedOfChatDtoAskOneOf13Row {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf13Row
     */
    kind: AskedOfChatDtoAskOneOf13RowKindEnum;
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof AskedOfChatDtoAskOneOf13Row
     */
    payload: { [key: string]: any; };
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf13RowKindEnum = {
    Lessons: 'lessons',
    LessonOutcome: 'lesson_outcome'
} as const;
export type AskedOfChatDtoAskOneOf13RowKindEnum = typeof AskedOfChatDtoAskOneOf13RowKindEnum[keyof typeof AskedOfChatDtoAskOneOf13RowKindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf14
 */
export interface AskedOfChatDtoAskOneOf14 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf14
     */
    kind: AskedOfChatDtoAskOneOf14KindEnum;
    /**
     * 
     * @type {boolean}
     * @memberof AskedOfChatDtoAskOneOf14
     */
    proceed: boolean;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf14KindEnum = {
    Held: 'held'
} as const;
export type AskedOfChatDtoAskOneOf14KindEnum = typeof AskedOfChatDtoAskOneOf14KindEnum[keyof typeof AskedOfChatDtoAskOneOf14KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf15
 */
export interface AskedOfChatDtoAskOneOf15 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf15
     */
    kind: AskedOfChatDtoAskOneOf15KindEnum;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf15KindEnum = {
    FinishWork: 'finishWork'
} as const;
export type AskedOfChatDtoAskOneOf15KindEnum = typeof AskedOfChatDtoAskOneOf15KindEnum[keyof typeof AskedOfChatDtoAskOneOf15KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf16
 */
export interface AskedOfChatDtoAskOneOf16 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    kind: AskedOfChatDtoAskOneOf16KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    request: string;
    /**
     * 
     * @type {boolean}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    allow: boolean;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    answer?: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    optionId?: string;
    /**
     * 
     * @type {Array<AskedOfChatDtoAskOneOf16ImagesInner>}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    images?: Array<AskedOfChatDtoAskOneOf16ImagesInner>;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    unsentAnswer?: string;
    /**
     * What the user said to the manager that passes this on
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    userWords?: string;
    /**
     * No answer: the user let the agent go on without them
     * @type {boolean}
     * @memberof AskedOfChatDtoAskOneOf16
     */
    returned?: AskedOfChatDtoAskOneOf16ReturnedEnum;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf16KindEnum = {
    AnswerCard: 'answerCard'
} as const;
export type AskedOfChatDtoAskOneOf16KindEnum = typeof AskedOfChatDtoAskOneOf16KindEnum[keyof typeof AskedOfChatDtoAskOneOf16KindEnum];

/**
 * @export
 */
export const AskedOfChatDtoAskOneOf16ReturnedEnum = {
    True: true
} as const;
export type AskedOfChatDtoAskOneOf16ReturnedEnum = typeof AskedOfChatDtoAskOneOf16ReturnedEnum[keyof typeof AskedOfChatDtoAskOneOf16ReturnedEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf16ImagesInner
 */
export interface AskedOfChatDtoAskOneOf16ImagesInner {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16ImagesInner
     */
    mediaType: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf16ImagesInner
     */
    data: string;
}
/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf17
 */
export interface AskedOfChatDtoAskOneOf17 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf17
     */
    kind: AskedOfChatDtoAskOneOf17KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf17
     */
    text: string | null;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf17KindEnum = {
    TaskInstructions: 'taskInstructions'
} as const;
export type AskedOfChatDtoAskOneOf17KindEnum = typeof AskedOfChatDtoAskOneOf17KindEnum[keyof typeof AskedOfChatDtoAskOneOf17KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf18
 */
export interface AskedOfChatDtoAskOneOf18 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf18
     */
    kind: AskedOfChatDtoAskOneOf18KindEnum;
    /**
     * 
     * @type {AskedOfChatDtoAskOneOf18Settings}
     * @memberof AskedOfChatDtoAskOneOf18
     */
    settings: AskedOfChatDtoAskOneOf18Settings;
    /**
     * Whether every member of a team chat works without asking
     * @type {boolean}
     * @memberof AskedOfChatDtoAskOneOf18
     */
    membersInAuto: boolean;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf18KindEnum = {
    CardSettings: 'cardSettings'
} as const;
export type AskedOfChatDtoAskOneOf18KindEnum = typeof AskedOfChatDtoAskOneOf18KindEnum[keyof typeof AskedOfChatDtoAskOneOf18KindEnum];

/**
 * What the card says its bare CLI runs with
 * @export
 * @interface AskedOfChatDtoAskOneOf18Settings
 */
export interface AskedOfChatDtoAskOneOf18Settings {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf18Settings
     */
    approval?: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf18Settings
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf18Settings
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf18Settings
     */
    contextWindow?: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof AskedOfChatDtoAskOneOf18Settings
     */
    modelParameters?: { [key: string]: string; };
}
/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf19
 */
export interface AskedOfChatDtoAskOneOf19 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf19
     */
    kind: AskedOfChatDtoAskOneOf19KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf19
     */
    label: string;
    /**
     * The brief of the card, joined into a running turn
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf19
     */
    text: string;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf19KindEnum = {
    TaskBrief: 'taskBrief'
} as const;
export type AskedOfChatDtoAskOneOf19KindEnum = typeof AskedOfChatDtoAskOneOf19KindEnum[keyof typeof AskedOfChatDtoAskOneOf19KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf2
 */
export interface AskedOfChatDtoAskOneOf2 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf2
     */
    kind: AskedOfChatDtoAskOneOf2KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf2
     */
    question: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf2
     */
    answer?: string;
    /**
     * 
     * @type {boolean}
     * @memberof AskedOfChatDtoAskOneOf2
     */
    allow?: boolean;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf2KindEnum = {
    ProgramAnswer: 'programAnswer'
} as const;
export type AskedOfChatDtoAskOneOf2KindEnum = typeof AskedOfChatDtoAskOneOf2KindEnum[keyof typeof AskedOfChatDtoAskOneOf2KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf3
 */
export interface AskedOfChatDtoAskOneOf3 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf3
     */
    kind: AskedOfChatDtoAskOneOf3KindEnum;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf3KindEnum = {
    ProgramStop: 'programStop'
} as const;
export type AskedOfChatDtoAskOneOf3KindEnum = typeof AskedOfChatDtoAskOneOf3KindEnum[keyof typeof AskedOfChatDtoAskOneOf3KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf4
 */
export interface AskedOfChatDtoAskOneOf4 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4
     */
    kind: AskedOfChatDtoAskOneOf4KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4
     */
    text: string;
    /**
     * 
     * @type {AskedOfChatDtoAskOneOf4Sender}
     * @memberof AskedOfChatDtoAskOneOf4
     */
    sender: AskedOfChatDtoAskOneOf4Sender;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4
     */
    replyCreditUntil: string | null;
    /**
     * 
     * @type {AskedOfChatDtoAskOneOf4Permission}
     * @memberof AskedOfChatDtoAskOneOf4
     */
    permission?: AskedOfChatDtoAskOneOf4Permission;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf4KindEnum = {
    ThreadMessage: 'threadMessage'
} as const;
export type AskedOfChatDtoAskOneOf4KindEnum = typeof AskedOfChatDtoAskOneOf4KindEnum[keyof typeof AskedOfChatDtoAskOneOf4KindEnum];

/**
 * What the user let the thread do without them
 * @export
 * @interface AskedOfChatDtoAskOneOf4Permission
 */
export interface AskedOfChatDtoAskOneOf4Permission {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Permission
     */
    from?: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Permission
     */
    words: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Permission
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Permission
     */
    givenAt: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Permission
     */
    until: string;
}
/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf4Sender
 */
export interface AskedOfChatDtoAskOneOf4Sender {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    target: AskedOfChatDtoAskOneOf4SenderTargetEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    conversationId: string | null;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    caller: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    member: string | null;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    title: string;
    /**
     * 
     * @type {boolean}
     * @memberof AskedOfChatDtoAskOneOf4Sender
     */
    forUser: boolean;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf4SenderTargetEnum = {
    Chat: 'chat',
    Team: 'team'
} as const;
export type AskedOfChatDtoAskOneOf4SenderTargetEnum = typeof AskedOfChatDtoAskOneOf4SenderTargetEnum[keyof typeof AskedOfChatDtoAskOneOf4SenderTargetEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf5
 */
export interface AskedOfChatDtoAskOneOf5 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf5
     */
    kind: AskedOfChatDtoAskOneOf5KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf5
     */
    managerRunId: string;
    /**
     * 
     * @type {AskedOfChatDtoAskOneOf5Permission}
     * @memberof AskedOfChatDtoAskOneOf5
     */
    permission: AskedOfChatDtoAskOneOf5Permission;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf5KindEnum = {
    PermissionEnded: 'permissionEnded'
} as const;
export type AskedOfChatDtoAskOneOf5KindEnum = typeof AskedOfChatDtoAskOneOf5KindEnum[keyof typeof AskedOfChatDtoAskOneOf5KindEnum];

/**
 * It and what its giver allowed the thread before it are over
 * @export
 * @interface AskedOfChatDtoAskOneOf5Permission
 */
export interface AskedOfChatDtoAskOneOf5Permission {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf5Permission
     */
    from?: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf5Permission
     */
    words: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf5Permission
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf5Permission
     */
    givenAt: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf5Permission
     */
    until: string;
}
/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf6
 */
export interface AskedOfChatDtoAskOneOf6 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf6
     */
    kind: AskedOfChatDtoAskOneOf6KindEnum;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf6
     */
    managerRunId: string;
    /**
     * 
     * @type {AskedOfChatDtoAskOneOf6Permission}
     * @memberof AskedOfChatDtoAskOneOf6
     */
    permission: AskedOfChatDtoAskOneOf6Permission;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf6KindEnum = {
    PermissionHeld: 'permissionHeld'
} as const;
export type AskedOfChatDtoAskOneOf6KindEnum = typeof AskedOfChatDtoAskOneOf6KindEnum[keyof typeof AskedOfChatDtoAskOneOf6KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf6Permission
 */
export interface AskedOfChatDtoAskOneOf6Permission {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf6Permission
     */
    from?: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf6Permission
     */
    words: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf6Permission
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf6Permission
     */
    givenAt: string;
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf6Permission
     */
    until: string;
}
/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf7
 */
export interface AskedOfChatDtoAskOneOf7 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf7
     */
    kind: AskedOfChatDtoAskOneOf7KindEnum;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf7KindEnum = {
    QuestionReturns: 'questionReturns'
} as const;
export type AskedOfChatDtoAskOneOf7KindEnum = typeof AskedOfChatDtoAskOneOf7KindEnum[keyof typeof AskedOfChatDtoAskOneOf7KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf8
 */
export interface AskedOfChatDtoAskOneOf8 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf8
     */
    kind: AskedOfChatDtoAskOneOf8KindEnum;
    /**
     * A `SavedAgentWire`, as it stands where the user picked it
     * @type {{ [key: string]: any; }}
     * @memberof AskedOfChatDtoAskOneOf8
     */
    agent: { [key: string]: any; };
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf8KindEnum = {
    AddAgent: 'addAgent'
} as const;
export type AskedOfChatDtoAskOneOf8KindEnum = typeof AskedOfChatDtoAskOneOf8KindEnum[keyof typeof AskedOfChatDtoAskOneOf8KindEnum];

/**
 * 
 * @export
 * @interface AskedOfChatDtoAskOneOf9
 */
export interface AskedOfChatDtoAskOneOf9 {
    /**
     * 
     * @type {string}
     * @memberof AskedOfChatDtoAskOneOf9
     */
    kind: AskedOfChatDtoAskOneOf9KindEnum;
}


/**
 * @export
 */
export const AskedOfChatDtoAskOneOf9KindEnum = {
    ArchiveIdle: 'archiveIdle'
} as const;
export type AskedOfChatDtoAskOneOf9KindEnum = typeof AskedOfChatDtoAskOneOf9KindEnum[keyof typeof AskedOfChatDtoAskOneOf9KindEnum];

/**
 * 
 * @export
 * @interface AttachTaskFileDto
 */
export interface AttachTaskFileDto {
    /**
     * An absolute path on this machine
     * @type {string}
     * @memberof AttachTaskFileDto
     */
    path: string;
}
/**
 * 
 * @export
 * @interface AttachmentDataDto
 */
export interface AttachmentDataDto {
    /**
     * 
     * @type {string}
     * @memberof AttachmentDataDto
     */
    id: string;
    /**
     * 
     * @type {AttachmentMediaType}
     * @memberof AttachmentDataDto
     */
    mediaType: AttachmentMediaType;
    /**
     * base64-encoded image bytes
     * @type {string}
     * @memberof AttachmentDataDto
     */
    data: string;
}



/**
 * 
 * @export
 */
export const AttachmentMediaType = {
    ImagePng: 'image/png',
    ImageJpeg: 'image/jpeg',
    ImageGif: 'image/gif',
    ImageWebp: 'image/webp'
} as const;
export type AttachmentMediaType = typeof AttachmentMediaType[keyof typeof AttachmentMediaType];

/**
 * 
 * @export
 * @interface BackgroundAccount
 */
export interface BackgroundAccount {
    /**
     * 
     * @type {AgentKind}
     * @memberof BackgroundAccount
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof BackgroundAccount
     */
    configDir: string | null;
}


/**
 * 
 * @export
 * @interface BackgroundAllowance
 */
export interface BackgroundAllowance {
    /**
     * 
     * @type {BackgroundAccount}
     * @memberof BackgroundAllowance
     */
    account: BackgroundAccount;
    /**
     * 
     * @type {boolean}
     * @memberof BackgroundAllowance
     */
    signedOut: boolean;
    /**
     * 
     * @type {number}
     * @memberof BackgroundAllowance
     */
    usedPercent: number | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundAllowance
     */
    window: BackgroundAllowanceWindowEnum | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundAllowance
     */
    resetsAt: string | null;
}


/**
 * @export
 */
export const BackgroundAllowanceWindowEnum = {
    Session: 'session',
    Weekly: 'weekly'
} as const;
export type BackgroundAllowanceWindowEnum = typeof BackgroundAllowanceWindowEnum[keyof typeof BackgroundAllowanceWindowEnum];

/**
 * 
 * @export
 * @interface BackgroundAllowancesDto
 */
export interface BackgroundAllowancesDto {
    /**
     * One an account, in the order asked
     * @type {Array<BackgroundAllowance>}
     * @memberof BackgroundAllowancesDto
     */
    allowances: Array<BackgroundAllowance>;
}
/**
 * 
 * @export
 * @interface BackgroundAllowancesQueryDto
 */
export interface BackgroundAllowancesQueryDto {
    /**
     * 
     * @type {Array<BackgroundAccount>}
     * @memberof BackgroundAllowancesQueryDto
     */
    accounts: Array<BackgroundAccount>;
    /**
     * 
     * @type {string}
     * @memberof BackgroundAllowancesQueryDto
     */
    model: string | null;
}
/**
 * 
 * @export
 * @interface BackgroundHold
 */
export interface BackgroundHold {
    /**
     * 
     * @type {BackgroundAccount}
     * @memberof BackgroundHold
     */
    account: BackgroundAccount;
    /**
     * 
     * @type {string}
     * @memberof BackgroundHold
     */
    cause: BackgroundHoldCauseEnum;
    /**
     * 
     * @type {string}
     * @memberof BackgroundHold
     */
    window: BackgroundHoldWindowEnum | null;
    /**
     * 
     * @type {number}
     * @memberof BackgroundHold
     */
    usedPercent: number | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundHold
     */
    resetsAt: string | null;
}


/**
 * @export
 */
export const BackgroundHoldCauseEnum = {
    Limit: 'limit',
    NearLimit: 'near_limit',
    SignedOut: 'signed_out'
} as const;
export type BackgroundHoldCauseEnum = typeof BackgroundHoldCauseEnum[keyof typeof BackgroundHoldCauseEnum];

/**
 * @export
 */
export const BackgroundHoldWindowEnum = {
    Session: 'session',
    Weekly: 'weekly'
} as const;
export type BackgroundHoldWindowEnum = typeof BackgroundHoldWindowEnum[keyof typeof BackgroundHoldWindowEnum];

/**
 * 
 * @export
 * @interface BackgroundHoldGroup
 */
export interface BackgroundHoldGroup {
    /**
     * 
     * @type {BackgroundHold}
     * @memberof BackgroundHoldGroup
     */
    hold: BackgroundHold;
    /**
     * The active jobs that wait for it
     * @type {Array<string>}
     * @memberof BackgroundHoldGroup
     */
    jobIds: Array<string>;
    /**
     * Suggested replies stand still for it too
     * @type {boolean}
     * @memberof BackgroundHoldGroup
     */
    suggestedReplies: boolean;
    /**
     * The user put this account in the place of another one
     * @type {boolean}
     * @memberof BackgroundHoldGroup
     */
    standsIn: boolean;
}
/**
 * 
 * @export
 * @interface BackgroundJob
 */
export interface BackgroundJob {
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    kind: BackgroundJobKindEnum;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    status: BackgroundJobStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    phase: string | null;
    /**
     * Which part of the job runs, waits or failed
     * @type {string}
     * @memberof BackgroundJob
     */
    step: BackgroundJobStepEnum;
    /**
     * 
     * @type {BackgroundAccount}
     * @memberof BackgroundJob
     */
    account: BackgroundAccount | null;
    /**
     * 
     * @type {BackgroundHold}
     * @memberof BackgroundJob
     */
    wait: BackgroundHold | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    startedAt: string;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    endedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    model: string | null;
    /**
     * 
     * @type {number}
     * @memberof BackgroundJob
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof BackgroundJob
     */
    durationMs: number | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJob
     */
    error: string | null;
    /**
     * 
     * @type {BackgroundJobLessons}
     * @memberof BackgroundJob
     */
    lessons: BackgroundJobLessons | null;
}


/**
 * @export
 */
export const BackgroundJobKindEnum = {
    Lessons: 'lessons'
} as const;
export type BackgroundJobKindEnum = typeof BackgroundJobKindEnum[keyof typeof BackgroundJobKindEnum];

/**
 * @export
 */
export const BackgroundJobStatusEnum = {
    Queued: 'queued',
    Running: 'running',
    Done: 'done',
    Failed: 'failed'
} as const;
export type BackgroundJobStatusEnum = typeof BackgroundJobStatusEnum[keyof typeof BackgroundJobStatusEnum];

/**
 * @export
 */
export const BackgroundJobStepEnum = {
    Read: 'read',
    Check: 'check'
} as const;
export type BackgroundJobStepEnum = typeof BackgroundJobStepEnum[keyof typeof BackgroundJobStepEnum];

/**
 * 
 * @export
 * @interface BackgroundJobLessons
 */
export interface BackgroundJobLessons {
    /**
     * Lessons saved into memory, active and found by agents
     * @type {number}
     * @memberof BackgroundJobLessons
     */
    saved: number;
    /**
     * Lessons that wait for the user: proposed, a failed check, or saved into memory pending review
     * @type {number}
     * @memberof BackgroundJobLessons
     */
    waiting: number;
    /**
     * Lessons the check dropped or that memory already held
     * @type {number}
     * @memberof BackgroundJobLessons
     */
    dropped: number;
    /**
     * Lessons the user rejected or took back, or that failed to save
     * @type {number}
     * @memberof BackgroundJobLessons
     */
    notSaved: number;
}
/**
 * 
 * @export
 * @interface BackgroundJobListDto
 */
export interface BackgroundJobListDto {
    /**
     * Every queued and running job, running first
     * @type {Array<BackgroundJob>}
     * @memberof BackgroundJobListDto
     */
    active: Array<BackgroundJob>;
    /**
     * One page of finished jobs, newest first
     * @type {Array<BackgroundJob>}
     * @memberof BackgroundJobListDto
     */
    finished: Array<BackgroundJob>;
    /**
     * Every job that failed for good in the last day, newest first
     * @type {Array<BackgroundJob>}
     * @memberof BackgroundJobListDto
     */
    failed: Array<BackgroundJob>;
    /**
     * Accounts that stop requests, one entry an account
     * @type {Array<BackgroundHoldGroup>}
     * @memberof BackgroundJobListDto
     */
    holds: Array<BackgroundHoldGroup>;
    /**
     * 
     * @type {Array<BackgroundStandIn>}
     * @memberof BackgroundJobListDto
     */
    standIns: Array<BackgroundStandIn>;
    /**
     * 
     * @type {string}
     * @memberof BackgroundJobListDto
     */
    nextBefore: string | null;
    /**
     * How many jobs are queued or running, those waiting for an account left out
     * @type {number}
     * @memberof BackgroundJobListDto
     */
    running: number;
}
/**
 * 
 * @export
 * @interface BackgroundJobsRunDto
 */
export interface BackgroundJobsRunDto {
    /**
     * 
     * @type {number}
     * @memberof BackgroundJobsRunDto
     */
    queued: number;
    /**
     * Jobs that already run, finished or are gone
     * @type {number}
     * @memberof BackgroundJobsRunDto
     */
    skipped: number;
}
/**
 * 
 * @export
 * @interface BackgroundModelChoice
 */
export interface BackgroundModelChoice {
    /**
     * 
     * @type {AgentKind}
     * @memberof BackgroundModelChoice
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof BackgroundModelChoice
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundModelChoice
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof BackgroundModelChoice
     */
    contextWindow: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof BackgroundModelChoice
     */
    modelParameters: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof BackgroundModelChoice
     */
    configDir: string | null;
}


/**
 * 
 * @export
 * @interface BackgroundStandIn
 */
export interface BackgroundStandIn {
    /**
     * The account it stands in for
     * @type {BackgroundAccount}
     * @memberof BackgroundStandIn
     */
    account: BackgroundAccount;
    /**
     * 
     * @type {BackgroundModelChoice}
     * @memberof BackgroundStandIn
     */
    choice: BackgroundModelChoice;
    /**
     * 
     * @type {string}
     * @memberof BackgroundStandIn
     */
    until: string | null;
}
/**
 * 
 * @export
 * @interface BeginChatSignInDto
 */
export interface BeginChatSignInDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof BeginChatSignInDto
     */
    agent: AgentKind;
}


/**
 * 
 * @export
 * @interface BlockedTask
 */
export interface BlockedTask {
    /**
     * 
     * @type {string}
     * @memberof BlockedTask
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof BlockedTask
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof BlockedTask
     */
    identifier: string | null;
    /**
     * Why this card cannot start, in words a user can act on
     * @type {string}
     * @memberof BlockedTask
     */
    reason: string;
    /**
     * Technical text behind the reason, shown only on a Details press: for an overlay, the file to fix and the parser’s first line
     * @type {string}
     * @memberof BlockedTask
     */
    detail?: string;
    /**
     * Where the answer lies: the run settings (run-target, missing-team), a Run press on the card itself (stopped, attached, worktree), the project's overlay file the detail names (overlay), the cards it is blocked by reaching done (dependency), the checkout it works in getting free of other threads and uncommitted changes (checkout), what the daemon named when it refused the start (start), or the server it works on answering or being updated (machine), which `reason` names
     * @type {BlockedTaskKind}
     * @memberof BlockedTask
     */
    kind: BlockedTaskKind;
    /**
     * 
     * @type {number}
     * @memberof BlockedTask
     */
    retryInMs: number | null;
}



/**
 * 
 * @export
 */
export const BlockedTaskKind = {
    RunTarget: 'run-target',
    MissingTeam: 'missing-team',
    Stopped: 'stopped',
    Attached: 'attached',
    Worktree: 'worktree',
    Overlay: 'overlay',
    Dependency: 'dependency',
    Checkout: 'checkout',
    Start: 'start',
    Machine: 'machine'
} as const;
export type BlockedTaskKind = typeof BlockedTaskKind[keyof typeof BlockedTaskKind];

/**
 * 
 * @export
 * @interface BroughtCode
 */
export interface BroughtCode {
    /**
     * 
     * @type {string}
     * @memberof BroughtCode
     */
    branch: string | null;
    /**
     * Files written, changed or removed in the folder
     * @type {number}
     * @memberof BroughtCode
     */
    files: number;
    /**
     * Paths left as they are here or that could not come
     * @type {Array<string>}
     * @memberof BroughtCode
     */
    left: Array<string>;
    /**
     * 
     * @type {number}
     * @memberof BroughtCode
     */
    leftCount: number;
    /**
     * 
     * @type {boolean}
     * @memberof BroughtCode
     */
    nothingNew: boolean;
    /**
     * git here is too old to put it into the folder
     * @type {boolean}
     * @memberof BroughtCode
     */
    branchOnly: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof BroughtCode
     */
    canUndo: boolean;
    /**
     * 
     * @type {string}
     * @memberof BroughtCode
     */
    originals: string | null;
    /**
     * It was taken out of the folder again
     * @type {boolean}
     * @memberof BroughtCode
     */
    undone: boolean;
    /**
     * 
     * @type {string}
     * @memberof BroughtCode
     */
    at: string;
}
/**
 * 
 * @export
 * @interface CallActivity
 */
export interface CallActivity {
    /**
     * queued: no turn has started; working: a turn runs; waiting: nothing of it runs until what waitsFor names arrives; stalled: its turn is open and has produced nothing for too long
     * @type {string}
     * @memberof CallActivity
     */
    state: CallActivityStateEnum;
    /**
     * when that state began, ISO; for stalled, the last output
     * @type {string}
     * @memberof CallActivity
     */
    since: string;
    /**
     * 
     * @type {string}
     * @memberof CallActivity
     */
    doing: string | null;
    /**
     * 
     * @type {Array<CallWait>}
     * @memberof CallActivity
     */
    waitsFor: Array<CallWait>;
    /**
     * 
     * @type {string}
     * @memberof CallActivity
     */
    lastOutputAt: string | null;
}


/**
 * @export
 */
export const CallActivityStateEnum = {
    Queued: 'queued',
    Working: 'working',
    Waiting: 'waiting',
    Stalled: 'stalled'
} as const;
export type CallActivityStateEnum = typeof CallActivityStateEnum[keyof typeof CallActivityStateEnum];

/**
 * 
 * @export
 * @interface CallClock
 */
export interface CallClock {
    /**
     * 
     * @type {number}
     * @memberof CallClock
     */
    closedMs: number;
    /**
     * 
     * @type {Array<ActiveSpan>}
     * @memberof CallClock
     */
    spans: Array<ActiveSpan>;
    /**
     * 
     * @type {number}
     * @memberof CallClock
     */
    runningSince: number | null;
    /**
     * 
     * @type {number}
     * @memberof CallClock
     */
    activeSince: number | null;
    /**
     * 
     * @type {number}
     * @memberof CallClock
     */
    parkedMs: number;
    /**
     * 
     * @type {number}
     * @memberof CallClock
     */
    parkedSince: number | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof CallClock
     */
    openCards: Array<string>;
    /**
     * 
     * @type {number}
     * @memberof CallClock
     */
    throughSeq: number;
}
/**
 * 
 * @export
 * @interface CallContextReading
 */
export interface CallContextReading {
    /**
     * 
     * @type {string}
     * @memberof CallContextReading
     */
    callId: string;
    /**
     * 
     * @type {number}
     * @memberof CallContextReading
     */
    contextTokens: number | null;
    /**
     * Whether contextTokens is geniro's stand-in for an occupancy the CLI did not state; false when the CLI stated it
     * @type {boolean}
     * @memberof CallContextReading
     */
    contextEstimated: boolean;
    /**
     * 
     * @type {number}
     * @memberof CallContextReading
     */
    contextWindowTokens: number | null;
    /**
     * 
     * @type {CallStartReading}
     * @memberof CallContextReading
     */
    start: CallStartReading | null;
}
/**
 * 
 * @export
 * @interface CallFigures
 */
export interface CallFigures {
    /**
     * 
     * @type {string}
     * @memberof CallFigures
     */
    callId: string;
    /**
     * 
     * @type {ChatTotals}
     * @memberof CallFigures
     */
    totals: ChatTotals;
    /**
     * 
     * @type {CallClock}
     * @memberof CallFigures
     */
    clock: CallClock | null;
    /**
     * The tools the node itself called inside this call, its CLI sub-agents' excluded, counted from the transcript as of toolCallsThroughSeq
     * @type {number}
     * @memberof CallFigures
     */
    toolCalls: number;
    /**
     * 
     * @type {number}
     * @memberof CallFigures
     */
    toolCallsThroughSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof CallFigures
     */
    promptCacheExpiresAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof CallFigures
     */
    model: string | null;
    /**
     * 
     * @type {number}
     * @memberof CallFigures
     */
    modelPoolMember: number | null;
}
/**
 * 
 * @export
 * @interface CallMessagesDto
 */
export interface CallMessagesDto {
    /**
     * The newest messages the callee itself wrote, or with steps its newest steps of any kind, in seq order
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof CallMessagesDto
     */
    messages: Array<ChatHistoryDtoItemsInner>;
    /**
     * Whether the callee wrote more messages than these
     * @type {boolean}
     * @memberof CallMessagesDto
     */
    hasOlder: boolean;
    /**
     * 
     * @type {CallMessagesDtoLatestTool}
     * @memberof CallMessagesDto
     */
    latestTool: CallMessagesDtoLatestTool | null;
}
/**
 * 
 * @export
 * @interface CallMessagesDtoLatestTool
 */
export interface CallMessagesDtoLatestTool {
    /**
     * 
     * @type {string}
     * @memberof CallMessagesDtoLatestTool
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof CallMessagesDtoLatestTool
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof CallMessagesDtoLatestTool
     */
    memberId: string | null;
    /**
     * Monotonic per-run sequence — the replay cursor
     * @type {number}
     * @memberof CallMessagesDtoLatestTool
     */
    seq: number;
    /**
     * 
     * @type {ItemKind}
     * @memberof CallMessagesDtoLatestTool
     */
    kind: ItemKind;
    /**
     * 
     * @type {string}
     * @memberof CallMessagesDtoLatestTool
     */
    role: string | null;
    /**
     * 
     * @type {any}
     * @memberof CallMessagesDtoLatestTool
     */
    payload: any | null;
    /**
     * 
     * @type {string}
     * @memberof CallMessagesDtoLatestTool
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof CallMessagesDtoLatestTool
     */
    inCall?: string | null;
}


/**
 * 
 * @export
 * @interface CallStartReading
 */
export interface CallStartReading {
    /**
     * 
     * @type {string}
     * @memberof CallStartReading
     */
    callerMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CallStartReading
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof CallStartReading
     */
    mode: string | null;
    /**
     * 
     * @type {string}
     * @memberof CallStartReading
     */
    thread: string | null;
    /**
     * 
     * @type {number}
     * @memberof CallStartReading
     */
    startedAt: number | null;
}
/**
 * 
 * @export
 * @interface CallWait
 */
export interface CallWait {
    /**
     * what kind of thing it is; question: an answer of its caller, user-question and approval: a card of the user
     * @type {string}
     * @memberof CallWait
     */
    kind: CallWaitKindEnum;
    /**
     * it in words: a monitor's description, the name of the member called
     * @type {string}
     * @memberof CallWait
     */
    what: string;
    /**
     * 
     * @type {string}
     * @memberof CallWait
     */
    callId: string | null;
    /**
     * 
     * @type {number}
     * @memberof CallWait
     */
    count: number | null;
    /**
     * 
     * @type {string}
     * @memberof CallWait
     */
    since: string | null;
}


/**
 * @export
 */
export const CallWaitKindEnum = {
    Monitor: 'monitor',
    Call: 'call',
    Question: 'question',
    UserQuestion: 'user-question',
    Approval: 'approval',
    SubAgents: 'sub-agents',
    Commands: 'commands',
    UsageLimit: 'usage-limit'
} as const;
export type CallWaitKindEnum = typeof CallWaitKindEnum[keyof typeof CallWaitKindEnum];

/**
 * 
 * @export
 * @interface CancelChatSignInDto
 */
export interface CancelChatSignInDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof CancelChatSignInDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof CancelChatSignInDto
     */
    id: string;
}


/**
 * 
 * @export
 * @interface CancelSlackCompanyTaskDto
 */
export interface CancelSlackCompanyTaskDto {
    /**
     * 
     * @type {string}
     * @memberof CancelSlackCompanyTaskDto
     */
    botId: string | null;
}
/**
 * 
 * @export
 * @interface CancelledDto
 */
export interface CancelledDto {
    /**
     * True when a live turn was signalled to stop
     * @type {boolean}
     * @memberof CancelledDto
     */
    cancelled: boolean;
}
/**
 * 
 * @export
 * @interface CapabilitiesDto
 */
export interface CapabilitiesDto {
    /**
     * The home folder of the Mac the daemon runs on, symlinks resolved: what a typed `~` stands for on every device
     * @type {string}
     * @memberof CapabilitiesDto
     */
    homeFolder: string;
    /**
     * Every registered CLI, in registration order, with how the UI names it
     * @type {Array<AgentIdentityCapability>}
     * @memberof CapabilitiesDto
     */
    agents: Array<AgentIdentityCapability>;
    /**
     * Per-CLI config-directory (profile / account) support, one entry per known agent
     * @type {Array<AgentConfigDirCapability>}
     * @memberof CapabilitiesDto
     */
    configDirs: Array<AgentConfigDirCapability>;
    /**
     * Per-CLI interactive terminal-mirror support, one entry per known agent
     * @type {Array<AgentTerminalCapability>}
     * @memberof CapabilitiesDto
     */
    interactiveTerminals: Array<AgentTerminalCapability>;
    /**
     * Per-CLI tool-approval modes, one entry per known agent
     * @type {Array<AgentApprovalCapability>}
     * @memberof CapabilitiesDto
     */
    approvals: Array<AgentApprovalCapability>;
    /**
     * Per-CLI mid-turn follow-up support, one entry per known agent
     * @type {Array<AgentFollowUpCapability>}
     * @memberof CapabilitiesDto
     */
    followUps: Array<AgentFollowUpCapability>;
    /**
     * Per-CLI background sub-agent reporting, one entry per known agent
     * @type {Array<AgentSubagentCapability>}
     * @memberof CapabilitiesDto
     */
    subagents: Array<AgentSubagentCapability>;
    /**
     * Per-CLI token/cost usage reporting, one entry per known agent
     * @type {Array<AgentUsageCapability>}
     * @memberof CapabilitiesDto
     */
    usage: Array<AgentUsageCapability>;
    /**
     * Per-CLI reasoning-effort picker support, one entry per known agent
     * @type {Array<AgentModelEffortCapability>}
     * @memberof CapabilitiesDto
     */
    modelEfforts: Array<AgentModelEffortCapability>;
    /**
     * Per-CLI user switches, one entry per known agent
     * @type {Array<AgentOptionsCapability>}
     * @memberof CapabilitiesDto
     */
    options: Array<AgentOptionsCapability>;
    /**
     * Per-CLI support for limiting a member’s turn to an allow list of MCP servers, one entry per known agent
     * @type {Array<AgentMcpAllowListCapability>}
     * @memberof CapabilitiesDto
     */
    mcpAllowLists: Array<AgentMcpAllowListCapability>;
    /**
     * The instruction block geniro prepends to every user-facing turn, before the user’s own custom instructions
     * @type {string}
     * @memberof CapabilitiesDto
     */
    hostPreamble: string;
    /**
     * Per-CLI note on background work, composed right after the host preamble, one entry per known agent
     * @type {Array<AgentBackgroundWorkNote>}
     * @memberof CapabilitiesDto
     */
    backgroundWorkNotes: Array<AgentBackgroundWorkNote>;
    /**
     * The machine ceiling on callee turns working at once in one run (sized from total memory)
     * @type {number}
     * @memberof CapabilitiesDto
     */
    maxActiveTurnsCeiling: number;
    /**
     * Per-CLI commands of its own that Geniro never offers or passes on, each with the sentence the user is told, one entry per known agent
     * @type {Array<AgentWithheldCommandsCapability>}
     * @memberof CapabilitiesDto
     */
    withheldCommands: Array<AgentWithheldCommandsCapability>;
}
/**
 * 
 * @export
 * @interface CardVerdictDto
 */
export interface CardVerdictDto {
    /**
     * 
     * @type {boolean}
     * @memberof CardVerdictDto
     */
    allow: boolean;
    /**
     * The note typed beside the buttons, or what a card asks to do
     * @type {string}
     * @memberof CardVerdictDto
     */
    answer?: string;
    /**
     * The remembering option picked off a permission card
     * @type {string}
     * @memberof CardVerdictDto
     */
    optionId?: string;
}
/**
 * 
 * @export
 * @interface ChangeChatSummary
 */
export interface ChangeChatSummary {
    /**
     * 
     * @type {string}
     * @memberof ChangeChatSummary
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof ChangeChatSummary
     */
    title: string | null;
    /**
     * 
     * @type {RunStatus}
     * @memberof ChangeChatSummary
     */
    status: RunStatus;
    /**
     * 
     * @type {string}
     * @memberof ChangeChatSummary
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ChangeChatSummary
     */
    archivedAt: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof ChangeChatSummary
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ChangeChatSummary
     */
    model: string | null;
}


/**
 * 
 * @export
 * @interface ChangeChatsDto
 */
export interface ChangeChatsDto {
    /**
     * 
     * @type {Array<ChangeChatSummary>}
     * @memberof ChangeChatsDto
     */
    chats: Array<ChangeChatSummary>;
}

/**
 * 
 * @export
 */
export const ChatApprovalMode = {
    Auto: 'auto',
    Ask: 'ask',
    AcceptEdits: 'acceptEdits',
    Plan: 'plan',
    AutoReview: 'autoReview'
} as const;
export type ChatApprovalMode = typeof ChatApprovalMode[keyof typeof ChatApprovalMode];

/**
 * 
 * @export
 * @interface ChatDeletedDto
 */
export interface ChatDeletedDto {
    /**
     * True when the chat and everything it owned were removed
     * @type {boolean}
     * @memberof ChatDeletedDto
     */
    deleted: boolean;
}
/**
 * 
 * @export
 * @interface ChatEndings
 */
export interface ChatEndings {
    /**
     * 
     * @type {number}
     * @memberof ChatEndings
     */
    done: number;
    /**
     * 
     * @type {number}
     * @memberof ChatEndings
     */
    partial: number;
    /**
     * 
     * @type {number}
     * @memberof ChatEndings
     */
    failed: number;
    /**
     * 
     * @type {number}
     * @memberof ChatEndings
     */
    abandoned: number;
    /**
     * no outcome recorded and no goals to tell it
     * @type {number}
     * @memberof ChatEndings
     */
    none: number;
}
/**
 * 
 * @export
 * @interface ChatExportCall
 */
export interface ChatExportCall {
    /**
     * 
     * @type {string}
     * @memberof ChatExportCall
     */
    callId: string;
    /**
     * How many turns the call took, failed and stopped ones included
     * @type {number}
     * @memberof ChatExportCall
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof ChatExportCall
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatExportCall
     */
    estimatedCostUsd: number | null;
}
/**
 * 
 * @export
 * @interface ChatExportDto
 */
export interface ChatExportDto {
    /**
     * Shape of this document — see CHAT_EXPORT_FORMAT_VERSION
     * @type {number}
     * @memberof ChatExportDto
     */
    formatVersion: number;
    /**
     * 
     * @type {string}
     * @memberof ChatExportDto
     */
    exportedAt: string;
    /**
     * The daemon build that wrote this file, for a bug report
     * @type {string}
     * @memberof ChatExportDto
     */
    daemonVersion: string;
    /**
     * 
     * @type {ChatExportRun}
     * @memberof ChatExportDto
     */
    run: ChatExportRun;
    /**
     * 
     * @type {ChatTotals}
     * @memberof ChatExportDto
     */
    totals: ChatTotals;
    /**
     * 
     * @type {Array<ChatExportNode>}
     * @memberof ChatExportDto
     */
    nodes: Array<ChatExportNode>;
    /**
     * Each agent-to-agent call's spend; empty for a 1:1 chat
     * @type {Array<ChatExportCall>}
     * @memberof ChatExportDto
     */
    calls: Array<ChatExportCall>;
    /**
     * The COMPLETE transcript in seq order — payloads parsed back from their stored JSON, so a tool_call and its tool_result survive verbatim
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ChatExportDto
     */
    items: Array<ChatHistoryDtoItemsInner>;
}
/**
 * 
 * @export
 * @interface ChatExportNode
 */
export interface ChatExportNode {
    /**
     * 
     * @type {string}
     * @memberof ChatExportNode
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof ChatExportNode
     */
    status: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof ChatExportNode
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportNode
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportNode
     */
    agentSessionId: string | null;
    /**
     * 
     * @type {number}
     * @memberof ChatExportNode
     */
    startedAt: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatExportNode
     */
    endedAt: number | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportNode
     */
    error: string | null;
    /**
     * 
     * @type {number}
     * @memberof ChatExportNode
     */
    workedMs: number | null;
    /**
     * The member's lane of "Where the run went": how many turns it took, failed and stopped ones included
     * @type {number}
     * @memberof ChatExportNode
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof ChatExportNode
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatExportNode
     */
    estimatedCostUsd: number | null;
}


/**
 * 
 * @export
 * @interface ChatExportRun
 */
export interface ChatExportRun {
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    teamId: string | null;
    /**
     * 
     * @type {RunStatus}
     * @memberof ChatExportRun
     */
    status: RunStatus;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    title: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof ChatExportRun
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    location: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    cwd: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    startSha: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof ChatExportRun
     */
    startDirty: boolean | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    model: string | null;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof ChatExportRun
     */
    approval: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    contextWindow: string | null;
    /**
     * 
     * @type {number}
     * @memberof ChatExportRun
     */
    autoCompactPercent: number | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof ChatExportRun
     */
    modelParameters: { [key: string]: string; };
    /**
     * 
     * @type {number}
     * @memberof ChatExportRun
     */
    contextTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatExportRun
     */
    contextWindowTokens: number | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    groupId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    customInstructions: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    replyLanguage: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    taskInstructions: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    teamInstructions: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    projectInstructions: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    memoryIndex: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    knowledgeIndex: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof ChatExportRun
     */
    nativeMemoryOff: boolean | null;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof ChatExportRun
     */
    agentOptions: { [key: string]: { [key: string]: boolean; }; } | null;
    /**
     * 
     * @type {any}
     * @memberof ChatExportRun
     */
    lastMetricsReading: any | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    pendingContext: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ChatExportRun
     */
    updatedAt: string;
}


/**
 * 
 * @export
 * @interface ChatHistoryDto
 */
export interface ChatHistoryDto {
    /**
     * The page, in seq order — what the window holds
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ChatHistoryDto
     */
    items: Array<ChatHistoryDtoItemsInner>;
    /**
     * Rows outside the page its rows refer to, in seq order — never part of the window
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ChatHistoryDto
     */
    anchors: Array<ChatHistoryDtoItemsInner>;
    /**
     * True when more rows followed `afterSeq` than `limit` and `overflow` asked for the newest page of the run's own flow in their place
     * @type {boolean}
     * @memberof ChatHistoryDto
     */
    newest?: boolean;
    /**
     * On the newest page of the run's own flow: the run's newest seq just before the page was read, a callee's row included — what a catch-up reads on from; -1 for a run with no rows
     * @type {number}
     * @memberof ChatHistoryDto
     */
    throughSeq?: number;
}
/**
 * 
 * @export
 * @interface ChatHistoryDtoItemsInner
 */
export interface ChatHistoryDtoItemsInner {
    /**
     * 
     * @type {string}
     * @memberof ChatHistoryDtoItemsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ChatHistoryDtoItemsInner
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof ChatHistoryDtoItemsInner
     */
    memberId: string | null;
    /**
     * Monotonic per-run sequence — the replay cursor
     * @type {number}
     * @memberof ChatHistoryDtoItemsInner
     */
    seq: number;
    /**
     * 
     * @type {ItemKind}
     * @memberof ChatHistoryDtoItemsInner
     */
    kind: ItemKind;
    /**
     * 
     * @type {string}
     * @memberof ChatHistoryDtoItemsInner
     */
    role: string | null;
    /**
     * 
     * @type {any}
     * @memberof ChatHistoryDtoItemsInner
     */
    payload: any | null;
    /**
     * 
     * @type {string}
     * @memberof ChatHistoryDtoItemsInner
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ChatHistoryDtoItemsInner
     */
    inCall?: string | null;
}


/**
 * 
 * @export
 * @interface ChatMetricsDto
 */
export interface ChatMetricsDto {
    /**
     * 
     * @type {ContextBreakdown}
     * @memberof ChatMetricsDto
     */
    context: ContextBreakdown | null;
    /**
     * 
     * @type {string}
     * @memberof ChatMetricsDto
     */
    model?: string | null;
    /**
     * 
     * @type {ModelPrice}
     * @memberof ChatMetricsDto
     */
    modelPrice?: ModelPrice | null;
    /**
     * 
     * @type {string}
     * @memberof ChatMetricsDto
     */
    breakdownReason: string | null;
    /**
     * 
     * @type {PlanLimits}
     * @memberof ChatMetricsDto
     */
    plan: PlanLimits | null;
    /**
     * 
     * @type {string}
     * @memberof ChatMetricsDto
     */
    planReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatMetricsDto
     */
    takenAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatMetricsDto
     */
    planTakenAt: string | null;
    /**
     * 
     * @type {PlanAccount}
     * @memberof ChatMetricsDto
     */
    planAccount: PlanAccount | null;
    /**
     * 
     * @type {ChatTotals}
     * @memberof ChatMetricsDto
     */
    totals: ChatTotals;
}
/**
 * 
 * @export
 * @interface ChatPlaceDto
 */
export interface ChatPlaceDto {
    /**
     * 
     * @type {string}
     * @memberof ChatPlaceDto
     */
    machineId: string | null;
}
/**
 * 
 * @export
 * @interface ChatPlanLimitsDto
 */
export interface ChatPlanLimitsDto {
    /**
     * 
     * @type {Array<AccountPlan>}
     * @memberof ChatPlanLimitsDto
     */
    accounts: Array<AccountPlan>;
}
/**
 * 
 * @export
 * @interface ChatSearchHit
 */
export interface ChatSearchHit {
    /**
     * Where in the run this is — the jump target
     * @type {number}
     * @memberof ChatSearchHit
     */
    seq: number;
    /**
     * 
     * @type {ItemKind}
     * @memberof ChatSearchHit
     */
    kind: ItemKind;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchHit
     */
    role: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchHit
     */
    snippet: string;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchHit
     */
    createdAt: string;
}


/**
 * 
 * @export
 * @interface ChatSearchResultDto
 */
export interface ChatSearchResultDto {
    /**
     * 
     * @type {Array<ChatSearchHit>}
     * @memberof ChatSearchResultDto
     */
    hits: Array<ChatSearchHit>;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchResultDto
     */
    partialReason: string | null;
}
/**
 * 
 * @export
 * @interface ChatSearchThread
 */
export interface ChatSearchThread {
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    id: string;
    /**
     * 
     * @type {RunStatus}
     * @memberof ChatSearchThread
     */
    status: RunStatus;
    /**
     * 
     * @type {RunAwaiting}
     * @memberof ChatSearchThread
     */
    awaiting: RunAwaiting | null;
    /**
     * Monitors this run has running; 0 when none are
     * @type {number}
     * @memberof ChatSearchThread
     */
    monitorsOpen: number;
    /**
     * Monitors the user stopped that their agents have not been told about yet; 0 when there are none
     * @type {number}
     * @memberof ChatSearchThread
     */
    monitorsStopped: number;
    /**
     * 
     * @type {ThreadOutcome}
     * @memberof ChatSearchThread
     */
    outcome: ThreadOutcome | null;
    /**
     * 
     * @type {RunCallsWait}
     * @memberof ChatSearchThread
     */
    callsWaiting: RunCallsWait | null;
    /**
     * Trigger members of this team run inside a turn (calls excluded); 0 when a message would be taken now
     * @type {number}
     * @memberof ChatSearchThread
     */
    rootsWorking: number;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    title: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof ChatSearchThread
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    teamId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    teamOrigin: ChatSearchThreadTeamOriginEnum | null;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    teamChild: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    workerName: string | null;
    /**
     * 
     * @type {number}
     * @memberof ChatSearchThread
     */
    chatTeamSize: number | null;
    /**
     * 
     * @type {string}
     * @memberof ChatSearchThread
     */
    taskIdentifier: string | null;
    /**
     * 
     * @type {TriggerSource}
     * @memberof ChatSearchThread
     */
    startedFrom: TriggerSource | null;
    /**
     * Pull requests this run opened, as captured from the agent output, and those its CLI recorded it touching; oldest first
     * @type {Array<DisplayedPullRequest>}
     * @memberof ChatSearchThread
     */
    pullRequests: Array<DisplayedPullRequest>;
    /**
     * The command center's manager chat, which is read there and in no chat list
     * @type {boolean}
     * @memberof ChatSearchThread
     */
    commandCenter: boolean;
}


/**
 * @export
 */
export const ChatSearchThreadTeamOriginEnum = {
    Chat: 'chat',
    Agent: 'agent'
} as const;
export type ChatSearchThreadTeamOriginEnum = typeof ChatSearchThreadTeamOriginEnum[keyof typeof ChatSearchThreadTeamOriginEnum];

/**
 * A sign-in begun in a chat, which ends it or gives it its code
 * @export
 * @interface ChatSignIn
 */
export interface ChatSignIn {
    /**
     * 
     * @type {string}
     * @memberof ChatSignIn
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ChatSignIn
     */
    runId: string;
}
/**
 * 
 * @export
 * @interface ChatSignInCodeDto
 */
export interface ChatSignInCodeDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof ChatSignInCodeDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof ChatSignInCodeDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ChatSignInCodeDto
     */
    code: string;
}


/**
 * 
 * @export
 * @interface ChatTimelineDto
 */
export interface ChatTimelineDto {
    /**
     * 
     * @type {Array<ChatTimelineMarker>}
     * @memberof ChatTimelineDto
     */
    markers: Array<ChatTimelineMarker>;
    /**
     * 
     * @type {string}
     * @memberof ChatTimelineDto
     */
    partialReason: string | null;
    /**
     * newest first, at most 200
     * @type {Array<ChatTimelineEvent>}
     * @memberof ChatTimelineDto
     */
    events: Array<ChatTimelineEvent>;
    /**
     * 
     * @type {string}
     * @memberof ChatTimelineDto
     */
    eventsPartialReason: string | null;
}
/**
 * 
 * @export
 * @interface ChatTimelineEvent
 */
export interface ChatTimelineEvent {
    /**
     * `<kind>:<source id>` — stable across reads, a list key
     * @type {string}
     * @memberof ChatTimelineEvent
     */
    id: string;
    /**
     * 
     * @type {ChatTimelineEventKind}
     * @memberof ChatTimelineEvent
     */
    kind: ChatTimelineEventKind;
    /**
     * 
     * @type {number}
     * @memberof ChatTimelineEvent
     */
    seq: number | null;
    /**
     * when it happened, ISO-8601
     * @type {string}
     * @memberof ChatTimelineEvent
     */
    at: string;
    /**
     * 
     * @type {string}
     * @memberof ChatTimelineEvent
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatTimelineEvent
     */
    text: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatTimelineEvent
     */
    detail: string | null;
    /**
     * 
     * @type {string}
     * @memberof ChatTimelineEvent
     */
    url: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof ChatTimelineEvent
     */
    open: boolean | null;
}



/**
 * 
 * @export
 */
export const ChatTimelineEventKind = {
    Started: 'started',
    Stage: 'stage',
    PullRequest: 'pull_request',
    Review: 'review',
    Failure: 'failure',
    Problems: 'problems',
    Asked: 'asked',
    Approval: 'approval',
    Finished: 'finished',
    Step: 'step',
    Call: 'call',
    Note: 'note',
    Page: 'page',
    Goal: 'goal'
} as const;
export type ChatTimelineEventKind = typeof ChatTimelineEventKind[keyof typeof ChatTimelineEventKind];

/**
 * 
 * @export
 * @interface ChatTimelineMarker
 */
export interface ChatTimelineMarker {
    /**
     * Where in the run this is — the jump target
     * @type {number}
     * @memberof ChatTimelineMarker
     */
    seq: number;
    /**
     * 
     * @type {string}
     * @memberof ChatTimelineMarker
     */
    createdAt: string;
    /**
     * the message's own opening words, cut to a label's length
     * @type {string}
     * @memberof ChatTimelineMarker
     */
    preview: string;
    /**
     * 
     * @type {ChatTimelineSegment}
     * @memberof ChatTimelineMarker
     */
    segment: ChatTimelineSegment;
}
/**
 * 
 * @export
 * @interface ChatTimelineSegment
 */
export interface ChatTimelineSegment {
    /**
     * every non-user message row before the next user message — a delegate's output included, since it rides the same kind and role and only the payload tells them apart
     * @type {number}
     * @memberof ChatTimelineSegment
     */
    aiMessages: number;
    /**
     * 
     * @type {number}
     * @memberof ChatTimelineSegment
     */
    elapsedMs: number | null;
    /**
     * 
     * @type {ChatTotals}
     * @memberof ChatTimelineSegment
     */
    totals: ChatTotals;
}
/**
 * 
 * @export
 * @interface ChatTotals
 */
export interface ChatTotals {
    /**
     * turns that reported usage
     * @type {number}
     * @memberof ChatTotals
     */
    turns: number;
    /**
     * of those, how many reported a COST — the denominator for an average spend, since a turn on a CLI that reports no cost would otherwise dilute it
     * @type {number}
     * @memberof ChatTotals
     */
    costedTurns: number;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    estimatedCostUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    inputTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    outputTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    cacheReadTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    cacheCreationTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    thinkingTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ChatTotals
     */
    workedMs: number | null;
}
/**
 * 
 * @export
 * @interface ChatTotalsDto
 */
export interface ChatTotalsDto {
    /**
     * 
     * @type {ChatTotals}
     * @memberof ChatTotalsDto
     */
    totals: ChatTotals;
    /**
     * on a TEAM run, the merged wall-clock stretches in which some agent of it was working, with every `pausedSpans` stretch already cut out — a CLOCK reads their union, where `totals.workedMs` is a sum that runs N times faster while N agents work at once. Always empty for a chat, whose header draws its own clock
     * @type {Array<ActiveSpan>}
     * @memberof ChatTotalsDto
     */
    activeSpans: Array<ActiveSpan>;
    /**
     * on a TEAM run, where it waited on the user — an approval or question card open with no background shell or sub-agent running. The header clock stands still through them, the open one included. Always empty for a chat
     * @type {Array<PausedSpan>}
     * @memberof ChatTotalsDto
     */
    pausedSpans: Array<PausedSpan>;
    /**
     * 
     * @type {number}
     * @memberof ChatTotalsDto
     */
    workingSince: number | null;
}
/**
 * 
 * @export
 * @interface ChatUploadDto
 */
export interface ChatUploadDto {
    /**
     * absolute path of the stored copy
     * @type {string}
     * @memberof ChatUploadDto
     */
    path: string;
    /**
     * the file name it was stored under
     * @type {string}
     * @memberof ChatUploadDto
     */
    name: string;
    /**
     * decoded size in bytes
     * @type {number}
     * @memberof ChatUploadDto
     */
    bytes: number;
}
/**
 * 
 * @export
 * @interface CheckShareDestinationDto
 */
export interface CheckShareDestinationDto {
    /**
     * 
     * @type {CheckShareDestinationDtoShareDestination}
     * @memberof CheckShareDestinationDto
     */
    destination: CheckShareDestinationDtoShareDestination;
}
/**
 * @type CheckShareDestinationDtoShareDestination
 * 
 * @export
 */
export type CheckShareDestinationDtoShareDestination = ShareConfigDtoShareDestinationOneOf | ShareConfigDtoShareDestinationOneOf1 | ShareConfigDtoShareDestinationOneOf2;
/**
 * 
 * @export
 * @interface CliAccount
 */
export interface CliAccount {
    /**
     * 
     * @type {AgentKind}
     * @memberof CliAccount
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof CliAccount
     */
    configDir: string | null;
}


/**
 * 
 * @export
 * @interface CloseRunGoalDto
 */
export interface CloseRunGoalDto {
    /**
     * 
     * @type {CloseRunGoalDtoGoalClosingStatus}
     * @memberof CloseRunGoalDto
     */
    status: CloseRunGoalDtoGoalClosingStatus;
    /**
     * 
     * @type {string}
     * @memberof CloseRunGoalDto
     */
    evidence: string;
    /**
     * Sent with achieved from a screen where only the user confirms the goal, and needed while that is so: anything else there now is refused
     * @type {CloseRunGoalDtoGoalSeen}
     * @memberof CloseRunGoalDto
     */
    seen?: CloseRunGoalDtoGoalSeen;
}



/**
 * 
 * @export
 */
export const CloseRunGoalDtoGoalClosingStatus = {
    Achieved: 'achieved',
    NotAchieved: 'not_achieved',
    Dropped: 'dropped'
} as const;
export type CloseRunGoalDtoGoalClosingStatus = typeof CloseRunGoalDtoGoalClosingStatus[keyof typeof CloseRunGoalDtoGoalClosingStatus];

/**
 * 
 * @export
 * @interface CloseRunGoalDtoGoalSeen
 */
export interface CloseRunGoalDtoGoalSeen {
    /**
     * The goal in its own words
     * @type {string}
     * @memberof CloseRunGoalDtoGoalSeen
     */
    text: string;
    /**
     * The `check.kind` it was confirmed by
     * @type {GoalCheckKind}
     * @memberof CloseRunGoalDtoGoalSeen
     */
    kind: GoalCheckKind;
    /**
     * 
     * @type {string}
     * @memberof CloseRunGoalDtoGoalSeen
     */
    shown: string | null;
}


/**
 * 
 * @export
 * @interface CodeAccessDto
 */
export interface CodeAccessDto {
    /**
     * 
     * @type {Array<CodeAccessDtoAccountsInner>}
     * @memberof CodeAccessDto
     */
    accounts: Array<CodeAccessDtoAccountsInner>;
}
/**
 * 
 * @export
 * @interface CodeAccessDtoAccountsInner
 */
export interface CodeAccessDtoAccountsInner {
    /**
     * 
     * @type {string}
     * @memberof CodeAccessDtoAccountsInner
     */
    login: string;
    /**
     * 
     * @type {string}
     * @memberof CodeAccessDtoAccountsInner
     */
    push: CodeAccessDtoAccountsInnerPushEnum;
}


/**
 * @export
 */
export const CodeAccessDtoAccountsInnerPushEnum = {
    Yes: 'yes',
    No: 'no',
    Unread: 'unread'
} as const;
export type CodeAccessDtoAccountsInnerPushEnum = typeof CodeAccessDtoAccountsInnerPushEnum[keyof typeof CodeAccessDtoAccountsInnerPushEnum];

/**
 * 
 * @export
 * @interface CodeAccountsDto
 */
export interface CodeAccountsDto {
    /**
     * 
     * @type {CodeAccountsDtoGithub}
     * @memberof CodeAccountsDto
     */
    github: CodeAccountsDtoGithub;
    /**
     * 
     * @type {CodeAccountsDtoGitlab}
     * @memberof CodeAccountsDto
     */
    gitlab: CodeAccountsDtoGitlab;
}
/**
 * 
 * @export
 * @interface CodeAccountsDtoGithub
 */
export interface CodeAccountsDtoGithub {
    /**
     * 
     * @type {CodeTool}
     * @memberof CodeAccountsDtoGithub
     */
    tool: CodeTool;
    /**
     * 
     * @type {Array<GithubAccount>}
     * @memberof CodeAccountsDtoGithub
     */
    accounts: Array<GithubAccount> | null;
    /**
     * 
     * @type {string}
     * @memberof CodeAccountsDtoGithub
     */
    defaultLogin: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof CodeAccountsDtoGithub
     */
    defaultUnread: boolean;
}
/**
 * 
 * @export
 * @interface CodeAccountsDtoGitlab
 */
export interface CodeAccountsDtoGitlab {
    /**
     * 
     * @type {CodeTool}
     * @memberof CodeAccountsDtoGitlab
     */
    tool: CodeTool;
    /**
     * 
     * @type {Array<GitlabServer>}
     * @memberof CodeAccountsDtoGitlab
     */
    servers: Array<GitlabServer> | null;
}
/**
 * 
 * @export
 * @interface CodeActionResultDto
 */
export interface CodeActionResultDto {
    /**
     * 
     * @type {boolean}
     * @memberof CodeActionResultDto
     */
    ok: boolean;
    /**
     * 
     * @type {string}
     * @memberof CodeActionResultDto
     */
    message: string | null;
}
/**
 * 
 * @export
 * @interface CodeDefaultAccountDto
 */
export interface CodeDefaultAccountDto {
    /**
     * 
     * @type {string}
     * @memberof CodeDefaultAccountDto
     */
    github: string | null;
}
/**
 * 
 * @export
 * @interface CodeModeBridges
 */
export interface CodeModeBridges {
    /**
     * Scripts may read, list and search files of the chat folder
     * @type {boolean}
     * @memberof CodeModeBridges
     */
    files: boolean;
    /**
     * Scripts may run one-shot shell commands, held to the chat's approval mode, the CLI's permission rules and hooks
     * @type {boolean}
     * @memberof CodeModeBridges
     */
    shell: boolean;
    /**
     * Scripts may change and create files in the chat folders, held to the chat's approval mode, the CLI's permission rules and hooks; absent is off
     * @type {boolean}
     * @memberof CodeModeBridges
     */
    edits?: boolean;
}
/**
 * 
 * @export
 * @interface CodeSignInSessionDto
 */
export interface CodeSignInSessionDto {
    /**
     * 
     * @type {string}
     * @memberof CodeSignInSessionDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof CodeSignInSessionDto
     */
    host: CodeSignInSessionDtoHostEnum;
    /**
     * 
     * @type {string}
     * @memberof CodeSignInSessionDto
     */
    server: string;
    /**
     * 
     * @type {string}
     * @memberof CodeSignInSessionDto
     */
    status: CodeSignInSessionDtoStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof CodeSignInSessionDto
     */
    code: string | null;
    /**
     * 
     * @type {string}
     * @memberof CodeSignInSessionDto
     */
    url: string | null;
    /**
     * 
     * @type {string}
     * @memberof CodeSignInSessionDto
     */
    message: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof CodeSignInSessionDto
     */
    needsToken: boolean;
}


/**
 * @export
 */
export const CodeSignInSessionDtoHostEnum = {
    Github: 'github',
    Gitlab: 'gitlab'
} as const;
export type CodeSignInSessionDtoHostEnum = typeof CodeSignInSessionDtoHostEnum[keyof typeof CodeSignInSessionDtoHostEnum];

/**
 * @export
 */
export const CodeSignInSessionDtoStatusEnum = {
    Waiting: 'waiting',
    Done: 'done',
    Cancelled: 'cancelled',
    TimedOut: 'timed-out',
    Failed: 'failed'
} as const;
export type CodeSignInSessionDtoStatusEnum = typeof CodeSignInSessionDtoStatusEnum[keyof typeof CodeSignInSessionDtoStatusEnum];

/**
 * 
 * @export
 * @interface CodeSignOutDto
 */
export interface CodeSignOutDto {
    /**
     * 
     * @type {CodeSignOutDtoTarget}
     * @memberof CodeSignOutDto
     */
    target: CodeSignOutDtoTarget;
}
/**
 * @type CodeSignOutDtoTarget
 * 
 * @export
 */
export type CodeSignOutDtoTarget = CodeSignOutDtoTargetOneOf | StartCodeSignInDtoTargetOneOf1;
/**
 * 
 * @export
 * @interface CodeSignOutDtoTargetOneOf
 */
export interface CodeSignOutDtoTargetOneOf {
    /**
     * 
     * @type {string}
     * @memberof CodeSignOutDtoTargetOneOf
     */
    host: CodeSignOutDtoTargetOneOfHostEnum;
    /**
     * 
     * @type {string}
     * @memberof CodeSignOutDtoTargetOneOf
     */
    login: string;
}


/**
 * @export
 */
export const CodeSignOutDtoTargetOneOfHostEnum = {
    Github: 'github'
} as const;
export type CodeSignOutDtoTargetOneOfHostEnum = typeof CodeSignOutDtoTargetOneOfHostEnum[keyof typeof CodeSignOutDtoTargetOneOfHostEnum];


/**
 * 
 * @export
 */
export const CodeStampNote = {
    NoWindow: 'no_window',
    NoRepository: 'no_repository',
    TooLarge: 'too_large',
    TimedOut: 'timed_out',
    Failed: 'failed'
} as const;
export type CodeStampNote = typeof CodeStampNote[keyof typeof CodeStampNote];

/**
 * 
 * @export
 * @interface CodeTokenSignInDto
 */
export interface CodeTokenSignInDto {
    /**
     * 
     * @type {string}
     * @memberof CodeTokenSignInDto
     */
    server: string;
    /**
     * 
     * @type {string}
     * @memberof CodeTokenSignInDto
     */
    token: string;
}
/**
 * 
 * @export
 * @interface CodeTool
 */
export interface CodeTool {
    /**
     * 
     * @type {string}
     * @memberof CodeTool
     */
    state: CodeToolStateEnum;
    /**
     * 
     * @type {boolean}
     * @memberof CodeTool
     */
    canInstall: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof CodeTool
     */
    installing: boolean;
    /**
     * 
     * @type {string}
     * @memberof CodeTool
     */
    installError: string | null;
}


/**
 * @export
 */
export const CodeToolStateEnum = {
    Ready: 'ready',
    Missing: 'missing',
    Outdated: 'outdated'
} as const;
export type CodeToolStateEnum = typeof CodeToolStateEnum[keyof typeof CodeToolStateEnum];

/**
 * 
 * @export
 * @interface CodeToolInstallDto
 */
export interface CodeToolInstallDto {
    /**
     * 
     * @type {CodeTool}
     * @memberof CodeToolInstallDto
     */
    tool: CodeTool;
}
/**
 * 
 * @export
 * @interface CommandCenterBoardDto
 */
export interface CommandCenterBoardDto {
    /**
     * 
     * @type {string}
     * @memberof CommandCenterBoardDto
     */
    generatedAt: string;
    /**
     * 
     * @type {ThreadOverviewDtoAnalysisAnalysis}
     * @memberof CommandCenterBoardDto
     */
    manager: ThreadOverviewDtoAnalysisAnalysis | null;
    /**
     * 
     * @type {RunAwaiting}
     * @memberof CommandCenterBoardDto
     */
    managerAwaiting: RunAwaiting | null;
    /**
     * Whether the user has ever written to the manager; false while there is none
     * @type {boolean}
     * @memberof CommandCenterBoardDto
     */
    managerAddressed: boolean;
    /**
     * 
     * @type {CommandCenterCard}
     * @memberof CommandCenterBoardDto
     */
    managerFailed: CommandCenterCard | null;
    /**
     * Threads the manager asked to start that wait on the user's Start
     * @type {number}
     * @memberof CommandCenterBoardDto
     */
    pendingStarts: number;
    /**
     * 
     * @type {Array<CommandCenterCard>}
     * @memberof CommandCenterBoardDto
     */
    cards: Array<CommandCenterCard>;
}


/**
 * 
 * @export
 * @interface CommandCenterCard
 */
export interface CommandCenterCard {
    /**
     * 
     * @type {CommandCenterCardRun}
     * @memberof CommandCenterCard
     */
    run: CommandCenterCardRun;
    /**
     * 
     * @type {CommandCenterTaskRef}
     * @memberof CommandCenterCard
     */
    task: CommandCenterTaskRef | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    handle: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    note: string | null;
    /**
     * 
     * @type {CommandCenterColumn}
     * @memberof CommandCenterCard
     */
    column: CommandCenterColumn;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    activity: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    report: string | null;
    /**
     * report is the message its agent marked as the answer
     * @type {boolean}
     * @memberof CommandCenterCard
     */
    answered: boolean;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    agentReport: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    later: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    said: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    failure: string | null;
    /**
     * True for a failed chat an agent leads whose failed turn holds no message of the user's to send again, so Retry is refused
     * @type {boolean}
     * @memberof CommandCenterCard
     */
    retryRefused?: boolean;
    /**
     * 
     * @type {CommandCenterCardContact}
     * @memberof CommandCenterCard
     */
    contact: CommandCenterCardContact;
    /**
     * 
     * @type {CommandCenterCardReply}
     * @memberof CommandCenterCard
     */
    reply: CommandCenterCardReply | null;
    /**
     * Whether the outcome's needsYou is no longer open: something came after the thread's recorded outcome — the user's message (reply), or a later turn of its own that ended with no outcome recorded since, so its summary may be out of date — or it asked to merge and every pull request of the thread is merged
     * @type {boolean}
     * @memberof CommandCenterCard
     */
    outcomeOutdated: boolean;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCard
     */
    finishKey: string | null;
}


/**
 * 
 * @export
 * @interface CommandCenterCardContact
 */
export interface CommandCenterCardContact {
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardContact
     */
    lastAt: string | null;
    /**
     * The manager waits on its reply to a message
     * @type {boolean}
     * @memberof CommandCenterCardContact
     */
    awaitingReply: boolean;
}
/**
 * 
 * @export
 * @interface CommandCenterCardReply
 */
export interface CommandCenterCardReply {
    /**
     * When the user sent it
     * @type {string}
     * @memberof CommandCenterCardReply
     */
    at: string;
    /**
     * What the user wrote, capped; empty for a picture alone
     * @type {string}
     * @memberof CommandCenterCardReply
     */
    text: string;
}
/**
 * 
 * @export
 * @interface CommandCenterCardRun
 */
export interface CommandCenterCardRun {
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    id: string;
    /**
     * 
     * @type {RunStatus}
     * @memberof CommandCenterCardRun
     */
    status: RunStatus;
    /**
     * 
     * @type {RunAwaiting}
     * @memberof CommandCenterCardRun
     */
    awaiting: RunAwaiting | null;
    /**
     * Units of background work this run is being held for; 0 when the agent itself is working
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    holdingFor: number;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    holdingUnit: CommandCenterCardRunHoldingUnitEnum | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    activity: string | null;
    /**
     * Agents of this run waiting on their own calls; 0 when none is waiting
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    awaitingCalls: number;
    /**
     * Trigger members of this team run inside a turn (calls excluded); 0 when a message would be taken now
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    rootsWorking: number;
    /**
     * Detached commands this run still has running; 0 when none are out
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    shellsOpen: number;
    /**
     * Background sub-agents this run still has out; 0 when none are out
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    subagentsOut: number;
    /**
     * Monitors this run has running; 0 when none are
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    monitorsOpen: number;
    /**
     * Monitors the user stopped that their agents have not been told about yet; 0 when there are none
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    monitorsStopped: number;
    /**
     * The geniro tools of the calls an execute script stopped waiting on that still run, oldest first; their results reach the agent later, so the thread waits on them. Empty when none run
     * @type {Array<string>}
     * @memberof CommandCenterCardRun
     */
    scriptWaits: Array<string>;
    /**
     * 
     * @type {RunCallsWait}
     * @memberof CommandCenterCardRun
     */
    callsWaiting: RunCallsWait | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    newestShellOpenedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    title: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof CommandCenterCardRun
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    teamId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    teamOrigin: CommandCenterCardRunTeamOriginEnum | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    teamChild: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    workerName: string | null;
    /**
     * Agents that joined this run while it ran, by the chat starting them or by the user; agentId is null for one described in the chat, which no library holds
     * @type {Array<RunDtoJoinedAgentsInner>}
     * @memberof CommandCenterCardRun
     */
    joinedAgents: Array<RunDtoJoinedAgentsInner>;
    /**
     * Calls accepted in this chat that have not begun; waitsFor and hold name what was last found in the way
     * @type {Array<RunDtoPendingAgentCallsInner>}
     * @memberof CommandCenterCardRun
     */
    pendingAgentCalls: Array<RunDtoPendingAgentCallsInner>;
    /**
     * The agents this ordinary chat started since the user last wrote, and those still at work, in start order; empty for a saved team's run and a system chat
     * @type {Array<RunAgentRow>}
     * @memberof CommandCenterCardRun
     */
    agentRows: Array<RunAgentRow>;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    chatTeamSize: number | null;
    /**
     * Member ids removed from a team run's team while it ran — each finishes its running call, then leaves; empty for a chat
     * @type {Array<string>}
     * @memberof CommandCenterCardRun
     */
    departedMembers: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    teamHash: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    leadMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    cwd: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    startSha: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof CommandCenterCardRun
     */
    startDirty: boolean | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    commitAddressTemplate: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    model: string | null;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof CommandCenterCardRun
     */
    approval: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    contextWindow: string | null;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    autoCompactPercent: number | null;
    /**
     * Every OTHER model setting this run's next turn asks for, keyed by the CLI's own parameter id; {} when none are set. Sent back verbatim — geniro holds no vocabulary for these
     * @type {{ [key: string]: string; }}
     * @memberof CommandCenterCardRun
     */
    modelParameters: { [key: string]: string; };
    /**
     * Whether this chat already holds a CLI session its next turn resumes, which freezes every model setting marked fixedPerSession; false for a team run
     * @type {boolean}
     * @memberof CommandCenterCardRun
     */
    sessionStarted: boolean;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    contextTokens: number | null;
    /**
     * Whether contextTokens is geniro's stand-in for an occupancy the CLI did not state; false when the CLI stated it
     * @type {boolean}
     * @memberof CommandCenterCardRun
     */
    contextEstimated: boolean;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    contextWindowTokens: number | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    configDir: string | null;
    /**
     * 
     * @type {ConfigDirPin}
     * @memberof CommandCenterCardRun
     */
    configDirPin: ConfigDirPin | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    groupId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    taskId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    taskIdentifier: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    location: string | null;
    /**
     * 
     * @type {RunMachine}
     * @memberof CommandCenterCardRun
     */
    machine: RunMachine | null;
    /**
     * A Mac of the user’s started it here, and approves what its cards change there
     * @type {boolean}
     * @memberof CommandCenterCardRun
     */
    fromMac?: CommandCenterCardRunFromMacEnum;
    /**
     * 
     * @type {TaskRunPlace}
     * @memberof CommandCenterCardRun
     */
    workplace: TaskRunPlace | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    scheduleId: string | null;
    /**
     * The name of the access key this chat was started with; absent for a chat started in Geniro
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    startedWith?: string;
    /**
     * 
     * @type {TriggerSource}
     * @memberof CommandCenterCardRun
     */
    startedFrom: TriggerSource | null;
    /**
     * 
     * @type {RunProjectRef}
     * @memberof CommandCenterCardRun
     */
    project: RunProjectRef | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    analysisSourceRunId: string | null;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    analysisSourceSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    analysisTeamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    analysisPurpose: CommandCenterCardRunAnalysisPurposeEnum | null;
    /**
     * 
     * @type {SystemChatKind}
     * @memberof CommandCenterCardRun
     */
    systemKind: SystemChatKind | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    editsTeamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    editsProjectId: string | null;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    pinnedPosition: number | null;
    /**
     * 
     * @type {RunGroupColor}
     * @memberof CommandCenterCardRun
     */
    color: RunGroupColor | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    createdAt: string;
    /**
     * The run's last-activity time
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    lastMessage: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    lastActivityAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    bumpedAt: string | null;
    /**
     * Pull requests this run opened, as captured from the agent output, and those its CLI recorded it touching; oldest first
     * @type {Array<DisplayedPullRequest>}
     * @memberof CommandCenterCardRun
     */
    pullRequests: Array<DisplayedPullRequest>;
    /**
     * Calls a usage limit stopped that geniro continues when the window reopens
     * @type {Array<RunResetWake>}
     * @memberof CommandCenterCardRun
     */
    resetWakes: Array<RunResetWake>;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    archivedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    attentionAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    seenAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    lastReadRootSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    notes: string | null;
    /**
     * Each agent's own task list as it stands now, folded from the whole transcript
     * @type {Array<RunTaskGroup>}
     * @memberof CommandCenterCardRun
     */
    taskList: Array<RunTaskGroup>;
    /**
     * 
     * @type {StageProgress}
     * @memberof CommandCenterCardRun
     */
    stages: StageProgress | null;
    /**
     * The run's goals as the goals tool and the user left them, open and closed
     * @type {Array<RunGoal>}
     * @memberof CommandCenterCardRun
     */
    goals: Array<RunGoal>;
    /**
     * 
     * @type {ThreadOutcome}
     * @memberof CommandCenterCardRun
     */
    outcome: ThreadOutcome | null;
    /**
     * 
     * @type {UserFlag}
     * @memberof CommandCenterCardRun
     */
    flag: UserFlag | null;
    /**
     * Whether geniro sends this thread its pull requests' failed checks and conflicts
     * @type {RunPullRequestFix}
     * @memberof CommandCenterCardRun
     */
    pullRequestFix: RunPullRequestFix;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    workedMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    toolCalls: number | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterCardRun
     */
    promptCacheExpiresAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof CommandCenterCardRun
     */
    promptCacheTtlMs: number | null;
    /**
     * 
     * @type {PromptCacheTtlReason}
     * @memberof CommandCenterCardRun
     */
    promptCacheTtlReason: PromptCacheTtlReason | null;
}


/**
 * @export
 */
export const CommandCenterCardRunHoldingUnitEnum = {
    Subagent: 'subagent',
    Command: 'command'
} as const;
export type CommandCenterCardRunHoldingUnitEnum = typeof CommandCenterCardRunHoldingUnitEnum[keyof typeof CommandCenterCardRunHoldingUnitEnum];

/**
 * @export
 */
export const CommandCenterCardRunTeamOriginEnum = {
    Chat: 'chat',
    Agent: 'agent'
} as const;
export type CommandCenterCardRunTeamOriginEnum = typeof CommandCenterCardRunTeamOriginEnum[keyof typeof CommandCenterCardRunTeamOriginEnum];

/**
 * @export
 */
export const CommandCenterCardRunFromMacEnum = {
    True: true
} as const;
export type CommandCenterCardRunFromMacEnum = typeof CommandCenterCardRunFromMacEnum[keyof typeof CommandCenterCardRunFromMacEnum];

/**
 * @export
 */
export const CommandCenterCardRunAnalysisPurposeEnum = {
    Review: 'review',
    Lessons: 'lessons',
    LessonsCheck: 'lessons_check',
    System: 'system'
} as const;
export type CommandCenterCardRunAnalysisPurposeEnum = typeof CommandCenterCardRunAnalysisPurposeEnum[keyof typeof CommandCenterCardRunAnalysisPurposeEnum];

/**
 * 
 * @export
 * @interface CommandCenterChatsDiscardedDto
 */
export interface CommandCenterChatsDiscardedDto {
    /**
     * 
     * @type {number}
     * @memberof CommandCenterChatsDiscardedDto
     */
    deleted: number;
}

/**
 * 
 * @export
 */
export const CommandCenterColumn = {
    Working: 'working',
    Waiting: 'waiting',
    Idle: 'idle',
    InReview: 'in_review',
    Done: 'done'
} as const;
export type CommandCenterColumn = typeof CommandCenterColumn[keyof typeof CommandCenterColumn];

/**
 * 
 * @export
 * @interface CommandCenterInstructionsConfig
 */
export interface CommandCenterInstructionsConfig {
    /**
     * The user's standing instructions for the command center manager; empty for none
     * @type {string}
     * @memberof CommandCenterInstructionsConfig
     */
    instructions: string;
}
/**
 * @type CommandCenterStart
 * 
 * @export
 */
export type CommandCenterStart = CommandCenterStartOneOf | CommandCenterStartOneOf1;
/**
 * 
 * @export
 * @interface CommandCenterStartFailedDto
 */
export interface CommandCenterStartFailedDto {
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartFailedDto
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface CommandCenterStartOneOf
 */
export interface CommandCenterStartOneOf {
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartOneOf
     */
    kind: CommandCenterStartOneOfKindEnum;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartOneOf
     */
    taskId: string;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartOneOf
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartOneOf
     */
    title: string;
    /**
     * 
     * @type {TaskStatus}
     * @memberof CommandCenterStartOneOf
     */
    status: TaskStatus;
    /**
     * The card's folder, else its project's — where the worktree is cut
     * @type {string}
     * @memberof CommandCenterStartOneOf
     */
    folder: string;
    /**
     * Whether the run works in that folder's current checkout, with no worktree cut for it
     * @type {boolean}
     * @memberof CommandCenterStartOneOf
     */
    checkout: boolean;
    /**
     * Whether its agent works on another machine, so no worktree is cut here
     * @type {boolean}
     * @memberof CommandCenterStartOneOf
     */
    elsewhere: boolean;
    /**
     * Who the run is started for: the command center's manager, or the user's own press of a system analysis's Implement right away
     * @type {string}
     * @memberof CommandCenterStartOneOf
     */
    startedBy: CommandCenterStartOneOfStartedByEnum;
}


/**
 * @export
 */
export const CommandCenterStartOneOfKindEnum = {
    Card: 'card'
} as const;
export type CommandCenterStartOneOfKindEnum = typeof CommandCenterStartOneOfKindEnum[keyof typeof CommandCenterStartOneOfKindEnum];

/**
 * @export
 */
export const CommandCenterStartOneOfStartedByEnum = {
    Manager: 'manager',
    User: 'user'
} as const;
export type CommandCenterStartOneOfStartedByEnum = typeof CommandCenterStartOneOfStartedByEnum[keyof typeof CommandCenterStartOneOfStartedByEnum];

/**
 * 
 * @export
 * @interface CommandCenterStartOneOf1
 */
export interface CommandCenterStartOneOf1 {
    /**
     * A thread with no board card, started in its project's folder
     * @type {string}
     * @memberof CommandCenterStartOneOf1
     */
    kind: CommandCenterStartOneOf1KindEnum;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartOneOf1
     */
    startId: string;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartOneOf1
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterStartOneOf1
     */
    title: string;
    /**
     * The project's folder, where the thread runs
     * @type {string}
     * @memberof CommandCenterStartOneOf1
     */
    folder: string;
    /**
     * Who the run is started for: the command center's manager, or the user's own press of a system analysis's Implement right away
     * @type {string}
     * @memberof CommandCenterStartOneOf1
     */
    startedBy: CommandCenterStartOneOf1StartedByEnum;
}


/**
 * @export
 */
export const CommandCenterStartOneOf1KindEnum = {
    Thread: 'thread'
} as const;
export type CommandCenterStartOneOf1KindEnum = typeof CommandCenterStartOneOf1KindEnum[keyof typeof CommandCenterStartOneOf1KindEnum];

/**
 * @export
 */
export const CommandCenterStartOneOf1StartedByEnum = {
    Manager: 'manager',
    User: 'user'
} as const;
export type CommandCenterStartOneOf1StartedByEnum = typeof CommandCenterStartOneOf1StartedByEnum[keyof typeof CommandCenterStartOneOf1StartedByEnum];

/**
 * 
 * @export
 * @interface CommandCenterStartsDto
 */
export interface CommandCenterStartsDto {
    /**
     * 
     * @type {Array<CommandCenterStart>}
     * @memberof CommandCenterStartsDto
     */
    starts: Array<CommandCenterStart>;
}
/**
 * 
 * @export
 * @interface CommandCenterTaskRef
 */
export interface CommandCenterTaskRef {
    /**
     * 
     * @type {string}
     * @memberof CommandCenterTaskRef
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterTaskRef
     */
    identifier: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterTaskRef
     */
    title: string;
    /**
     * 
     * @type {TaskStatus}
     * @memberof CommandCenterTaskRef
     */
    status: TaskStatus;
}


/**
 * 
 * @export
 * @interface CommandCenterThreadStartState
 */
export interface CommandCenterThreadStartState {
    /**
     * 
     * @type {string}
     * @memberof CommandCenterThreadStartState
     */
    startId: string;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterThreadStartState
     */
    state: CommandCenterThreadStartStateStateEnum;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterThreadStartState
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CommandCenterThreadStartState
     */
    failure: string | null;
}


/**
 * @export
 */
export const CommandCenterThreadStartStateStateEnum = {
    Waiting: 'waiting',
    Approved: 'approved',
    Started: 'started',
    Declined: 'declined',
    Failed: 'failed'
} as const;
export type CommandCenterThreadStartStateStateEnum = typeof CommandCenterThreadStartStateStateEnum[keyof typeof CommandCenterThreadStartStateStateEnum];


/**
 * 
 * @export
 */
export const CommitAttributionMode = {
    Off: 'off',
    Coauthor: 'coauthor',
    Author: 'author'
} as const;
export type CommitAttributionMode = typeof CommitAttributionMode[keyof typeof CommitAttributionMode];

/**
 * 
 * @export
 * @interface ConfigDirPin
 */
export interface ConfigDirPin {
    /**
     * The config directory the CLI will actually use
     * @type {string}
     * @memberof ConfigDirPin
     */
    effective: string;
    /**
     * The settings file that pinned it — a path the user can open
     * @type {string}
     * @memberof ConfigDirPin
     */
    source: string;
}
/**
 * 
 * @export
 * @interface ContextBreakdown
 */
export interface ContextBreakdown {
    /**
     * 
     * @type {Array<ContextCategory>}
     * @memberof ContextBreakdown
     */
    categories: Array<ContextCategory>;
    /**
     * 
     * @type {number}
     * @memberof ContextBreakdown
     */
    totalTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ContextBreakdown
     */
    maxTokens: number | null;
    /**
     * 
     * @type {string}
     * @memberof ContextBreakdown
     */
    model: string | null;
    /**
     * 
     * @type {number}
     * @memberof ContextBreakdown
     */
    autoCompactAtTokens: number | null;
    /**
     * 
     * @type {boolean}
     * @memberof ContextBreakdown
     */
    autoCompactEnabled: boolean | null;
    /**
     * 
     * @type {Array<ContextMemoryFile>}
     * @memberof ContextBreakdown
     */
    memoryFiles: Array<ContextMemoryFile>;
    /**
     * 
     * @type {Array<ContextServer>}
     * @memberof ContextBreakdown
     */
    servers: Array<ContextServer>;
    /**
     * 
     * @type {ContextLastRequest}
     * @memberof ContextBreakdown
     */
    lastRequest?: ContextLastRequest | null;
}
/**
 * 
 * @export
 * @interface ContextCategory
 */
export interface ContextCategory {
    /**
     * the CLI's own name for this part of the window
     * @type {string}
     * @memberof ContextCategory
     */
    name: string;
    /**
     * 
     * @type {number}
     * @memberof ContextCategory
     */
    tokens: number;
    /**
     * available but not loaded, and so NOT counted in totalTokens — rendering it in the same bar reports a window several times fuller than it is
     * @type {boolean}
     * @memberof ContextCategory
     */
    deferred: boolean;
    /**
     * room the CLI holds back (claude’s autocompact buffer), not content of the request and NOT counted in totalTokens
     * @type {boolean}
     * @memberof ContextCategory
     */
    reserve: boolean;
}
/**
 * 
 * @export
 * @interface ContextLastRequest
 */
export interface ContextLastRequest {
    /**
     * input sent fresh, cache excluded
     * @type {number}
     * @memberof ContextLastRequest
     */
    inputTokens: number;
    /**
     * input read from the prompt cache
     * @type {number}
     * @memberof ContextLastRequest
     */
    cachedInputTokens: number;
    /**
     * input newly written to the prompt cache
     * @type {number}
     * @memberof ContextLastRequest
     */
    cacheWriteInputTokens: number;
    /**
     * what the model produced, reasoning included
     * @type {number}
     * @memberof ContextLastRequest
     */
    outputTokens: number;
    /**
     * the share of outputTokens spent reasoning
     * @type {number}
     * @memberof ContextLastRequest
     */
    reasoningOutputTokens: number;
}
/**
 * 
 * @export
 * @interface ContextMemoryFile
 */
export interface ContextMemoryFile {
    /**
     * 
     * @type {string}
     * @memberof ContextMemoryFile
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof ContextMemoryFile
     */
    kind: string | null;
    /**
     * 
     * @type {number}
     * @memberof ContextMemoryFile
     */
    tokens: number | null;
}
/**
 * 
 * @export
 * @interface ContextServer
 */
export interface ContextServer {
    /**
     * 
     * @type {string}
     * @memberof ContextServer
     */
    name: string;
    /**
     * 
     * @type {number}
     * @memberof ContextServer
     */
    tokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof ContextServer
     */
    toolCount: number;
    /**
     * how many of them are actually in the window right now
     * @type {number}
     * @memberof ContextServer
     */
    loadedToolCount: number;
    /**
     * 
     * @type {number}
     * @memberof ContextServer
     */
    loadedTokens: number | null;
}
/**
 * 
 * @export
 * @interface CopyChatFileDto
 */
export interface CopyChatFileDto {
    /**
     * 
     * @type {string}
     * @memberof CopyChatFileDto
     */
    path: string;
    /**
     * What the file goes along with: given again for the same, it is kept once, under one path
     * @type {string}
     * @memberof CopyChatFileDto
     */
    once?: string;
}
/**
 * 
 * @export
 * @interface CopyPageDto
 */
export interface CopyPageDto {
    /**
     * 
     * @type {number}
     * @memberof CopyPageDto
     */
    format: number;
    /**
     * 
     * @type {Array<{ [key: string]: CopyPageDtoItemsInnerValue; }>}
     * @memberof CopyPageDto
     */
    items: Array<{ [key: string]: CopyPageDtoItemsInnerValue; }>;
    /**
     * Rows after these are written already
     * @type {boolean}
     * @memberof CopyPageDto
     */
    more: boolean;
    /**
     * The rows asked for again
     * @type {Array<{ [key: string]: CopyPageDtoItemsInnerValue; }>}
     * @memberof CopyPageDto
     */
    rewritten: Array<{ [key: string]: CopyPageDtoItemsInnerValue; }>;
    /**
     * 
     * @type {Array<CopyPageDtoMessagesInner>}
     * @memberof CopyPageDto
     */
    messages: Array<CopyPageDtoMessagesInner> | null;
    /**
     * 
     * @type {{ [key: string]: CopyPageDtoItemsInnerValue; }}
     * @memberof CopyPageDto
     */
    run: { [key: string]: CopyPageDtoItemsInnerValue; };
    /**
     * The chat’s row as listed
     * @type {{ [key: string]: any; }}
     * @memberof CopyPageDto
     */
    wire: { [key: string]: any; };
    /**
     * 
     * @type {Array<CopyPageDtoTablesInner>}
     * @memberof CopyPageDto
     */
    tables: Array<CopyPageDtoTablesInner> | null;
    /**
     * 
     * @type {Array<CopyPageDtoFilesInner>}
     * @memberof CopyPageDto
     */
    files: Array<CopyPageDtoFilesInner> | null;
}
/**
 * 
 * @export
 * @interface CopyPageDtoFilesInner
 */
export interface CopyPageDtoFilesInner {
    /**
     * 
     * @type {string}
     * @memberof CopyPageDtoFilesInner
     */
    path: string;
    /**
     * 
     * @type {number}
     * @memberof CopyPageDtoFilesInner
     */
    size: number;
    /**
     * 
     * @type {string}
     * @memberof CopyPageDtoFilesInner
     */
    stamp: string;
}
/**
 * 
 * @export
 * @interface CopyPageDtoItemsInnerValue
 */
export interface CopyPageDtoItemsInnerValue {
}
/**
 * 
 * @export
 * @interface CopyPageDtoMessagesInner
 */
export interface CopyPageDtoMessagesInner {
    /**
     * 
     * @type {number}
     * @memberof CopyPageDtoMessagesInner
     */
    seq: number;
    /**
     * 
     * @type {string}
     * @memberof CopyPageDtoMessagesInner
     */
    digest: string;
}
/**
 * 
 * @export
 * @interface CopyPageDtoTablesInner
 */
export interface CopyPageDtoTablesInner {
    /**
     * 
     * @type {string}
     * @memberof CopyPageDtoTablesInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof CopyPageDtoTablesInner
     */
    digest: string;
    /**
     * 
     * @type {Array<{ [key: string]: CopyPageDtoItemsInnerValue; }>}
     * @memberof CopyPageDtoTablesInner
     */
    rows: Array<{ [key: string]: CopyPageDtoItemsInnerValue; }>;
}
/**
 * 
 * @export
 * @interface CopyPluginMcpServerDto
 */
export interface CopyPluginMcpServerDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof CopyPluginMcpServerDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof CopyPluginMcpServerDto
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof CopyPluginMcpServerDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof CopyPluginMcpServerDto
     */
    plugin: string;
    /**
     * 
     * @type {string}
     * @memberof CopyPluginMcpServerDto
     */
    server: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof CopyPluginMcpServerDto
     */
    variables: { [key: string]: string; };
}


/**
 * 
 * @export
 * @interface CopyRequestDto
 */
export interface CopyRequestDto {
    /**
     * 
     * @type {number}
     * @memberof CopyRequestDto
     */
    format: number;
    /**
     * 
     * @type {number}
     * @memberof CopyRequestDto
     */
    afterSeq: number;
    /**
     * Digest of the user’s messages up to afterSeq, as the copy holds them
     * @type {string}
     * @memberof CopyRequestDto
     */
    messages: string;
    /**
     * Rows asked for again, by number
     * @type {Array<number>}
     * @memberof CopyRequestDto
     */
    rows?: Array<number>;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof CopyRequestDto
     */
    tables: { [key: string]: string; } | null;
}
/**
 * 
 * @export
 * @interface CreateBasedTeamDto
 */
export interface CreateBasedTeamDto {
    /**
     * Human-readable team name
     * @type {string}
     * @memberof CreateBasedTeamDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof CreateBasedTeamDto
     */
    projectId: string | null;
}
/**
 * 
 * @export
 * @interface CreateChatDto
 */
export interface CreateChatDto {
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    runId?: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof CreateChatDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof CreateChatDto
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    title?: string;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof CreateChatDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof CreateChatDto
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof CreateChatDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof CreateChatDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * `machine:<id>`: a machine of Settings → Machines. Absent: this Mac
     * @type {string}
     * @memberof CreateChatDto
     */
    location?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    resumeSessionId?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    projectId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateChatDto
     */
    firstMessage?: string;
}


/**
 * 
 * @export
 * @interface CreateKnowledgeDto
 */
export interface CreateKnowledgeDto {
    /**
     * 
     * @type {string}
     * @memberof CreateKnowledgeDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof CreateKnowledgeDto
     */
    whenToRead: string;
    /**
     * 
     * @type {string}
     * @memberof CreateKnowledgeDto
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof CreateKnowledgeDto
     */
    handle?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateKnowledgeDto
     */
    place: string;
    /**
     * The id the record takes, chosen by the client; the same request sent again under it is answered with the record it made
     * @type {string}
     * @memberof CreateKnowledgeDto
     */
    id?: string;
    /**
     * Ids the same draft was sent under before it was changed; while a record one of them made stands, that record is the answer and nothing is made or written
     * @type {Array<string>}
     * @memberof CreateKnowledgeDto
     */
    earlierIds?: Array<string>;
}
/**
 * 
 * @export
 * @interface CreateLabelInstructionDto
 */
export interface CreateLabelInstructionDto {
    /**
     * What `label` names; absent is a label
     * @type {InstructionKind}
     * @memberof CreateLabelInstructionDto
     */
    kind?: InstructionKind;
    /**
     * 
     * @type {string}
     * @memberof CreateLabelInstructionDto
     */
    label: string;
    /**
     * 
     * @type {string}
     * @memberof CreateLabelInstructionDto
     */
    projectId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateLabelInstructionDto
     */
    instructions: string;
}


/**
 * 
 * @export
 * @interface CreateMemoryDto
 */
export interface CreateMemoryDto {
    /**
     * 
     * @type {string}
     * @memberof CreateMemoryDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof CreateMemoryDto
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof CreateMemoryDto
     */
    type: CreateMemoryDtoTypeEnum;
    /**
     * 
     * @type {string}
     * @memberof CreateMemoryDto
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateMemoryDto
     */
    teamSlug?: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof CreateMemoryDto
     */
    notDuplicateOf?: Array<string>;
}


/**
 * @export
 */
export const CreateMemoryDtoTypeEnum = {
    User: 'user',
    Feedback: 'feedback',
    Project: 'project',
    Reference: 'reference'
} as const;
export type CreateMemoryDtoTypeEnum = typeof CreateMemoryDtoTypeEnum[keyof typeof CreateMemoryDtoTypeEnum];

/**
 * 
 * @export
 * @interface CreateProjectDto
 */
export interface CreateProjectDto {
    /**
     * 
     * @type {string}
     * @memberof CreateProjectDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof CreateProjectDto
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof CreateProjectDto
     */
    groupId?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateProjectDto
     */
    description?: string;
    /**
     * 
     * @type {Array<ProjectInstructionBlock>}
     * @memberof CreateProjectDto
     */
    instructionBlocks?: Array<ProjectInstructionBlock>;
    /**
     * 
     * @type {string}
     * @memberof CreateProjectDto
     */
    teamSlug?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateProjectDto
     */
    agentId?: string;
    /**
     * 
     * @type {boolean}
     * @memberof CreateProjectDto
     */
    createWorktree?: boolean;
    /**
     * 
     * @type {string}
     * @memberof CreateProjectDto
     */
    location?: string;
    /**
     * 
     * @type {TaskSource}
     * @memberof CreateProjectDto
     */
    provider?: TaskSource;
    /**
     * 
     * @type {boolean}
     * @memberof CreateProjectDto
     */
    autopilotEnabled?: boolean;
    /**
     * 
     * @type {CreateProjectDtoAutopilotIntakeStatus}
     * @memberof CreateProjectDto
     */
    autopilotIntakeStatus?: CreateProjectDtoAutopilotIntakeStatus;
    /**
     * 
     * @type {number}
     * @memberof CreateProjectDto
     */
    autopilotMaxConcurrent?: number;
}



/**
 * 
 * @export
 */
export const CreateProjectDtoAutopilotIntakeStatus = {
    Backlog: 'backlog',
    Todo: 'todo',
    InProgress: 'in_progress',
    InReview: 'in_review',
    Failed: 'failed'
} as const;
export type CreateProjectDtoAutopilotIntakeStatus = typeof CreateProjectDtoAutopilotIntakeStatus[keyof typeof CreateProjectDtoAutopilotIntakeStatus];

/**
 * 
 * @export
 * @interface CreateReviewCommentDto
 */
export interface CreateReviewCommentDto {
    /**
     * 
     * @type {string}
     * @memberof CreateReviewCommentDto
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof CreateReviewCommentDto
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof CreateReviewCommentDto
     */
    pullRequest?: string | null;
    /**
     * 
     * @type {ReviewCommentSide}
     * @memberof CreateReviewCommentDto
     */
    side: ReviewCommentSide;
    /**
     * 
     * @type {number}
     * @memberof CreateReviewCommentDto
     */
    startLine?: number | null;
    /**
     * 
     * @type {number}
     * @memberof CreateReviewCommentDto
     */
    endLine?: number | null;
    /**
     * 
     * @type {string}
     * @memberof CreateReviewCommentDto
     */
    quote: string;
    /**
     * 
     * @type {ReviewCommentContext}
     * @memberof CreateReviewCommentDto
     */
    context?: ReviewCommentContext | null;
    /**
     * 
     * @type {string}
     * @memberof CreateReviewCommentDto
     */
    body: string;
}


/**
 * 
 * @export
 * @interface CreateRunGoalDto
 */
export interface CreateRunGoalDto {
    /**
     * 
     * @type {string}
     * @memberof CreateRunGoalDto
     */
    text: string;
    /**
     * 
     * @type {CreateRunGoalDtoRunGoalCheckInput}
     * @memberof CreateRunGoalDto
     */
    check?: CreateRunGoalDtoRunGoalCheckInput;
}
/**
 * 
 * @export
 * @interface CreateRunGoalDtoRunGoalCheckInput
 */
export interface CreateRunGoalDtoRunGoalCheckInput {
    /**
     * Absent is a command
     * @type {GoalCheckKind}
     * @memberof CreateRunGoalDtoRunGoalCheckInput
     */
    kind?: GoalCheckKind;
    /**
     * Required for a command, refused for every other kind
     * @type {string}
     * @memberof CreateRunGoalDtoRunGoalCheckInput
     */
    command?: string;
    /**
     * Inside the chat's folder or a worktree the chat works in; absent is the chat's folder, or the check's own when the command stays
     * @type {string}
     * @memberof CreateRunGoalDtoRunGoalCheckInput
     */
    folder?: string;
    /**
     * 
     * @type {number}
     * @memberof CreateRunGoalDtoRunGoalCheckInput
     */
    timeoutMinutes?: number;
    /**
     * The proof holds however the code changes. Absent: off for a new command, as it was for the same one
     * @type {boolean}
     * @memberof CreateRunGoalDtoRunGoalCheckInput
     */
    neverStale?: boolean;
}


/**
 * 
 * @export
 * @interface CreateRunGroupDto
 */
export interface CreateRunGroupDto {
    /**
     * The id the record takes, chosen by the client; the same request sent again under it is answered with the record it made
     * @type {string}
     * @memberof CreateRunGroupDto
     */
    id?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateRunGroupDto
     */
    name: string;
    /**
     * 
     * @type {RunGroupColor}
     * @memberof CreateRunGroupDto
     */
    color?: RunGroupColor;
    /**
     * 
     * @type {string}
     * @memberof CreateRunGroupDto
     */
    autoCwd?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateRunGroupDto
     */
    autoTeamId?: string;
}


/**
 * 
 * @export
 * @interface CreateSavedAgentDto
 */
export interface CreateSavedAgentDto {
    /**
     * An agent of its own; leave out with basedOn
     * @type {SavedAgent}
     * @memberof CreateSavedAgentDto
     */
    agent?: SavedAgent;
    /**
     * 
     * @type {string}
     * @memberof CreateSavedAgentDto
     */
    basedOn?: string;
    /**
     * The name of an agent based on another
     * @type {string}
     * @memberof CreateSavedAgentDto
     */
    name?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateSavedAgentDto
     */
    projectId?: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof CreateSavedAgentDto
     */
    callable?: boolean;
    /**
     * 
     * @type {string}
     * @memberof CreateSavedAgentDto
     */
    location?: string | null;
}
/**
 * 
 * @export
 * @interface CreateScheduleDto
 */
export interface CreateScheduleDto {
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDto
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDto
     */
    prompt: string;
    /**
     * 
     * @type {CreateScheduleDtoTarget}
     * @memberof CreateScheduleDto
     */
    target?: CreateScheduleDtoTarget;
    /**
     * 
     * @type {ScheduleRepeat}
     * @memberof CreateScheduleDto
     */
    repeat: ScheduleRepeat;
    /**
     * 
     * @type {boolean}
     * @memberof CreateScheduleDto
     */
    enabled?: boolean;
    /**
     * The id the record takes, chosen by the client; the same request sent again under it is answered with the record it made
     * @type {string}
     * @memberof CreateScheduleDto
     */
    id?: string;
    /**
     * Ids the same draft was sent under before it was changed; while a record one of them made stands, that record is the answer and nothing is made or written
     * @type {Array<string>}
     * @memberof CreateScheduleDto
     */
    earlierIds?: Array<string>;
}
/**
 * Who runs it; anything left out falls back to the project. Approval defaults to auto
 * @export
 * @interface CreateScheduleDtoTarget
 */
export interface CreateScheduleDtoTarget {
    /**
     * 
     * @type {AgentKind}
     * @memberof CreateScheduleDtoTarget
     */
    agentKind?: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDtoTarget
     */
    teamSlug?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDtoTarget
     */
    agentId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDtoTarget
     */
    model?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDtoTarget
     */
    effort?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDtoTarget
     */
    contextWindow?: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof CreateScheduleDtoTarget
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof CreateScheduleDtoTarget
     */
    approval?: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDtoTarget
     */
    configDir?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateScheduleDtoTarget
     */
    location?: string | null;
}


/**
 * 
 * @export
 * @interface CreateShareDto
 */
export interface CreateShareDto {
    /**
     * 
     * @type {string}
     * @memberof CreateShareDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof CreateShareDto
     */
    artifactId: string;
    /**
     * 
     * @type {string}
     * @memberof CreateShareDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof CreateShareDto
     */
    destinationId?: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof CreateShareDto
     */
    themeVars?: { [key: string]: string; };
}
/**
 * 
 * @export
 * @interface CreateTaskDto
 */
export interface CreateTaskDto {
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    projectId: string;
    /**
     * Absent is `task`
     * @type {TaskType}
     * @memberof CreateTaskDto
     */
    type?: TaskType;
    /**
     * The epic of the same project the card belongs to
     * @type {string}
     * @memberof CreateTaskDto
     */
    parentId?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    description?: string;
    /**
     * 
     * @type {TaskStatus}
     * @memberof CreateTaskDto
     */
    status?: TaskStatus;
    /**
     * 
     * @type {Array<string>}
     * @memberof CreateTaskDto
     */
    labels?: Array<string>;
    /**
     * Ids of cards of the same project this card waits on; the autopilot starts it only once all are done
     * @type {Array<string>}
     * @memberof CreateTaskDto
     */
    blockedBy?: Array<string>;
    /**
     * 
     * @type {TaskPriority}
     * @memberof CreateTaskDto
     */
    priority?: TaskPriority;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    dueDate?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    folder?: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof CreateTaskDto
     */
    agentKind?: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof CreateTaskDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof CreateTaskDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    teamSlug?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    agentId?: string;
    /**
     * 
     * @type {boolean}
     * @memberof CreateTaskDto
     */
    createWorktree?: boolean;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    location?: string;
    /**
     * 
     * @type {TaskSource}
     * @memberof CreateTaskDto
     */
    source?: TaskSource;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskDto
     */
    sourceRef?: string;
    /**
     * The id the record takes, chosen by the client; the same request sent again under it is answered with the record it made
     * @type {string}
     * @memberof CreateTaskDto
     */
    id?: string;
    /**
     * Ids the same draft was sent under before it was changed; while a record one of them made stands, that record is the answer and nothing is made or written
     * @type {Array<string>}
     * @memberof CreateTaskDto
     */
    earlierIds?: Array<string>;
}


/**
 * 
 * @export
 * @interface CreateTaskViewDto
 */
export interface CreateTaskViewDto {
    /**
     * The id the record takes, chosen by the client; the same request sent again under it is answered with the record it made
     * @type {string}
     * @memberof CreateTaskViewDto
     */
    id?: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskViewDto
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTaskViewDto
     */
    name: string;
    /**
     * 
     * @type {CreateTaskViewDtoTaskViewFilter}
     * @memberof CreateTaskViewDto
     */
    filter: CreateTaskViewDtoTaskViewFilter;
}
/**
 * 
 * @export
 * @interface CreateTaskViewDtoTaskViewFilter
 */
export interface CreateTaskViewDtoTaskViewFilter {
    /**
     * 
     * @type {Array<TaskType>}
     * @memberof CreateTaskViewDtoTaskViewFilter
     */
    types: Array<TaskType>;
    /**
     * 
     * @type {Array<string>}
     * @memberof CreateTaskViewDtoTaskViewFilter
     */
    labels: Array<string>;
    /**
     * Only what waits for the user
     * @type {boolean}
     * @memberof CreateTaskViewDtoTaskViewFilter
     */
    waiting: boolean;
    /**
     * 
     * @type {Array<string>}
     * @memberof CreateTaskViewDtoTaskViewFilter
     */
    sources?: Array<CreateTaskViewDtoTaskViewFilterSourcesEnum>;
}


/**
 * @export
 */
export const CreateTaskViewDtoTaskViewFilterSourcesEnum = {
    Linear: 'linear',
    Jira: 'jira',
    Geniro: 'geniro'
} as const;
export type CreateTaskViewDtoTaskViewFilterSourcesEnum = typeof CreateTaskViewDtoTaskViewFilterSourcesEnum[keyof typeof CreateTaskViewDtoTaskViewFilterSourcesEnum];

/**
 * 
 * @export
 * @interface CreateTeamDto
 */
export interface CreateTeamDto {
    /**
     * 
     * @type {string}
     * @memberof CreateTeamDto
     */
    slug?: string;
    /**
     * 
     * @type {Team}
     * @memberof CreateTeamDto
     */
    team: Team;
}
/**
 * 
 * @export
 * @interface CreateTeamOfAgentsDto
 */
export interface CreateTeamOfAgentsDto {
    /**
     * 
     * @type {CreateTeamOfAgentsDtoOwnTeamDefinition}
     * @memberof CreateTeamOfAgentsDto
     */
    definition: CreateTeamOfAgentsDtoOwnTeamDefinition;
}
/**
 * 
 * @export
 * @interface CreateTeamOfAgentsDtoOwnTeamDefinition
 */
export interface CreateTeamOfAgentsDtoOwnTeamDefinition {
    /**
     * Human-readable team name
     * @type {string}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    description?: string;
    /**
     * 
     * @type {Array<InstructionBlock>}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    instructionBlocks: Array<InstructionBlock>;
    /**
     * The team's stage graph: the steps every run walks, in order, e.g. investigation → implementation | fix → review. Every member of a run sees it and moves it with move_stage. Omitted = the team has no stages
     * @type {Array<TeamStage>}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    stages?: Array<TeamStage>;
    /**
     * Whether this team's runs are offered lessons reflections; omitted = inherit the project's and the app's setting. The app's Off always wins
     * @type {LessonOverride}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    lessons?: LessonOverride;
    /**
     * How this team's members mark the commits their agents make; omitted = the app's setting. A project's own choice wins over it
     * @type {CommitAttributionMode}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    commitAttribution?: CommitAttributionMode;
    /**
     * The one project it lives in; omitted = every project
     * @type {string}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    project?: string;
    /**
     * The team it was based on before it was made independent: in its project it still stands instead of it
     * @type {string}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    insteadOf?: string;
    /**
     * Member that takes the first message
     * @type {string}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    lead: string;
    /**
     * 
     * @type {Array<CreateTeamOfAgentsDtoTeamMemberRef>}
     * @memberof CreateTeamOfAgentsDtoOwnTeamDefinition
     */
    members: Array<CreateTeamOfAgentsDtoTeamMemberRef>;
}


/**
 * 
 * @export
 * @interface CreateTeamOfAgentsDtoTeamMemberRef
 */
export interface CreateTeamOfAgentsDtoTeamMemberRef {
    /**
     * Unique member id within the team
     * @type {string}
     * @memberof CreateTeamOfAgentsDtoTeamMemberRef
     */
    id: string;
    /**
     * Id of the saved agent it is
     * @type {string}
     * @memberof CreateTeamOfAgentsDtoTeamMemberRef
     */
    uses: string;
    /**
     * What differs about it in this team; omitted = the agent as it is
     * @type {TeamOverlayMember}
     * @memberof CreateTeamOfAgentsDtoTeamMemberRef
     */
    changes?: TeamOverlayMember;
}
/**
 * 
 * @export
 * @interface CreateTriggerDto
 */
export interface CreateTriggerDto {
    /**
     * 
     * @type {TriggerSource}
     * @memberof CreateTriggerDto
     */
    source: TriggerSource;
    /**
     * 
     * @type {string}
     * @memberof CreateTriggerDto
     */
    teamSlug: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTriggerDto
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTriggerDto
     */
    place: string;
    /**
     * 
     * @type {string}
     * @memberof CreateTriggerDto
     */
    placeName: string;
    /**
     * 
     * @type {boolean}
     * @memberof CreateTriggerDto
     */
    enabled?: boolean;
}


/**
 * 
 * @export
 * @interface CreateUserItemDto
 */
export interface CreateUserItemDto {
    /**
     * 
     * @type {string}
     * @memberof CreateUserItemDto
     */
    text: string;
    /**
     * 
     * @type {UserItemAction}
     * @memberof CreateUserItemDto
     */
    action?: UserItemAction | null;
    /**
     * 
     * @type {string}
     * @memberof CreateUserItemDto
     */
    runId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateUserItemDto
     */
    projectId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof CreateUserItemDto
     */
    prUrl?: string | null;
}



/**
 * 
 * @export
 */
export const DebugChannel = {
    Daemon: 'daemon',
    Transcript: 'transcript',
    AgentStdio: 'agent-stdio',
    Ui: 'ui'
} as const;
export type DebugChannel = typeof DebugChannel[keyof typeof DebugChannel];

/**
 * 
 * @export
 * @interface DebugChannelsDto
 */
export interface DebugChannelsDto {
    /**
     * 
     * @type {Array<DebugChannel>}
     * @memberof DebugChannelsDto
     */
    channels: Array<DebugChannel>;
}

/**
 * 
 * @export
 */
export const DebugLevel = {
    Trace: 'trace',
    Debug: 'debug',
    Info: 'info',
    Warn: 'warn',
    Error: 'error'
} as const;
export type DebugLevel = typeof DebugLevel[keyof typeof DebugLevel];

/**
 * 
 * @export
 * @interface DebugLogPageDto
 */
export interface DebugLogPageDto {
    /**
     * 
     * @type {Array<DebugLogPageDtoEntriesInner>}
     * @memberof DebugLogPageDto
     */
    entries: Array<DebugLogPageDtoEntriesInner>;
    /**
     * 
     * @type {number}
     * @memberof DebugLogPageDto
     */
    lastSeq: number;
    /**
     * 
     * @type {number}
     * @memberof DebugLogPageDto
     */
    dropped: number;
    /**
     * 
     * @type {Array<DebugChannel>}
     * @memberof DebugLogPageDto
     */
    channels: Array<DebugChannel>;
    /**
     * 
     * @type {string}
     * @memberof DebugLogPageDto
     */
    filePath: string | null;
}
/**
 * 
 * @export
 * @interface DebugLogPageDtoEntriesInner
 */
export interface DebugLogPageDtoEntriesInner {
    /**
     * Monotonic within one daemon launch
     * @type {number}
     * @memberof DebugLogPageDtoEntriesInner
     */
    seq: number;
    /**
     * ISO timestamp
     * @type {string}
     * @memberof DebugLogPageDtoEntriesInner
     */
    at: string;
    /**
     * 
     * @type {DebugChannel}
     * @memberof DebugLogPageDtoEntriesInner
     */
    channel: DebugChannel;
    /**
     * 
     * @type {DebugLevel}
     * @memberof DebugLogPageDtoEntriesInner
     */
    level: DebugLevel;
    /**
     * 
     * @type {string}
     * @memberof DebugLogPageDtoEntriesInner
     */
    message: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof DebugLogPageDtoEntriesInner
     */
    context: { [key: string]: string; } | null;
}


/**
 * 
 * @export
 * @interface DebugSettingsDto
 */
export interface DebugSettingsDto {
    /**
     * 
     * @type {Array<DebugChannel>}
     * @memberof DebugSettingsDto
     */
    channels: Array<DebugChannel>;
}
/**
 * 
 * @export
 * @interface DeclineEpicPlanDto
 */
export interface DeclineEpicPlanDto {
    /**
     * What should change, sent into the thread that made the plan
     * @type {string}
     * @memberof DeclineEpicPlanDto
     */
    answer?: string;
}
/**
 * 
 * @export
 * @interface DeliveredWaitingMessageDto
 */
export interface DeliveredWaitingMessageDto {
    /**
     * 
     * @type {string}
     * @memberof DeliveredWaitingMessageDto
     */
    outcome: DeliveredWaitingMessageDtoOutcomeEnum;
    /**
     * 
     * @type {string}
     * @memberof DeliveredWaitingMessageDto
     */
    reason: DeliveredWaitingMessageDtoReasonEnum | null;
}


/**
 * @export
 */
export const DeliveredWaitingMessageDtoOutcomeEnum = {
    Joined: 'joined',
    Woken: 'woken',
    Waiting: 'waiting'
} as const;
export type DeliveredWaitingMessageDtoOutcomeEnum = typeof DeliveredWaitingMessageDtoOutcomeEnum[keyof typeof DeliveredWaitingMessageDtoOutcomeEnum];

/**
 * @export
 */
export const DeliveredWaitingMessageDtoReasonEnum = {
    RunningTurn: 'running_turn',
    Stopped: 'stopped',
    Failed: 'failed',
    NotStarted: 'not_started',
    Question: 'question',
    SenderOptedOut: 'sender_opted_out',
    ColdAndLarge: 'cold_and_large',
    WakeLimit: 'wake_limit'
} as const;
export type DeliveredWaitingMessageDtoReasonEnum = typeof DeliveredWaitingMessageDtoReasonEnum[keyof typeof DeliveredWaitingMessageDtoReasonEnum];

/**
 * 
 * @export
 * @interface DiagnosticsReportDto
 */
export interface DiagnosticsReportDto {
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDto
     */
    generatedAt: string;
    /**
     * 
     * @type {DiagnosticsReportDtoDaemon}
     * @memberof DiagnosticsReportDto
     */
    daemon: DiagnosticsReportDtoDaemon;
    /**
     * 
     * @type {Array<DiagnosticsReportDtoAgentsInner>}
     * @memberof DiagnosticsReportDto
     */
    agents: Array<DiagnosticsReportDtoAgentsInner>;
    /**
     * 
     * @type {DiagnosticsReportDtoRuns}
     * @memberof DiagnosticsReportDto
     */
    runs: DiagnosticsReportDtoRuns;
    /**
     * 
     * @type {Array<DebugLogPageDtoEntriesInner>}
     * @memberof DiagnosticsReportDto
     */
    recentEntries: Array<DebugLogPageDtoEntriesInner>;
}
/**
 * 
 * @export
 * @interface DiagnosticsReportDtoAgentsInner
 */
export interface DiagnosticsReportDtoAgentsInner {
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoAgentsInner
     */
    kind: string;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoAgentsInner
     */
    binary: string;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoAgentsInner
     */
    version: string | null;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoAgentsInner
     */
    unavailableReason: string | null;
}
/**
 * 
 * @export
 * @interface DiagnosticsReportDtoDaemon
 */
export interface DiagnosticsReportDtoDaemon {
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    version: string;
    /**
     * 
     * @type {number}
     * @memberof DiagnosticsReportDtoDaemon
     */
    pid: number;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    host: string;
    /**
     * 
     * @type {number}
     * @memberof DiagnosticsReportDtoDaemon
     */
    port: number | null;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    startedAt: string;
    /**
     * 
     * @type {number}
     * @memberof DiagnosticsReportDtoDaemon
     */
    uptimeSeconds: number;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    nodeVersion: string;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    platform: string;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    arch: string;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    userDataDir: string;
    /**
     * 
     * @type {string}
     * @memberof DiagnosticsReportDtoDaemon
     */
    logFilePath: string | null;
}
/**
 * 
 * @export
 * @interface DiagnosticsReportDtoRuns
 */
export interface DiagnosticsReportDtoRuns {
    /**
     * 
     * @type {number}
     * @memberof DiagnosticsReportDtoRuns
     */
    total: number;
    /**
     * 
     * @type {number}
     * @memberof DiagnosticsReportDtoRuns
     */
    running: number;
    /**
     * 
     * @type {number}
     * @memberof DiagnosticsReportDtoRuns
     */
    liveTurns: number;
    /**
     * 
     * @type {number}
     * @memberof DiagnosticsReportDtoRuns
     */
    liveSessions: number;
}
/**
 * 
 * @export
 * @interface DigestSignals
 */
export interface DigestSignals {
    /**
     * 
     * @type {number}
     * @memberof DigestSignals
     */
    workFlags: number;
    /**
     * 
     * @type {number}
     * @memberof DigestSignals
     */
    disagreementFlags: number;
    /**
     * 
     * @type {string}
     * @memberof DigestSignals
     */
    outcome: DigestSignalsOutcomeEnum | null;
    /**
     * 
     * @type {number}
     * @memberof DigestSignals
     */
    unmetGoals: number;
    /**
     * 
     * @type {number}
     * @memberof DigestSignals
     */
    refusedApprovals: number;
    /**
     * 
     * @type {number}
     * @memberof DigestSignals
     */
    corrections?: number;
    /**
     * 
     * @type {number}
     * @memberof DigestSignals
     */
    analysisRefusals: number;
    /**
     * 
     * @type {number}
     * @memberof DigestSignals
     */
    failedToolCalls: number;
    /**
     * 
     * @type {FailedToolCallsByKind}
     * @memberof DigestSignals
     */
    failedToolCallsByKind?: FailedToolCallsByKind;
}


/**
 * @export
 */
export const DigestSignalsOutcomeEnum = {
    Failed: 'failed',
    Partial: 'partial'
} as const;
export type DigestSignalsOutcomeEnum = typeof DigestSignalsOutcomeEnum[keyof typeof DigestSignalsOutcomeEnum];

/**
 * 
 * @export
 * @interface DigestThread
 */
export interface DigestThread {
    /**
     * 
     * @type {string}
     * @memberof DigestThread
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof DigestThread
     */
    title: string | null;
    /**
     * 
     * @type {AgentFlagRunKind}
     * @memberof DigestThread
     */
    kind: AgentFlagRunKind;
    /**
     * 
     * @type {string}
     * @memberof DigestThread
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof DigestThread
     */
    projectId: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof DigestThread
     */
    archived: boolean;
    /**
     * 
     * @type {string}
     * @memberof DigestThread
     */
    lastActivityAt: string;
    /**
     * 
     * @type {number}
     * @memberof DigestThread
     */
    score: number;
    /**
     * 
     * @type {DigestSignals}
     * @memberof DigestThread
     */
    signals: DigestSignals;
    /**
     * 
     * @type {Array<DigestThreadFailedToolsInner>}
     * @memberof DigestThread
     */
    failedTools: Array<DigestThreadFailedToolsInner>;
    /**
     * 
     * @type {Array<DigestToolError>}
     * @memberof DigestThread
     */
    geniroToolErrors?: Array<DigestToolError>;
    /**
     * 
     * @type {number}
     * @memberof DigestThread
     */
    snapshotSeq: number;
}


/**
 * 
 * @export
 * @interface DigestThreadFailedToolsInner
 */
export interface DigestThreadFailedToolsInner {
    /**
     * 
     * @type {string}
     * @memberof DigestThreadFailedToolsInner
     */
    tool: string;
    /**
     * 
     * @type {string}
     * @memberof DigestThreadFailedToolsInner
     */
    mcpServer: string | null;
    /**
     * 
     * @type {number}
     * @memberof DigestThreadFailedToolsInner
     */
    failures: number;
}
/**
 * 
 * @export
 * @interface DigestToolError
 */
export interface DigestToolError {
    /**
     * 
     * @type {string}
     * @memberof DigestToolError
     */
    tool: string;
    /**
     * 
     * @type {string}
     * @memberof DigestToolError
     */
    signature: string;
    /**
     * 
     * @type {number}
     * @memberof DigestToolError
     */
    count: number;
    /**
     * 
     * @type {DigestToolErrorExample}
     * @memberof DigestToolError
     */
    example: DigestToolErrorExample;
}
/**
 * 
 * @export
 * @interface DigestToolErrorExample
 */
export interface DigestToolErrorExample {
    /**
     * 
     * @type {string}
     * @memberof DigestToolErrorExample
     */
    runId: string;
    /**
     * 
     * @type {number}
     * @memberof DigestToolErrorExample
     */
    seq: number;
}
/**
 * 
 * @export
 * @interface DismissThreadDoneDto
 */
export interface DismissThreadDoneDto {
    /**
     * The manager chat seq of the Done row whose card is dismissed; left out, every Done row of the thread written so far is
     * @type {number}
     * @memberof DismissThreadDoneDto
     */
    seq?: number;
    /**
     * The board card's finishKey the user saw, read only with no seq: a thread whose finish is another by now is left as it is
     * @type {string}
     * @memberof DismissThreadDoneDto
     */
    finishKey?: string;
}
/**
 * 
 * @export
 * @interface DisplayedPullRequest
 */
export interface DisplayedPullRequest {
    /**
     * GitLab: the namespace, the path minus its last segment
     * @type {string}
     * @memberof DisplayedPullRequest
     */
    owner: string;
    /**
     * GitLab: the project, the last segment of the path
     * @type {string}
     * @memberof DisplayedPullRequest
     */
    repo: string;
    /**
     * 
     * @type {number}
     * @memberof DisplayedPullRequest
     */
    number: number;
    /**
     * 
     * @type {string}
     * @memberof DisplayedPullRequest
     */
    url: string;
    /**
     * 
     * @type {number}
     * @memberof DisplayedPullRequest
     */
    seq: number;
    /**
     * Set on a GitLab merge request; absent means GitHub
     * @type {string}
     * @memberof DisplayedPullRequest
     */
    kind?: DisplayedPullRequestKindEnum;
    /**
     * The GitLab host, with its port
     * @type {string}
     * @memberof DisplayedPullRequest
     */
    host?: string;
    /**
     * The GitLab project path, every group included
     * @type {string}
     * @memberof DisplayedPullRequest
     */
    path?: string;
    /**
     * The run opened it, rather than only touching it
     * @type {boolean}
     * @memberof DisplayedPullRequest
     */
    opened: boolean;
    /**
     * 
     * @type {PullRequestOutcome}
     * @memberof DisplayedPullRequest
     */
    outcome?: PullRequestOutcome | null;
}


/**
 * @export
 */
export const DisplayedPullRequestKindEnum = {
    Github: 'github',
    Gitlab: 'gitlab'
} as const;
export type DisplayedPullRequestKindEnum = typeof DisplayedPullRequestKindEnum[keyof typeof DisplayedPullRequestKindEnum];

/**
 * 
 * @export
 * @interface DueEpicChecksDto
 */
export interface DueEpicChecksDto {
    /**
     * Epics whose tasks are all closed and that the armed autopilot may check as a whole now
     * @type {Array<string>}
     * @memberof DueEpicChecksDto
     */
    epicIds: Array<string>;
}
/**
 * 
 * @export
 * @interface DuePullRequestDto
 */
export interface DuePullRequestDto {
    /**
     * 
     * @type {string}
     * @memberof DuePullRequestDto
     */
    owner: string;
    /**
     * 
     * @type {string}
     * @memberof DuePullRequestDto
     */
    repo: string;
    /**
     * 
     * @type {number}
     * @memberof DuePullRequestDto
     */
    number: number;
    /**
     * 
     * @type {string}
     * @memberof DuePullRequestDto
     */
    url: string;
    /**
     * 
     * @type {string}
     * @memberof DuePullRequestDto
     */
    kind?: DuePullRequestDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof DuePullRequestDto
     */
    host?: string;
    /**
     * 
     * @type {string}
     * @memberof DuePullRequestDto
     */
    path?: string;
}


/**
 * @export
 */
export const DuePullRequestDtoKindEnum = {
    Github: 'github',
    Gitlab: 'gitlab'
} as const;
export type DuePullRequestDtoKindEnum = typeof DuePullRequestDtoKindEnum[keyof typeof DuePullRequestDtoKindEnum];

/**
 * 
 * @export
 * @interface DuePullRequestFollowsDto
 */
export interface DuePullRequestFollowsDto {
    /**
     * 
     * @type {Array<DuePullRequestFollowsDtoFollowsInner>}
     * @memberof DuePullRequestFollowsDto
     */
    follows: Array<DuePullRequestFollowsDtoFollowsInner>;
    /**
     * some pull request is still followed for a thread on the desk, so the daemon is held open between readings
     * @type {boolean}
     * @memberof DuePullRequestFollowsDto
     */
    anyOpen: boolean;
}
/**
 * 
 * @export
 * @interface DuePullRequestFollowsDtoFollowsInner
 */
export interface DuePullRequestFollowsDtoFollowsInner {
    /**
     * 
     * @type {string}
     * @memberof DuePullRequestFollowsDtoFollowsInner
     */
    followId: string;
    /**
     * 
     * @type {ReportPullRequestStandingsDtoReadingsInnerPullRequest}
     * @memberof DuePullRequestFollowsDtoFollowsInner
     */
    pullRequest: ReportPullRequestStandingsDtoReadingsInnerPullRequest;
}
/**
 * 
 * @export
 * @interface DueScheduleFire
 */
export interface DueScheduleFire {
    /**
     * 
     * @type {string}
     * @memberof DueScheduleFire
     */
    fireId: string;
    /**
     * 
     * @type {string}
     * @memberof DueScheduleFire
     */
    scheduleId: string;
    /**
     * 
     * @type {string}
     * @memberof DueScheduleFire
     */
    scheduleName: string;
    /**
     * 
     * @type {string}
     * @memberof DueScheduleFire
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof DueScheduleFire
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof DueScheduleFire
     */
    dueAt: string;
    /**
     * 
     * @type {string}
     * @memberof DueScheduleFire
     */
    branch: string;
    /**
     * Whether its agent works on another machine, so no worktree is cut here
     * @type {boolean}
     * @memberof DueScheduleFire
     */
    elsewhere: boolean;
}
/**
 * 
 * @export
 * @interface DueScheduleFiresDto
 */
export interface DueScheduleFiresDto {
    /**
     * 
     * @type {Array<DueScheduleFire>}
     * @memberof DueScheduleFiresDto
     */
    fires: Array<DueScheduleFire>;
    /**
     * Whether anything can still fire — Electron main holds the daemon open while it can
     * @type {boolean}
     * @memberof DueScheduleFiresDto
     */
    anyEnabled: boolean;
}
/**
 * 
 * @export
 * @interface DueTriggerStart
 */
export interface DueTriggerStart {
    /**
     * 
     * @type {string}
     * @memberof DueTriggerStart
     */
    startId: string;
    /**
     * 
     * @type {string}
     * @memberof DueTriggerStart
     */
    triggerId: string;
    /**
     * 
     * @type {string}
     * @memberof DueTriggerStart
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof DueTriggerStart
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof DueTriggerStart
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof DueTriggerStart
     */
    branch: string;
}
/**
 * 
 * @export
 * @interface DueTriggerStartsDto
 */
export interface DueTriggerStartsDto {
    /**
     * 
     * @type {Array<DueTriggerStart>}
     * @memberof DueTriggerStartsDto
     */
    starts: Array<DueTriggerStart>;
    /**
     * Whether a message can still come in: Electron main holds the daemon open while it can
     * @type {boolean}
     * @memberof DueTriggerStartsDto
     */
    listening: boolean;
}
/**
 * 
 * @export
 * @interface EditLessonDto
 */
export interface EditLessonDto {
    /**
     * 
     * @type {string}
     * @memberof EditLessonDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof EditLessonDto
     */
    rule: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof EditLessonDto
     */
    notDuplicateOf?: Array<string>;
}
/**
 * 
 * @export
 * @interface EditReviewCommentDto
 */
export interface EditReviewCommentDto {
    /**
     * 
     * @type {string}
     * @memberof EditReviewCommentDto
     */
    body?: string;
    /**
     * 
     * @type {string}
     * @memberof EditReviewCommentDto
     */
    status?: EditReviewCommentDtoStatusEnum;
}


/**
 * @export
 */
export const EditReviewCommentDtoStatusEnum = {
    Resolved: 'resolved',
    Sent: 'sent'
} as const;
export type EditReviewCommentDtoStatusEnum = typeof EditReviewCommentDtoStatusEnum[keyof typeof EditReviewCommentDtoStatusEnum];

/**
 * 
 * @export
 * @interface EditRunGoalDto
 */
export interface EditRunGoalDto {
    /**
     * 
     * @type {string}
     * @memberof EditRunGoalDto
     */
    text?: string;
    /**
     * 
     * @type {EditRunGoalDtoRunGoalCheckInput}
     * @memberof EditRunGoalDto
     */
    check?: EditRunGoalDtoRunGoalCheckInput | null;
}
/**
 * 
 * @export
 * @interface EditRunGoalDtoRunGoalCheckInput
 */
export interface EditRunGoalDtoRunGoalCheckInput {
    /**
     * Absent is a command
     * @type {GoalCheckKind}
     * @memberof EditRunGoalDtoRunGoalCheckInput
     */
    kind?: GoalCheckKind;
    /**
     * Required for a command, refused for every other kind
     * @type {string}
     * @memberof EditRunGoalDtoRunGoalCheckInput
     */
    command?: string;
    /**
     * Inside the chat's folder or a worktree the chat works in; absent is the chat's folder, or the check's own when the command stays
     * @type {string}
     * @memberof EditRunGoalDtoRunGoalCheckInput
     */
    folder?: string;
    /**
     * 
     * @type {number}
     * @memberof EditRunGoalDtoRunGoalCheckInput
     */
    timeoutMinutes?: number;
    /**
     * The proof holds however the code changes. Absent: off for a new command, as it was for the same one
     * @type {boolean}
     * @memberof EditRunGoalDtoRunGoalCheckInput
     */
    neverStale?: boolean;
}


/**
 * 
 * @export
 * @interface EmbeddingConfigAckDto
 */
export interface EmbeddingConfigAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingConfigAckDto
     */
    enabled: boolean;
    /**
     * 
     * @type {EmbeddingModelRef}
     * @memberof EmbeddingConfigAckDto
     */
    model: EmbeddingModelRef | null;
    /**
     * 
     * @type {EmbeddingModelRef}
     * @memberof EmbeddingConfigAckDto
     */
    pendingModel: EmbeddingModelRef | null;
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingConfigAckDto
     */
    onBattery: boolean;
    /**
     * 
     * @type {EmbeddingSources}
     * @memberof EmbeddingConfigAckDto
     */
    sources: EmbeddingSources;
    /**
     * 
     * @type {number}
     * @memberof EmbeddingConfigAckDto
     */
    chatWindowDays: number | null;
}
/**
 * 
 * @export
 * @interface EmbeddingConfigDto
 */
export interface EmbeddingConfigDto {
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingConfigDto
     */
    enabled: boolean;
    /**
     * 
     * @type {EmbeddingModelRef}
     * @memberof EmbeddingConfigDto
     */
    model: EmbeddingModelRef | null;
    /**
     * 
     * @type {EmbeddingModelRef}
     * @memberof EmbeddingConfigDto
     */
    pendingModel: EmbeddingModelRef | null;
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingConfigDto
     */
    onBattery: boolean;
    /**
     * 
     * @type {EmbeddingSources}
     * @memberof EmbeddingConfigDto
     */
    sources: EmbeddingSources;
    /**
     * 
     * @type {number}
     * @memberof EmbeddingConfigDto
     */
    chatWindowDays: number | null;
}
/**
 * 
 * @export
 * @interface EmbeddingModelRef
 */
export interface EmbeddingModelRef {
    /**
     * 
     * @type {string}
     * @memberof EmbeddingModelRef
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof EmbeddingModelRef
     */
    revision: string;
    /**
     * 
     * @type {string}
     * @memberof EmbeddingModelRef
     */
    dir: string;
    /**
     * 
     * @type {number}
     * @memberof EmbeddingModelRef
     */
    dim: number;
}
/**
 * 
 * @export
 * @interface EmbeddingSources
 */
export interface EmbeddingSources {
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingSources
     */
    memory: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingSources
     */
    knowledge: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingSources
     */
    chats: boolean;
}
/**
 * 
 * @export
 * @interface EmbeddingStatusDto
 */
export interface EmbeddingStatusDto {
    /**
     * 
     * @type {string}
     * @memberof EmbeddingStatusDto
     */
    state: EmbeddingStatusDtoStateEnum;
    /**
     * 
     * @type {EmbeddingStatusDtoModel}
     * @memberof EmbeddingStatusDto
     */
    model: EmbeddingStatusDtoModel | null;
    /**
     * 
     * @type {EmbeddingStatusDtoPendingModel}
     * @memberof EmbeddingStatusDto
     */
    pendingModel: EmbeddingStatusDtoPendingModel | null;
    /**
     * 
     * @type {EmbeddingStatusDtoCounts}
     * @memberof EmbeddingStatusDto
     */
    counts: EmbeddingStatusDtoCounts;
    /**
     * 
     * @type {number}
     * @memberof EmbeddingStatusDto
     */
    indexBytes: number;
    /**
     * 
     * @type {string}
     * @memberof EmbeddingStatusDto
     */
    failure: string | null;
}


/**
 * @export
 */
export const EmbeddingStatusDtoStateEnum = {
    Off: 'off',
    Loading: 'loading',
    Indexing: 'indexing',
    Ready: 'ready',
    Failed: 'failed'
} as const;
export type EmbeddingStatusDtoStateEnum = typeof EmbeddingStatusDtoStateEnum[keyof typeof EmbeddingStatusDtoStateEnum];

/**
 * 
 * @export
 * @interface EmbeddingStatusDtoCounts
 */
export interface EmbeddingStatusDtoCounts {
    /**
     * 
     * @type {EmbeddingStatusDtoCountsMemory}
     * @memberof EmbeddingStatusDtoCounts
     */
    memory: EmbeddingStatusDtoCountsMemory;
    /**
     * 
     * @type {EmbeddingStatusDtoCountsMemory}
     * @memberof EmbeddingStatusDtoCounts
     */
    knowledge: EmbeddingStatusDtoCountsMemory;
    /**
     * 
     * @type {EmbeddingStatusDtoCountsChats}
     * @memberof EmbeddingStatusDtoCounts
     */
    chats: EmbeddingStatusDtoCountsChats;
}
/**
 * 
 * @export
 * @interface EmbeddingStatusDtoCountsChats
 */
export interface EmbeddingStatusDtoCountsChats {
    /**
     * 
     * @type {number}
     * @memberof EmbeddingStatusDtoCountsChats
     */
    indexed: number;
    /**
     * 
     * @type {number}
     * @memberof EmbeddingStatusDtoCountsChats
     */
    total: number;
    /**
     * 
     * @type {string}
     * @memberof EmbeddingStatusDtoCountsChats
     */
    paused: EmbeddingStatusDtoCountsChatsPausedEnum | null;
}


/**
 * @export
 */
export const EmbeddingStatusDtoCountsChatsPausedEnum = {
    Battery: 'battery'
} as const;
export type EmbeddingStatusDtoCountsChatsPausedEnum = typeof EmbeddingStatusDtoCountsChatsPausedEnum[keyof typeof EmbeddingStatusDtoCountsChatsPausedEnum];

/**
 * 
 * @export
 * @interface EmbeddingStatusDtoCountsMemory
 */
export interface EmbeddingStatusDtoCountsMemory {
    /**
     * 
     * @type {number}
     * @memberof EmbeddingStatusDtoCountsMemory
     */
    indexed: number;
    /**
     * 
     * @type {number}
     * @memberof EmbeddingStatusDtoCountsMemory
     */
    total: number;
}
/**
 * 
 * @export
 * @interface EmbeddingStatusDtoModel
 */
export interface EmbeddingStatusDtoModel {
    /**
     * 
     * @type {string}
     * @memberof EmbeddingStatusDtoModel
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof EmbeddingStatusDtoModel
     */
    revision: string;
}
/**
 * 
 * @export
 * @interface EmbeddingStatusDtoPendingModel
 */
export interface EmbeddingStatusDtoPendingModel {
    /**
     * 
     * @type {string}
     * @memberof EmbeddingStatusDtoPendingModel
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof EmbeddingStatusDtoPendingModel
     */
    revision: string;
    /**
     * 
     * @type {boolean}
     * @memberof EmbeddingStatusDtoPendingModel
     */
    complete: boolean;
}
/**
 * 
 * @export
 * @interface EndPermissionDto
 */
export interface EndPermissionDto {
    /**
     * End it for this thread alone; every thread of it otherwise
     * @type {string}
     * @memberof EndPermissionDto
     */
    runId?: string;
}
/**
 * 
 * @export
 * @interface EpicCheck
 */
export interface EpicCheck {
    /**
     * 
     * @type {string}
     * @memberof EpicCheck
     */
    state: EpicCheckStateEnum;
    /**
     * 
     * @type {string}
     * @memberof EpicCheck
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof EpicCheck
     */
    commit: string | null;
    /**
     * 
     * @type {string}
     * @memberof EpicCheck
     */
    finishedAt: string | null;
}


/**
 * @export
 */
export const EpicCheckStateEnum = {
    Queued: 'queued',
    Running: 'running',
    Finished: 'finished',
    Failed: 'failed',
    Superseded: 'superseded'
} as const;
export type EpicCheckStateEnum = typeof EpicCheckStateEnum[keyof typeof EpicCheckStateEnum];

/**
 * 
 * @export
 * @interface EpicCriterion
 */
export interface EpicCriterion {
    /**
     * 
     * @type {string}
     * @memberof EpicCriterion
     */
    text: string;
    /**
     * 
     * @type {EpicVerdict}
     * @memberof EpicCriterion
     */
    verdict: EpicVerdict | null;
    /**
     * 
     * @type {string}
     * @memberof EpicCriterion
     */
    evidence: string | null;
}


/**
 * 
 * @export
 * @interface EpicDto
 */
export interface EpicDto {
    /**
     * 
     * @type {string}
     * @memberof EpicDto
     */
    taskId: string;
    /**
     * The approved revision a change is based on; 0 before one
     * @type {number}
     * @memberof EpicDto
     */
    revision: number;
    /**
     * 
     * @type {Array<EpicCriterion>}
     * @memberof EpicDto
     */
    doneWhen: Array<EpicCriterion>;
    /**
     * 
     * @type {EpicPlan}
     * @memberof EpicDto
     */
    proposal: EpicPlan | null;
    /**
     * 
     * @type {string}
     * @memberof EpicDto
     */
    lastDeclined: string | null;
    /**
     * 
     * @type {EpicCheck}
     * @memberof EpicDto
     */
    check: EpicCheck | null;
}

/**
 * 
 * @export
 */
export const EpicNeed = {
    Approve: 'approve',
    Check: 'check'
} as const;
export type EpicNeed = typeof EpicNeed[keyof typeof EpicNeed];

/**
 * 
 * @export
 * @interface EpicOfThreadDto
 */
export interface EpicOfThreadDto {
    /**
     * 
     * @type {EpicOfThreadDtoEpic}
     * @memberof EpicOfThreadDto
     */
    epic: EpicOfThreadDtoEpic | null;
}
/**
 * 
 * @export
 * @interface EpicOfThreadDtoEpic
 */
export interface EpicOfThreadDtoEpic {
    /**
     * 
     * @type {string}
     * @memberof EpicOfThreadDtoEpic
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof EpicOfThreadDtoEpic
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof EpicOfThreadDtoEpic
     */
    title: string;
    /**
     * 
     * @type {EpicPhase}
     * @memberof EpicOfThreadDtoEpic
     */
    phase: EpicPhase;
}



/**
 * 
 * @export
 */
export const EpicPhase = {
    Draft: 'draft',
    Planning: 'planning',
    PlanReady: 'plan_ready',
    Working: 'working',
    CheckWaiting: 'check_waiting',
    Checking: 'checking',
    Checked: 'checked',
    Done: 'done',
    Canceled: 'canceled'
} as const;
export type EpicPhase = typeof EpicPhase[keyof typeof EpicPhase];

/**
 * 
 * @export
 * @interface EpicPlan
 */
export interface EpicPlan {
    /**
     * 
     * @type {number}
     * @memberof EpicPlan
     */
    revision: number;
    /**
     * 
     * @type {string}
     * @memberof EpicPlan
     */
    state: EpicPlanStateEnum;
    /**
     * Whether a plan was approved before this one
     * @type {boolean}
     * @memberof EpicPlan
     */
    change: boolean;
    /**
     * 
     * @type {string}
     * @memberof EpicPlan
     */
    note: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof EpicPlan
     */
    doneWhen: Array<string>;
    /**
     * 
     * @type {Array<EpicPlanItem>}
     * @memberof EpicPlan
     */
    items: Array<EpicPlanItem>;
    /**
     * The open tasks the approval cancels
     * @type {Array<EpicPlanCancel>}
     * @memberof EpicPlan
     */
    cancels: Array<EpicPlanCancel>;
    /**
     * 
     * @type {string}
     * @memberof EpicPlan
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof EpicPlan
     */
    createdAt: string;
}


/**
 * @export
 */
export const EpicPlanStateEnum = {
    Proposed: 'proposed',
    Approved: 'approved',
    Declined: 'declined',
    Replaced: 'replaced'
} as const;
export type EpicPlanStateEnum = typeof EpicPlanStateEnum[keyof typeof EpicPlanStateEnum];

/**
 * 
 * @export
 * @interface EpicPlanCancel
 */
export interface EpicPlanCancel {
    /**
     * 
     * @type {string}
     * @memberof EpicPlanCancel
     */
    id: string;
    /**
     * 
     * @type {number}
     * @memberof EpicPlanCancel
     */
    number: number | null;
    /**
     * 
     * @type {string}
     * @memberof EpicPlanCancel
     */
    title: string;
}
/**
 * 
 * @export
 * @interface EpicPlanItem
 */
export interface EpicPlanItem {
    /**
     * What waitsFor names it by: the task id, or the ref of a new one
     * @type {string}
     * @memberof EpicPlanItem
     */
    key: string;
    /**
     * 
     * @type {string}
     * @memberof EpicPlanItem
     */
    taskId: string | null;
    /**
     * 
     * @type {number}
     * @memberof EpicPlanItem
     */
    number: number | null;
    /**
     * 
     * @type {EpicPlanTaskType}
     * @memberof EpicPlanItem
     */
    type: EpicPlanTaskType;
    /**
     * 
     * @type {string}
     * @memberof EpicPlanItem
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof EpicPlanItem
     */
    description: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof EpicPlanItem
     */
    labels: Array<string>;
    /**
     * Keys of the lines it waits for
     * @type {Array<string>}
     * @memberof EpicPlanItem
     */
    waitsFor: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof EpicPlanItem
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof EpicPlanItem
     */
    agentId: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof EpicPlanItem
     */
    agentKind: AgentKind | null;
    /**
     * Whether the approval changes what an existing task waits for
     * @type {boolean}
     * @memberof EpicPlanItem
     */
    changed: boolean;
}



/**
 * 
 * @export
 */
export const EpicPlanTaskType = {
    Feature: 'feature',
    Improvement: 'improvement',
    Bug: 'bug',
    Task: 'task',
    Research: 'research'
} as const;
export type EpicPlanTaskType = typeof EpicPlanTaskType[keyof typeof EpicPlanTaskType];

/**
 * 
 * @export
 * @interface EpicSummary
 */
export interface EpicSummary {
    /**
     * 
     * @type {EpicPhase}
     * @memberof EpicSummary
     */
    phase: EpicPhase;
    /**
     * 
     * @type {EpicNeed}
     * @memberof EpicSummary
     */
    needs: EpicNeed | null;
    /**
     * Its tasks that are done
     * @type {number}
     * @memberof EpicSummary
     */
    done: number;
    /**
     * Its tasks that were not canceled
     * @type {number}
     * @memberof EpicSummary
     */
    total: number;
    /**
     * 
     * @type {EpicSummaryProposal}
     * @memberof EpicSummary
     */
    proposal: EpicSummaryProposal | null;
    /**
     * 
     * @type {number}
     * @memberof EpicSummary
     */
    unmet: number | null;
    /**
     * 
     * @type {number}
     * @memberof EpicSummary
     */
    unchecked: number | null;
    /**
     * 
     * @type {string}
     * @memberof EpicSummary
     */
    runId: string | null;
}


/**
 * 
 * @export
 * @interface EpicSummaryProposal
 */
export interface EpicSummaryProposal {
    /**
     * 
     * @type {number}
     * @memberof EpicSummaryProposal
     */
    revision: number;
    /**
     * The tasks it would create
     * @type {number}
     * @memberof EpicSummaryProposal
     */
    tasks: number;
    /**
     * Whether a plan was approved before this one
     * @type {boolean}
     * @memberof EpicSummaryProposal
     */
    change: boolean;
}

/**
 * 
 * @export
 */
export const EpicVerdict = {
    Met: 'met',
    NotMet: 'not_met',
    NotChecked: 'not_checked'
} as const;
export type EpicVerdict = typeof EpicVerdict[keyof typeof EpicVerdict];

/**
 * 
 * @export
 * @interface ExportLibraryDto
 */
export interface ExportLibraryDto {
    /**
     * 
     * @type {string}
     * @memberof ExportLibraryDto
     */
    kind: ExportLibraryDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof ExportLibraryDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ExportLibraryDto
     */
    path: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof ExportLibraryDto
     */
    documentIds?: Array<string>;
}


/**
 * @export
 */
export const ExportLibraryDtoKindEnum = {
    Agent: 'agent',
    Team: 'team'
} as const;
export type ExportLibraryDtoKindEnum = typeof ExportLibraryDtoKindEnum[keyof typeof ExportLibraryDtoKindEnum];

/**
 * 
 * @export
 * @interface FailedToolCallsByKind
 */
export interface FailedToolCallsByKind {
    /**
     * 
     * @type {number}
     * @memberof FailedToolCallsByKind
     */
    geniro: number;
    /**
     * 
     * @type {number}
     * @memberof FailedToolCallsByKind
     */
    otherMcp: number;
    /**
     * 
     * @type {number}
     * @memberof FailedToolCallsByKind
     */
    shell: number;
}
/**
 * 
 * @export
 * @interface FigureSpread
 */
export interface FigureSpread {
    /**
     * 
     * @type {number}
     * @memberof FigureSpread
     */
    min: number;
    /**
     * 
     * @type {number}
     * @memberof FigureSpread
     */
    median: number;
    /**
     * 
     * @type {number}
     * @memberof FigureSpread
     */
    max: number;
}
/**
 * 
 * @export
 * @interface FindFinishedTasksDto
 */
export interface FindFinishedTasksDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof FindFinishedTasksDto
     */
    taskIds: Array<string>;
}
/**
 * 
 * @export
 * @interface FinishedChatsDto
 */
export interface FinishedChatsDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof FinishedChatsDto
     */
    archived: Array<string>;
    /**
     * No chat here has this number
     * @type {Array<string>}
     * @memberof FinishedChatsDto
     */
    unknown: Array<string>;
}
/**
 * 
 * @export
 * @interface FinishedChatsQueryDto
 */
export interface FinishedChatsQueryDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof FinishedChatsQueryDto
     */
    runIds: Array<string>;
}
/**
 * 
 * @export
 * @interface FinishedScheduleWorktreesDto
 */
export interface FinishedScheduleWorktreesDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof FinishedScheduleWorktreesDto
     */
    finished: Array<string>;
}
/**
 * 
 * @export
 * @interface FinishedScheduleWorktreesQueryDto
 */
export interface FinishedScheduleWorktreesQueryDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof FinishedScheduleWorktreesQueryDto
     */
    fireIds: Array<string>;
}
/**
 * 
 * @export
 * @interface FinishedTasksDto
 */
export interface FinishedTasksDto {
    /**
     * The subset whose work is finished — Done with no run working in it, or no longer a card with no thread working in the worktree it left
     * @type {Array<string>}
     * @memberof FinishedTasksDto
     */
    taskIds: Array<string>;
}
/**
 * 
 * @export
 * @interface FinishedTriggerWorktreesDto
 */
export interface FinishedTriggerWorktreesDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof FinishedTriggerWorktreesDto
     */
    finished: Array<string>;
}
/**
 * 
 * @export
 * @interface FinishedTriggerWorktreesQueryDto
 */
export interface FinishedTriggerWorktreesQueryDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof FinishedTriggerWorktreesQueryDto
     */
    startIds: Array<string>;
}
/**
 * 
 * @export
 * @interface ForgetAllMemoriesDto
 */
export interface ForgetAllMemoriesDto {
    /**
     * 
     * @type {number}
     * @memberof ForgetAllMemoriesDto
     */
    forgotten: number;
}
/**
 * 
 * @export
 * @interface ForgetMemoryBatchDto
 */
export interface ForgetMemoryBatchDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof ForgetMemoryBatchDto
     */
    ids: Array<string>;
    /**
     * Forget an entry the user keeps too: set when the user pressed Forget on that very entry. Otherwise a kept entry is skipped.
     * @type {boolean}
     * @memberof ForgetMemoryBatchDto
     */
    includeKept?: boolean;
}
/**
 * 
 * @export
 * @interface FreshSessionBase
 */
export interface FreshSessionBase {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    memberId: string;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    poolMember: number | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    agent: string | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    model: string | null;
    /**
     * 
     * @type {FreshSessionBaseProject}
     * @memberof FreshSessionBase
     */
    project: FreshSessionBaseProject | null;
    /**
     * Fresh starts the base is the median of
     * @type {number}
     * @memberof FreshSessionBase
     */
    starts: number;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    baseTokens: number | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    baseSource: FreshSessionBaseBaseSourceEnum | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    minTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    maxTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    medianRequests: number | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    firstStartAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    lastStartAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    teamBlockTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    teamBlockShare: number | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    teamBlockUnavailableReason: string | null;
    /**
     * 
     * @type {FreshSessionBaseRepoFiles}
     * @memberof FreshSessionBase
     */
    repoFiles: FreshSessionBaseRepoFiles | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    repoFilesUnavailableReason: string | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    cliRemainderTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBase
     */
    cliRemainderShare: number | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    cliRemainderUnavailableReason: string | null;
    /**
     * 
     * @type {FreshSessionBaseMcpServers}
     * @memberof FreshSessionBase
     */
    mcpServers: FreshSessionBaseMcpServers | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBase
     */
    mcpServersUnavailableReason: string | null;
    /**
     * 
     * @type {FreshSessionContextReading}
     * @memberof FreshSessionBase
     */
    contextReading: FreshSessionContextReading | null;
    /**
     * 
     * @type {Array<FreshSessionBaseNotMeasuredInner>}
     * @memberof FreshSessionBase
     */
    notMeasured: Array<FreshSessionBaseNotMeasuredInner>;
}


/**
 * @export
 */
export const FreshSessionBaseBaseSourceEnum = {
    FirstRequest: 'firstRequest',
    LastRequest: 'lastRequest'
} as const;
export type FreshSessionBaseBaseSourceEnum = typeof FreshSessionBaseBaseSourceEnum[keyof typeof FreshSessionBaseBaseSourceEnum];

/**
 * 
 * @export
 * @interface FreshSessionBaseMcpServers
 */
export interface FreshSessionBaseMcpServers {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBaseMcpServers
     */
    harvestedAt: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof FreshSessionBaseMcpServers
     */
    names: Array<string>;
}
/**
 * 
 * @export
 * @interface FreshSessionBaseNotMeasuredInner
 */
export interface FreshSessionBaseNotMeasuredInner {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBaseNotMeasuredInner
     */
    part: FreshSessionBaseNotMeasuredInnerPartEnum;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBaseNotMeasuredInner
     */
    reason: string;
}


/**
 * @export
 */
export const FreshSessionBaseNotMeasuredInnerPartEnum = {
    Plugins: 'plugins',
    Skills: 'skills',
    BuiltInTools: 'builtInTools'
} as const;
export type FreshSessionBaseNotMeasuredInnerPartEnum = typeof FreshSessionBaseNotMeasuredInnerPartEnum[keyof typeof FreshSessionBaseNotMeasuredInnerPartEnum];

/**
 * 
 * @export
 * @interface FreshSessionBaseProject
 */
export interface FreshSessionBaseProject {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBaseProject
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBaseProject
     */
    name: string;
}
/**
 * 
 * @export
 * @interface FreshSessionBaseRepoFiles
 */
export interface FreshSessionBaseRepoFiles {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBaseRepoFiles
     */
    measuredAt: string;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBaseRepoFiles
     */
    root: string;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBaseRepoFiles
     */
    chars: number;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBaseRepoFiles
     */
    approxTokens: number;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBaseRepoFiles
     */
    share: number | null;
    /**
     * 
     * @type {Array<FreshSessionRepoFile>}
     * @memberof FreshSessionBaseRepoFiles
     */
    files: Array<FreshSessionRepoFile>;
}
/**
 * 
 * @export
 * @interface FreshSessionBasesDto
 */
export interface FreshSessionBasesDto {
    /**
     * 
     * @type {number}
     * @memberof FreshSessionBasesDto
     */
    runsRead: number;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionBasesDto
     */
    measuredAt: string;
    /**
     * 
     * @type {Array<FreshSessionBase>}
     * @memberof FreshSessionBasesDto
     */
    members: Array<FreshSessionBase>;
}
/**
 * 
 * @export
 * @interface FreshSessionContextPart
 */
export interface FreshSessionContextPart {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionContextPart
     */
    name: string;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionContextPart
     */
    tokens: number;
}
/**
 * 
 * @export
 * @interface FreshSessionContextReading
 */
export interface FreshSessionContextReading {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionContextReading
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionContextReading
     */
    measuredAt: string;
    /**
     * The CLI's own parts of the window, in its order; they sum to cliTotalTokens
     * @type {Array<FreshSessionContextPart>}
     * @memberof FreshSessionContextReading
     */
    inWindow: Array<FreshSessionContextPart>;
    /**
     * Room the CLI holds back (claude’s autocompact buffer): not content of the request and not in cliTotalTokens
     * @type {Array<FreshSessionContextPart>}
     * @memberof FreshSessionContextReading
     */
    reserved: Array<FreshSessionContextPart>;
    /**
     * What the CLI offers on use (deferred tool schemas): NOT in the window and not in cliTotalTokens
     * @type {Array<FreshSessionContextPart>}
     * @memberof FreshSessionContextReading
     */
    onUse: Array<FreshSessionContextPart>;
    /**
     * 
     * @type {Array<ContextMemoryFile>}
     * @memberof FreshSessionContextReading
     */
    memoryFiles: Array<ContextMemoryFile>;
    /**
     * 
     * @type {Array<FreshSessionContextServer>}
     * @memberof FreshSessionContextReading
     */
    mcpServers: Array<FreshSessionContextServer>;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionContextReading
     */
    cliTotalTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionContextReading
     */
    firstRequestTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionContextReading
     */
    firstRequestLessCliTotalTokens: number | null;
}
/**
 * 
 * @export
 * @interface FreshSessionContextServer
 */
export interface FreshSessionContextServer {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionContextServer
     */
    name: string;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionContextServer
     */
    toolCount: number;
    /**
     * Tools whose schemas are in the window; the rest are there by name only
     * @type {number}
     * @memberof FreshSessionContextServer
     */
    loadedToolCount: number;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionContextServer
     */
    inWindowTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionContextServer
     */
    onUseTokens: number | null;
}
/**
 * 
 * @export
 * @interface FreshSessionRepoFile
 */
export interface FreshSessionRepoFile {
    /**
     * 
     * @type {string}
     * @memberof FreshSessionRepoFile
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof FreshSessionRepoFile
     */
    importedFrom: string | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionRepoFile
     */
    chars: number | null;
    /**
     * 
     * @type {number}
     * @memberof FreshSessionRepoFile
     */
    approxTokens: number | null;
}
/**
 * 
 * @export
 * @interface GeniroToolsConfigDto
 */
export interface GeniroToolsConfigDto {
    /**
     * 
     * @type {GeniroToolsMode}
     * @memberof GeniroToolsConfigDto
     */
    mode: GeniroToolsMode;
    /**
     * 
     * @type {CodeModeBridges}
     * @memberof GeniroToolsConfigDto
     */
    bridges?: CodeModeBridges;
}


/**
 * 
 * @export
 * @interface GeniroToolsConfigDtoOutput
 */
export interface GeniroToolsConfigDtoOutput {
    /**
     * 
     * @type {GeniroToolsMode}
     * @memberof GeniroToolsConfigDtoOutput
     */
    mode: GeniroToolsMode;
    /**
     * 
     * @type {CodeModeBridges}
     * @memberof GeniroToolsConfigDtoOutput
     */
    bridges?: CodeModeBridges;
}



/**
 * 
 * @export
 */
export const GeniroToolsMode = {
    Code: 'code',
    Classic: 'classic'
} as const;
export type GeniroToolsMode = typeof GeniroToolsMode[keyof typeof GeniroToolsMode];

/**
 * 
 * @export
 * @interface GithubAccount
 */
export interface GithubAccount {
    /**
     * 
     * @type {string}
     * @memberof GithubAccount
     */
    login: string;
    /**
     * 
     * @type {boolean}
     * @memberof GithubAccount
     */
    active: boolean;
    /**
     * 
     * @type {string}
     * @memberof GithubAccount
     */
    state: GithubAccountStateEnum;
    /**
     * 
     * @type {boolean}
     * @memberof GithubAccount
     */
    inFile: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof GithubAccount
     */
    workflowScope: boolean | null;
}


/**
 * @export
 */
export const GithubAccountStateEnum = {
    SignedIn: 'signed-in',
    SignedOut: 'signed-out',
    Unread: 'unread'
} as const;
export type GithubAccountStateEnum = typeof GithubAccountStateEnum[keyof typeof GithubAccountStateEnum];

/**
 * 
 * @export
 * @interface GitlabServer
 */
export interface GitlabServer {
    /**
     * 
     * @type {string}
     * @memberof GitlabServer
     */
    host: string;
    /**
     * 
     * @type {string}
     * @memberof GitlabServer
     */
    login: string | null;
    /**
     * 
     * @type {string}
     * @memberof GitlabServer
     */
    state: GitlabServerStateEnum;
}


/**
 * @export
 */
export const GitlabServerStateEnum = {
    SignedIn: 'signed-in',
    SignedOut: 'signed-out',
    Unread: 'unread'
} as const;
export type GitlabServerStateEnum = typeof GitlabServerStateEnum[keyof typeof GitlabServerStateEnum];

/**
 * 
 * @export
 * @interface GivenLoginDto
 */
export interface GivenLoginDto {
    /**
     * 
     * @type {string}
     * @memberof GivenLoginDto
     */
    term: string;
    /**
     * The Geniro that gives it
     * @type {string}
     * @memberof GivenLoginDto
     */
    from: string;
    /**
     * 
     * @type {any}
     * @memberof GivenLoginDto
     */
    grant: any | null;
}
/**
 * 
 * @export
 * @interface GlobalChatSearchHit
 */
export interface GlobalChatSearchHit {
    /**
     * Where in the run this is — the jump target
     * @type {number}
     * @memberof GlobalChatSearchHit
     */
    seq: number;
    /**
     * 
     * @type {ItemKind}
     * @memberof GlobalChatSearchHit
     */
    kind: ItemKind;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    role: string | null;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    snippet: string;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    runId: string;
    /**
     * The matched row — what `read_chat_context` reads around
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    itemId: string;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchHit
     */
    cwd: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof GlobalChatSearchHit
     */
    archived: boolean;
    /**
     * Relevance — higher is a better match
     * @type {number}
     * @memberof GlobalChatSearchHit
     */
    score: number;
}


/**
 * 
 * @export
 * @interface GlobalChatSearchResultDto
 */
export interface GlobalChatSearchResultDto {
    /**
     * 
     * @type {Array<GlobalChatSearchHit>}
     * @memberof GlobalChatSearchResultDto
     */
    hits: Array<GlobalChatSearchHit>;
    /**
     * 
     * @type {string}
     * @memberof GlobalChatSearchResultDto
     */
    partialReason: string | null;
    /**
     * Each thread a hit is in, once, with what the chat list draws on its row; a thread deleted since the match is left out
     * @type {Array<ChatSearchThread>}
     * @memberof GlobalChatSearchResultDto
     */
    runs: Array<ChatSearchThread>;
}

/**
 * 
 * @export
 */
export const GoalChangeKind = {
    Change: 'change',
    Drop: 'drop',
    Remove: 'remove'
} as const;
export type GoalChangeKind = typeof GoalChangeKind[keyof typeof GoalChangeKind];


/**
 * 
 * @export
 */
export const GoalCheckActivity = {
    None: 'none',
    WaitingApproval: 'waiting_approval',
    Queued: 'queued',
    Running: 'running'
} as const;
export type GoalCheckActivity = typeof GoalCheckActivity[keyof typeof GoalCheckActivity];


/**
 * 
 * @export
 */
export const GoalCheckAttempt = {
    Moved: 'moved',
    CouldNotStart: 'could_not_start',
    Stopped: 'stopped',
    Interrupted: 'interrupted'
} as const;
export type GoalCheckAttempt = typeof GoalCheckAttempt[keyof typeof GoalCheckAttempt];


/**
 * 
 * @export
 */
export const GoalCheckKind = {
    Command: 'command',
    Picture: 'picture',
    Page: 'page',
    Person: 'person'
} as const;
export type GoalCheckKind = typeof GoalCheckKind[keyof typeof GoalCheckKind];


/**
 * 
 * @export
 */
export const GoalCheckProof = {
    None: 'none',
    Current: 'current',
    Stale: 'stale',
    Unidentified: 'unidentified'
} as const;
export type GoalCheckProof = typeof GoalCheckProof[keyof typeof GoalCheckProof];


/**
 * 
 * @export
 */
export const GoalCheckResult = {
    None: 'none',
    Passed: 'passed',
    Failed: 'failed',
    TimedOut: 'timed_out'
} as const;
export type GoalCheckResult = typeof GoalCheckResult[keyof typeof GoalCheckResult];

/**
 * 
 * @export
 * @interface GoalCheckSpec
 */
export interface GoalCheckSpec {
    /**
     * Absent is a command
     * @type {GoalCheckKind}
     * @memberof GoalCheckSpec
     */
    kind?: GoalCheckKind;
    /**
     * 
     * @type {string}
     * @memberof GoalCheckSpec
     */
    command: string;
    /**
     * 
     * @type {string}
     * @memberof GoalCheckSpec
     */
    folder: string;
    /**
     * 
     * @type {number}
     * @memberof GoalCheckSpec
     */
    timeoutMinutes: number;
}


/**
 * 
 * @export
 * @interface GoalCheckStamp
 */
export interface GoalCheckStamp {
    /**
     * The root folder of the repository checked
     * @type {string}
     * @memberof GoalCheckStamp
     */
    root: string;
    /**
     * 
     * @type {string}
     * @memberof GoalCheckStamp
     */
    sha: string | null;
    /**
     * 
     * @type {string}
     * @memberof GoalCheckStamp
     */
    branch: string | null;
    /**
     * Uncommitted changes were part of the code
     * @type {boolean}
     * @memberof GoalCheckStamp
     */
    dirty: boolean;
}

/**
 * 
 * @export
 */
export const GoalClosedBy = {
    User: 'user',
    Agent: 'agent',
    Geniro: 'geniro'
} as const;
export type GoalClosedBy = typeof GoalClosedBy[keyof typeof GoalClosedBy];

/**
 * 
 * @export
 * @interface GoalFigures
 */
export interface GoalFigures {
    /**
     * every goal recorded, dropped ones included
     * @type {number}
     * @memberof GoalFigures
     */
    recorded: number;
    /**
     * 
     * @type {number}
     * @memberof GoalFigures
     */
    achieved: number;
    /**
     * 
     * @type {number}
     * @memberof GoalFigures
     */
    notAchieved: number;
    /**
     * 
     * @type {number}
     * @memberof GoalFigures
     */
    dropped: number;
    /**
     * 
     * @type {number}
     * @memberof GoalFigures
     */
    open: number;
    /**
     * 
     * @type {number}
     * @memberof GoalFigures
     */
    achievedShare: number | null;
    /**
     * measured runs with at least one goal recorded
     * @type {number}
     * @memberof GoalFigures
     */
    runsWithGoals: number;
    /**
     * runs the ledgers watched from their start — what coverage is out of
     * @type {number}
     * @memberof GoalFigures
     */
    measuredRuns: number;
    /**
     * 
     * @type {number}
     * @memberof GoalFigures
     */
    coverage: number | null;
}
/**
 * 
 * @export
 * @interface GoalPendingChange
 */
export interface GoalPendingChange {
    /**
     * 
     * @type {GoalChangeKind}
     * @memberof GoalPendingChange
     */
    kind: GoalChangeKind;
    /**
     * 
     * @type {string}
     * @memberof GoalPendingChange
     */
    requestId: string;
    /**
     * 
     * @type {string}
     * @memberof GoalPendingChange
     */
    text?: string;
    /**
     * 
     * @type {GoalCheckSpec}
     * @memberof GoalPendingChange
     */
    check?: GoalCheckSpec | null;
    /**
     * 
     * @type {string}
     * @memberof GoalPendingChange
     */
    reason?: string;
}


/**
 * 
 * @export
 * @interface GoalProofCount
 */
export interface GoalProofCount {
    /**
     * 
     * @type {number}
     * @memberof GoalProofCount
     */
    proven: number;
    /**
     * Every goal not dropped
     * @type {number}
     * @memberof GoalProofCount
     */
    counted: number;
    /**
     * waiting: for the user
     * @type {GoalProofState}
     * @memberof GoalProofCount
     */
    state: GoalProofState;
}



/**
 * 
 * @export
 */
export const GoalProofState = {
    Waiting: 'waiting',
    Failed: 'failed',
    Checking: 'checking',
    Stale: 'stale',
    Unproven: 'unproven',
    Proven: 'proven'
} as const;
export type GoalProofState = typeof GoalProofState[keyof typeof GoalProofState];

/**
 * 
 * @export
 * @interface GoalShown
 */
export interface GoalShown {
    /**
     * Names exactly this: other words, another picture or another version of the page has another id
     * @type {string}
     * @memberof GoalShown
     */
    id: string;
    /**
     * The agent's words
     * @type {string}
     * @memberof GoalShown
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof GoalShown
     */
    at: string;
    /**
     * 
     * @type {GoalShownPicture}
     * @memberof GoalShown
     */
    picture: GoalShownPicture | null;
    /**
     * 
     * @type {GoalShownPage}
     * @memberof GoalShown
     */
    page: GoalShownPage | null;
}
/**
 * 
 * @export
 * @interface GoalShownPage
 */
export interface GoalShownPage {
    /**
     * 
     * @type {string}
     * @memberof GoalShownPage
     */
    artifactId: string;
    /**
     * The version shown, kept as it was
     * @type {number}
     * @memberof GoalShownPage
     */
    version: number;
    /**
     * 
     * @type {string}
     * @memberof GoalShownPage
     */
    title: string;
}
/**
 * 
 * @export
 * @interface GoalShownPicture
 */
export interface GoalShownPicture {
    /**
     * Geniro's own copy, read with readChatAttachment
     * @type {string}
     * @memberof GoalShownPicture
     */
    attachmentId: string;
    /**
     * 
     * @type {AttachmentMediaType}
     * @memberof GoalShownPicture
     */
    mediaType: AttachmentMediaType;
    /**
     * 
     * @type {string}
     * @memberof GoalShownPicture
     */
    name: string;
}



/**
 * 
 * @export
 */
export const GoalSource = {
    User: 'user',
    Agent: 'agent'
} as const;
export type GoalSource = typeof GoalSource[keyof typeof GoalSource];


/**
 * 
 * @export
 */
export const GoalStatus = {
    Open: 'open',
    Achieved: 'achieved',
    NotAchieved: 'not_achieved',
    Dropped: 'dropped'
} as const;
export type GoalStatus = typeof GoalStatus[keyof typeof GoalStatus];

/**
 * 
 * @export
 * @interface HandoffTargetDto
 */
export interface HandoffTargetDto {
    /**
     * Which delivery applies; anything else is unavailable
     * @type {string}
     * @memberof HandoffTargetDto
     */
    kind: HandoffTargetDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof HandoffTargetDto
     */
    command: string | null;
    /**
     * Arguments; empty unless kind=command
     * @type {Array<string>}
     * @memberof HandoffTargetDto
     */
    args: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof HandoffTargetDto
     */
    cwd: string | null;
    /**
     * Environment the invocation needs; empty unless kind=command. Carries the run’s config directory, which has no argv form
     * @type {{ [key: string]: string; }}
     * @memberof HandoffTargetDto
     */
    env: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof HandoffTargetDto
     */
    display: string | null;
    /**
     * 
     * @type {string}
     * @memberof HandoffTargetDto
     */
    unavailableReason: string | null;
}


/**
 * @export
 */
export const HandoffTargetDtoKindEnum = {
    Command: 'command',
    Unavailable: 'unavailable'
} as const;
export type HandoffTargetDtoKindEnum = typeof HandoffTargetDtoKindEnum[keyof typeof HandoffTargetDtoKindEnum];

/**
 * 
 * @export
 * @interface HealthProblem
 */
export interface HealthProblem {
    /**
     * 
     * @type {string}
     * @memberof HealthProblem
     */
    kind: HealthProblemKindEnum;
    /**
     * 
     * @type {string}
     * @memberof HealthProblem
     */
    level: HealthProblemLevelEnum;
    /**
     * One plain sentence naming the setting
     * @type {string}
     * @memberof HealthProblem
     */
    message: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof HealthProblem
     */
    agent: AgentKind | null;
    /**
     * 
     * @type {number}
     * @memberof HealthProblem
     */
    poolMember: number | null;
    /**
     * 
     * @type {string}
     * @memberof HealthProblem
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof HealthProblem
     */
    server: string | null;
    /**
     * 
     * @type {string}
     * @memberof HealthProblem
     */
    model: string | null;
}


/**
 * @export
 */
export const HealthProblemKindEnum = {
    CliMissing: 'cli_missing',
    CliUnknown: 'cli_unknown',
    ProfileMissing: 'profile_missing',
    NoTrigger: 'no_trigger',
    McpFailed: 'mcp_failed',
    McpNeedsAuth: 'mcp_needs_auth',
    McpDisconnected: 'mcp_disconnected',
    McpGeniroProblem: 'mcp_geniro_problem',
    McpDuplicate: 'mcp_duplicate',
    ModelNotOffered: 'model_not_offered',
    EffortNotOffered: 'effort_not_offered',
    StageMemberMissing: 'stage_member_missing'
} as const;
export type HealthProblemKindEnum = typeof HealthProblemKindEnum[keyof typeof HealthProblemKindEnum];

/**
 * @export
 */
export const HealthProblemLevelEnum = {
    Error: 'error',
    Warning: 'warning'
} as const;
export type HealthProblemLevelEnum = typeof HealthProblemLevelEnum[keyof typeof HealthProblemLevelEnum];

/**
 * 
 * @export
 * @interface HeldRun
 */
export interface HeldRun {
    /**
     * 
     * @type {string}
     * @memberof HeldRun
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof HeldRun
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof HeldRun
     */
    cause: HeldRunCauseEnum;
}


/**
 * @export
 */
export const HeldRunCauseEnum = {
    Quit: 'quit',
    SelfUpdate: 'self-update',
    Restart: 'restart',
    Crash: 'crash',
    Unknown: 'unknown'
} as const;
export type HeldRunCauseEnum = typeof HeldRunCauseEnum[keyof typeof HeldRunCauseEnum];

/**
 * 
 * @export
 * @interface HeldRunsAnsweredDto
 */
export interface HeldRunsAnsweredDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof HeldRunsAnsweredDto
     */
    continued: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof HeldRunsAnsweredDto
     */
    declined: Array<string>;
}
/**
 * 
 * @export
 * @interface HeldRunsDto
 */
export interface HeldRunsDto {
    /**
     * 
     * @type {Array<HeldRun>}
     * @memberof HeldRunsDto
     */
    runs: Array<HeldRun>;
}
/**
 * 
 * @export
 * @interface ImportLibraryDto
 */
export interface ImportLibraryDto {
    /**
     * 
     * @type {string}
     * @memberof ImportLibraryDto
     */
    path: string;
    /**
     * Keys of the items to replace with yours of the same name
     * @type {Array<string>}
     * @memberof ImportLibraryDto
     */
    use?: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof ImportLibraryDto
     */
    hash?: string;
}
/**
 * 
 * @export
 * @interface ImportMemoriesDto
 */
export interface ImportMemoriesDto {
    /**
     * 
     * @type {Array<MemoryImportPreviewRequestDtoProfilesInner>}
     * @memberof ImportMemoriesDto
     */
    profiles: Array<MemoryImportPreviewRequestDtoProfilesInner>;
    /**
     * 
     * @type {Array<ImportMemoriesDtoRowsInner>}
     * @memberof ImportMemoriesDto
     */
    rows: Array<ImportMemoriesDtoRowsInner>;
}
/**
 * 
 * @export
 * @interface ImportMemoriesDtoRowsInner
 */
export interface ImportMemoriesDtoRowsInner {
    /**
     * 
     * @type {string}
     * @memberof ImportMemoriesDtoRowsInner
     */
    key: string;
    /**
     * 
     * @type {string}
     * @memberof ImportMemoriesDtoRowsInner
     */
    type: ImportMemoriesDtoRowsInnerTypeEnum;
    /**
     * 
     * @type {string}
     * @memberof ImportMemoriesDtoRowsInner
     */
    projectId: string | null;
}


/**
 * @export
 */
export const ImportMemoriesDtoRowsInnerTypeEnum = {
    User: 'user',
    Feedback: 'feedback',
    Project: 'project',
    Reference: 'reference'
} as const;
export type ImportMemoriesDtoRowsInnerTypeEnum = typeof ImportMemoriesDtoRowsInnerTypeEnum[keyof typeof ImportMemoriesDtoRowsInnerTypeEnum];

/**
 * 
 * @export
 * @interface ImprovementCost
 */
export interface ImprovementCost {
    /**
     * all the chats with an accepted pull request ever cost
     * @type {number}
     * @memberof ImprovementCost
     */
    usd: number;
    /**
     * their accepted pull requests
     * @type {number}
     * @memberof ImprovementCost
     */
    accepted: number;
    /**
     * 
     * @type {number}
     * @memberof ImprovementCost
     */
    value: number | null;
    /**
     * part of the cost is an estimate
     * @type {boolean}
     * @memberof ImprovementCost
     */
    estimated: boolean;
    /**
     * too few to say anything: the figure is not shown
     * @type {boolean}
     * @memberof ImprovementCost
     */
    few: boolean;
}
/**
 * 
 * @export
 * @interface ImprovementMeasures
 */
export interface ImprovementMeasures {
    /**
     * pull requests sent back at least once, of those accepted or sent back
     * @type {ImprovementShare}
     * @memberof ImprovementMeasures
     */
    sentBack: ImprovementShare;
    /**
     * completed and skipped stages opened again since, of all of them
     * @type {ImprovementShare}
     * @memberof ImprovementMeasures
     */
    reopened: ImprovementShare;
    /**
     * 
     * @type {ImprovementCost}
     * @memberof ImprovementMeasures
     */
    cost: ImprovementCost;
    /**
     * goals a passed check or the user closed, of the closed ones that had a check
     * @type {ImprovementShare}
     * @memberof ImprovementMeasures
     */
    proven: ImprovementShare;
}
/**
 * 
 * @export
 * @interface ImprovementShare
 */
export interface ImprovementShare {
    /**
     * 
     * @type {number}
     * @memberof ImprovementShare
     */
    part: number;
    /**
     * 
     * @type {number}
     * @memberof ImprovementShare
     */
    whole: number;
    /**
     * 
     * @type {number}
     * @memberof ImprovementShare
     */
    value: number | null;
    /**
     * too few to say anything: the figure is not shown
     * @type {boolean}
     * @memberof ImprovementShare
     */
    few: boolean;
}
/**
 * 
 * @export
 * @interface ImprovementWeek
 */
export interface ImprovementWeek {
    /**
     * pull requests sent back at least once, of those accepted or sent back
     * @type {ImprovementShare}
     * @memberof ImprovementWeek
     */
    sentBack: ImprovementShare;
    /**
     * completed and skipped stages opened again since, of all of them
     * @type {ImprovementShare}
     * @memberof ImprovementWeek
     */
    reopened: ImprovementShare;
    /**
     * 
     * @type {ImprovementCost}
     * @memberof ImprovementWeek
     */
    cost: ImprovementCost;
    /**
     * goals a passed check or the user closed, of the closed ones that had a check
     * @type {ImprovementShare}
     * @memberof ImprovementWeek
     */
    proven: ImprovementShare;
    /**
     * its first day in the period
     * @type {string}
     * @memberof ImprovementWeek
     */
    week: string;
    /**
     * false while the week still runs
     * @type {boolean}
     * @memberof ImprovementWeek
     */
    over: boolean;
}
/**
 * 
 * @export
 * @interface ImprovementWindow
 */
export interface ImprovementWindow {
    /**
     * pull requests sent back at least once, of those accepted or sent back
     * @type {ImprovementShare}
     * @memberof ImprovementWindow
     */
    sentBack: ImprovementShare;
    /**
     * completed and skipped stages opened again since, of all of them
     * @type {ImprovementShare}
     * @memberof ImprovementWindow
     */
    reopened: ImprovementShare;
    /**
     * 
     * @type {ImprovementCost}
     * @memberof ImprovementWindow
     */
    cost: ImprovementCost;
    /**
     * goals a passed check or the user closed, of the closed ones that had a check
     * @type {ImprovementShare}
     * @memberof ImprovementWindow
     */
    proven: ImprovementShare;
    /**
     * chats started in it
     * @type {number}
     * @memberof ImprovementWindow
     */
    chats: number;
}
/**
 * 
 * @export
 * @interface InstructionBlock
 */
export interface InstructionBlock {
    /**
     * Unique block id within the team
     * @type {string}
     * @memberof InstructionBlock
     */
    id: string;
    /**
     * Short name shown in the editor
     * @type {string}
     * @memberof InstructionBlock
     */
    title: string;
    /**
     * Instruction text composed into every audience member’s turns
     * @type {string}
     * @memberof InstructionBlock
     */
    text: string;
    /**
     * 
     * @type {InstructionBlockAudience}
     * @memberof InstructionBlock
     */
    audience: InstructionBlockAudience;
}
/**
 * 'everyone', or the ids of the members it applies to
 * @export
 * @interface InstructionBlockAudience
 */
export interface InstructionBlockAudience {
}
/**
 * 
 * @export
 * @interface InstructionBlockSize
 */
export interface InstructionBlockSize {
    /**
     * 
     * @type {string}
     * @memberof InstructionBlockSize
     */
    blockId: string;
    /**
     * Length of the text composed into a turn — 0 for a blank block
     * @type {number}
     * @memberof InstructionBlockSize
     */
    chars: number;
    /**
     * 
     * @type {number}
     * @memberof InstructionBlockSize
     */
    approxTokens: number;
    /**
     * How many members’ turns carry it
     * @type {number}
     * @memberof InstructionBlockSize
     */
    reaches: number;
}

/**
 * 
 * @export
 */
export const InstructionKind = {
    Label: 'label',
    Type: 'type'
} as const;
export type InstructionKind = typeof InstructionKind[keyof typeof InstructionKind];

/**
 * 
 * @export
 * @interface InstructionSizePart
 */
export interface InstructionSizePart {
    /**
     * 
     * @type {InstructionSizeSource}
     * @memberof InstructionSizePart
     */
    source: InstructionSizeSource;
    /**
     * For an instructionBlocks part: the block whose text it is (one part per block addressed to the member)
     * @type {string}
     * @memberof InstructionSizePart
     */
    blockId?: string;
    /**
     * 
     * @type {number}
     * @memberof InstructionSizePart
     */
    chars: number;
    /**
     * 
     * @type {number}
     * @memberof InstructionSizePart
     */
    approxTokens: number;
}



/**
 * 
 * @export
 */
export const InstructionSizeSource = {
    Preamble: 'preamble',
    BackgroundWorkNote: 'backgroundWorkNote',
    ReplyLanguage: 'replyLanguage',
    CustomInstructions: 'customInstructions',
    ProjectInstructions: 'projectInstructions',
    MemoryIndex: 'memoryIndex',
    KnowledgeIndex: 'knowledgeIndex',
    TaskInstructions: 'taskInstructions',
    TeamInstructions: 'teamInstructions',
    InstructionBlocks: 'instructionBlocks',
    StageMap: 'stageMap',
    Instructions: 'instructions',
    Character: 'character',
    AnsweringACall: 'answeringACall',
    CallSurface: 'callSurface'
} as const;
export type InstructionSizeSource = typeof InstructionSizeSource[keyof typeof InstructionSizeSource];

/**
 * 
 * @export
 * @interface InstructionSizesDto
 */
export interface InstructionSizesDto {
    /**
     * 
     * @type {Array<MemberInstructionSize>}
     * @memberof InstructionSizesDto
     */
    members: Array<MemberInstructionSize>;
    /**
     * 
     * @type {Array<InstructionBlockSize>}
     * @memberof InstructionSizesDto
     */
    blocks: Array<InstructionBlockSize>;
}

/**
 * 
 * @export
 */
export const IssueTrackerKind = {
    Linear: 'linear',
    Jira: 'jira'
} as const;
export type IssueTrackerKind = typeof IssueTrackerKind[keyof typeof IssueTrackerKind];

/**
 * 
 * @export
 * @interface ItemDto
 */
export interface ItemDto {
    /**
     * 
     * @type {string}
     * @memberof ItemDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ItemDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof ItemDto
     */
    memberId: string | null;
    /**
     * Monotonic per-run sequence — the replay cursor
     * @type {number}
     * @memberof ItemDto
     */
    seq: number;
    /**
     * 
     * @type {ItemKind}
     * @memberof ItemDto
     */
    kind: ItemKind;
    /**
     * 
     * @type {string}
     * @memberof ItemDto
     */
    role: string | null;
    /**
     * 
     * @type {any}
     * @memberof ItemDto
     */
    payload: any | null;
    /**
     * 
     * @type {string}
     * @memberof ItemDto
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ItemDto
     */
    inCall?: string | null;
}



/**
 * 
 * @export
 */
export const ItemKind = {
    Message: 'message',
    Reasoning: 'reasoning',
    ToolCall: 'tool_call',
    ToolResult: 'tool_result',
    TurnComplete: 'turn_complete',
    TurnCancelled: 'turn_cancelled',
    System: 'system',
    Error: 'error',
    Status: 'status',
    ApprovalRequest: 'approval_request',
    ApprovalVerdict: 'approval_verdict',
    Unanswerable: 'unanswerable',
    CallStarted: 'call_started',
    CallResult: 'call_result',
    AwaitCollected: 'await_collected',
    CallQuestion: 'call_question',
    CallAnswer: 'call_answer',
    SubagentInfo: 'subagent_info',
    WorkflowInfo: 'workflow_info',
    TaskList: 'task_list',
    ShellOpen: 'shell_open',
    ShellInfo: 'shell_info',
    ReportFindings: 'report_findings',
    ShowChart: 'show_chart',
    ShowMetrics: 'show_metrics',
    ShowComparison: 'show_comparison',
    ShowGallery: 'show_gallery',
    ShowUi: 'show_ui',
    ShowArtifact: 'show_artifact',
    Recommendations: 'recommendations',
    RecommendationOutcome: 'recommendation_outcome',
    Action: 'action',
    ActionOutcome: 'action_outcome',
    TeamNote: 'team_note',
    RunOutcome: 'run_outcome',
    StageChange: 'stage_change',
    ThreadOutcome: 'thread_outcome',
    Lessons: 'lessons',
    LessonOutcome: 'lesson_outcome',
    Milestone: 'milestone',
    AnswerMark: 'answer_mark',
    UserFlag: 'user_flag',
    MessageRead: 'message_read'
} as const;
export type ItemKind = typeof ItemKind[keyof typeof ItemKind];

/**
 * 
 * @export
 * @interface JoinRunAgentDto
 */
export interface JoinRunAgentDto {
    /**
     * 
     * @type {string}
     * @memberof JoinRunAgentDto
     */
    agentId: string;
}
/**
 * 
 * @export
 * @interface JoinSlackCompanyDto
 */
export interface JoinSlackCompanyDto {
    /**
     * 
     * @type {string}
     * @memberof JoinSlackCompanyDto
     */
    clientId: string;
    /**
     * 
     * @type {string}
     * @memberof JoinSlackCompanyDto
     */
    name: string;
}
/**
 * 
 * @export
 * @interface KeepRecommendationsDto
 */
export interface KeepRecommendationsDto {
    /**
     * 
     * @type {number}
     * @memberof KeepRecommendationsDto
     */
    cardSeq: number;
}
/**
 * 
 * @export
 * @interface KeptAgents
 */
export interface KeptAgents {
    /**
     * how many agent CLIs geniro keeps right now
     * @type {number}
     * @memberof KeptAgents
     */
    sessions: number;
    /**
     * the limit they are kept under — the user's, else automatic
     * @type {number}
     * @memberof KeptAgents
     */
    limit: number;
    /**
     * whether the limit is the automatic one (no user setting)
     * @type {boolean}
     * @memberof KeptAgents
     */
    automatic: boolean;
    /**
     * one per thread keeping a CLI, working ones first
     * @type {Array<KeptThread>}
     * @memberof KeptAgents
     */
    threads: Array<KeptThread>;
}
/**
 * 
 * @export
 * @interface KeptSessionConfigDto
 */
export interface KeptSessionConfigDto {
    /**
     * 
     * @type {number}
     * @memberof KeptSessionConfigDto
     */
    idleMinutes: number;
    /**
     * 
     * @type {number}
     * @memberof KeptSessionConfigDto
     */
    limit: number | null;
}
/**
 * 
 * @export
 * @interface KeptSessionConfigStateDto
 */
export interface KeptSessionConfigStateDto {
    /**
     * 
     * @type {number}
     * @memberof KeptSessionConfigStateDto
     */
    idleMinutes: number;
    /**
     * 
     * @type {number}
     * @memberof KeptSessionConfigStateDto
     */
    limit: number | null;
    /**
     * The limit picked from this Mac's memory
     * @type {number}
     * @memberof KeptSessionConfigStateDto
     */
    automaticLimit: number;
    /**
     * What one kept process is estimated to take
     * @type {number}
     * @memberof KeptSessionConfigStateDto
     */
    sessionMemoryBytes: number;
    /**
     * This Mac's memory
     * @type {number}
     * @memberof KeptSessionConfigStateDto
     */
    totalMemoryBytes: number;
    /**
     * How long after its last use a chat's own process is never closed for room
     * @type {number}
     * @memberof KeptSessionConfigStateDto
     */
    recentlyUsedMinutes: number;
}
/**
 * 
 * @export
 * @interface KeptThread
 */
export interface KeptThread {
    /**
     * 
     * @type {string}
     * @memberof KeptThread
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof KeptThread
     */
    title: string | null;
    /**
     * whether the thread is a team run
     * @type {boolean}
     * @memberof KeptThread
     */
    team: boolean;
    /**
     * the CLIs it keeps, each named once
     * @type {Array<AgentKind>}
     * @memberof KeptThread
     */
    agentKinds: Array<AgentKind>;
    /**
     * how many agent CLIs it keeps
     * @type {number}
     * @memberof KeptThread
     */
    sessions: number;
    /**
     * how many of them are working right now
     * @type {number}
     * @memberof KeptThread
     */
    working: number;
    /**
     * 
     * @type {string}
     * @memberof KeptThread
     */
    closesAt: string | null;
}
/**
 * 
 * @export
 * @interface KnowledgeAudience
 */
export interface KnowledgeAudience {
    /**
     * 
     * @type {Array<string>}
     * @memberof KnowledgeAudience
     */
    places: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof KnowledgeAudience
     */
    except: Array<string>;
}
/**
 * 
 * @export
 * @interface KnowledgeConfigAckDto
 */
export interface KnowledgeConfigAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeConfigAckDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeConfigAckDto
     */
    agentWrites: KnowledgeConfigAckDtoAgentWritesEnum;
}


/**
 * @export
 */
export const KnowledgeConfigAckDtoAgentWritesEnum = {
    Review: 'review',
    Direct: 'direct',
    Off: 'off'
} as const;
export type KnowledgeConfigAckDtoAgentWritesEnum = typeof KnowledgeConfigAckDtoAgentWritesEnum[keyof typeof KnowledgeConfigAckDtoAgentWritesEnum];

/**
 * 
 * @export
 * @interface KnowledgeConfigDto
 */
export interface KnowledgeConfigDto {
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeConfigDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeConfigDto
     */
    agentWrites: KnowledgeConfigDtoAgentWritesEnum;
}


/**
 * @export
 */
export const KnowledgeConfigDtoAgentWritesEnum = {
    Review: 'review',
    Direct: 'direct',
    Off: 'off'
} as const;
export type KnowledgeConfigDtoAgentWritesEnum = typeof KnowledgeConfigDtoAgentWritesEnum[keyof typeof KnowledgeConfigDtoAgentWritesEnum];

/**
 * 
 * @export
 * @interface KnowledgeCountsDto
 */
export interface KnowledgeCountsDto {
    /**
     * 
     * @type {Array<KnowledgeCountsDtoPlacesInner>}
     * @memberof KnowledgeCountsDto
     */
    places: Array<KnowledgeCountsDtoPlacesInner>;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeCountsDto
     */
    active: number;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeCountsDto
     */
    waiting: number;
}
/**
 * 
 * @export
 * @interface KnowledgeCountsDtoPlacesInner
 */
export interface KnowledgeCountsDtoPlacesInner {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeCountsDtoPlacesInner
     */
    place: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeCountsDtoPlacesInner
     */
    active: number;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeCountsDtoPlacesInner
     */
    waiting: number;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeCountsDtoPlacesInner
     */
    proposed: number;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeCountsDtoPlacesInner
     */
    documents: number;
}
/**
 * 
 * @export
 * @interface KnowledgeDocumentDetailDto
 */
export interface KnowledgeDocumentDetailDto {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    place: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    whenToRead: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeDocumentDetailDto
     */
    bodyBytes: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    status: KnowledgeDocumentDetailDtoStatusEnum;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeDocumentDetailDto
     */
    rev: number;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeDocumentDetailDto
     */
    pending: number;
    /**
     * 
     * @type {KnowledgeHeadSource}
     * @memberof KnowledgeDocumentDetailDto
     */
    source: KnowledgeHeadSource;
    /**
     * 
     * @type {KnowledgeHeadProposal}
     * @memberof KnowledgeDocumentDetailDto
     */
    proposal: KnowledgeHeadProposal | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    lastReadAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    approvedAt: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeDocumentDetailDto
     */
    listed: boolean;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeDocumentDetailDto
     */
    body: string;
}


/**
 * @export
 */
export const KnowledgeDocumentDetailDtoStatusEnum = {
    Proposed: 'proposed',
    Active: 'active',
    Archived: 'archived'
} as const;
export type KnowledgeDocumentDetailDtoStatusEnum = typeof KnowledgeDocumentDetailDtoStatusEnum[keyof typeof KnowledgeDocumentDetailDtoStatusEnum];

/**
 * 
 * @export
 * @interface KnowledgeExportDto
 */
export interface KnowledgeExportDto {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeExportDto
     */
    markdown: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeExportDto
     */
    count: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeExportDto
     */
    name: string;
}
/**
 * 
 * @export
 * @interface KnowledgeHead
 */
export interface KnowledgeHead {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    place: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    whenToRead: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeHead
     */
    bodyBytes: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    status: KnowledgeHeadStatusEnum;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeHead
     */
    rev: number;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeHead
     */
    pending: number;
    /**
     * 
     * @type {KnowledgeHeadSource}
     * @memberof KnowledgeHead
     */
    source: KnowledgeHeadSource;
    /**
     * 
     * @type {KnowledgeHeadProposal}
     * @memberof KnowledgeHead
     */
    proposal: KnowledgeHeadProposal | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    lastReadAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHead
     */
    approvedAt: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeHead
     */
    listed: boolean;
}


/**
 * @export
 */
export const KnowledgeHeadStatusEnum = {
    Proposed: 'proposed',
    Active: 'active',
    Archived: 'archived'
} as const;
export type KnowledgeHeadStatusEnum = typeof KnowledgeHeadStatusEnum[keyof typeof KnowledgeHeadStatusEnum];

/**
 * 
 * @export
 * @interface KnowledgeHeadProposal
 */
export interface KnowledgeHeadProposal {
    /**
     * 
     * @type {KnowledgeHeadSource}
     * @memberof KnowledgeHeadProposal
     */
    source: KnowledgeHeadSource;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHeadProposal
     */
    createdAt: string;
}
/**
 * 
 * @export
 * @interface KnowledgeHeadSource
 */
export interface KnowledgeHeadSource {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHeadSource
     */
    actor: KnowledgeHeadSourceActorEnum;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHeadSource
     */
    runId: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof KnowledgeHeadSource
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeHeadSource
     */
    model: string | null;
}


/**
 * @export
 */
export const KnowledgeHeadSourceActorEnum = {
    User: 'user',
    Agent: 'agent',
    Analysis: 'analysis',
    Import: 'import'
} as const;
export type KnowledgeHeadSourceActorEnum = typeof KnowledgeHeadSourceActorEnum[keyof typeof KnowledgeHeadSourceActorEnum];

/**
 * 
 * @export
 * @interface KnowledgeListDto
 */
export interface KnowledgeListDto {
    /**
     * 
     * @type {Array<KnowledgeHead>}
     * @memberof KnowledgeListDto
     */
    documents: Array<KnowledgeHead>;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeListDto
     */
    next: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeListDto
     */
    meaningNote: string | null;
}
/**
 * 
 * @export
 * @interface KnowledgeMovePreviewDto
 */
export interface KnowledgeMovePreviewDto {
    /**
     * 
     * @type {KnowledgeHead}
     * @memberof KnowledgeMovePreviewDto
     */
    document: KnowledgeHead;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeMovePreviewDto
     */
    from: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeMovePreviewDto
     */
    to: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeMovePreviewDto
     */
    handle: string;
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeMovePreviewDto
     */
    unchanged: boolean;
    /**
     * 
     * @type {KnowledgeMovePreviewDtoConflict}
     * @memberof KnowledgeMovePreviewDto
     */
    conflict: KnowledgeMovePreviewDtoConflict | null;
    /**
     * 
     * @type {Array<KnowledgeAudience>}
     * @memberof KnowledgeMovePreviewDto
     */
    gains: Array<KnowledgeAudience>;
    /**
     * 
     * @type {Array<KnowledgeAudience>}
     * @memberof KnowledgeMovePreviewDto
     */
    loses: Array<KnowledgeAudience>;
    /**
     * 
     * @type {Array<string>}
     * @memberof KnowledgeMovePreviewDto
     */
    shadowedBy: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof KnowledgeMovePreviewDto
     */
    hides: Array<string>;
    /**
     * 
     * @type {Array<KnowledgeReference>}
     * @memberof KnowledgeMovePreviewDto
     */
    references: Array<KnowledgeReference>;
    /**
     * 
     * @type {Array<string>}
     * @memberof KnowledgeMovePreviewDto
     */
    incomplete: Array<string>;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeMovePreviewDto
     */
    earlierVersions: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeMovePreviewDto
     */
    consent: string;
}
/**
 * 
 * @export
 * @interface KnowledgeMovePreviewDtoConflict
 */
export interface KnowledgeMovePreviewDtoConflict {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeMovePreviewDtoConflict
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeMovePreviewDtoConflict
     */
    suggested: string;
}
/**
 * 
 * @export
 * @interface KnowledgeReference
 */
export interface KnowledgeReference {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeReference
     */
    kind: KnowledgeReferenceKindEnum;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeReference
     */
    label: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeReference
     */
    id: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof KnowledgeReference
     */
    readers: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeReference
     */
    effect: KnowledgeReferenceEffectEnum;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeReference
     */
    reach: KnowledgeReferenceReachEnum;
}


/**
 * @export
 */
export const KnowledgeReferenceKindEnum = {
    Document: 'document',
    Project: 'project',
    Team: 'team',
    Overlay: 'overlay',
    Instructions: 'instructions'
} as const;
export type KnowledgeReferenceKindEnum = typeof KnowledgeReferenceKindEnum[keyof typeof KnowledgeReferenceKindEnum];

/**
 * @export
 */
export const KnowledgeReferenceEffectEnum = {
    Loses: 'loses',
    Redirects: 'redirects',
    Captures: 'captures'
} as const;
export type KnowledgeReferenceEffectEnum = typeof KnowledgeReferenceEffectEnum[keyof typeof KnowledgeReferenceEffectEnum];

/**
 * @export
 */
export const KnowledgeReferenceReachEnum = {
    Some: 'some',
    All: 'all'
} as const;
export type KnowledgeReferenceReachEnum = typeof KnowledgeReferenceReachEnum[keyof typeof KnowledgeReferenceReachEnum];

/**
 * 
 * @export
 * @interface KnowledgeRemovedDto
 */
export interface KnowledgeRemovedDto {
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeRemovedDto
     */
    deleted: boolean;
}
/**
 * 
 * @export
 * @interface KnowledgeRevisionDetailDto
 */
export interface KnowledgeRevisionDetailDto {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    documentId: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionDetailDto
     */
    rev: number | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    status: KnowledgeRevisionDetailDtoStatusEnum;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionDetailDto
     */
    baseRev: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    whenToRead: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionDetailDto
     */
    bodyBytes: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    reason: string | null;
    /**
     * 
     * @type {KnowledgeRevisionDetailDtoSource}
     * @memberof KnowledgeRevisionDetailDto
     */
    source: KnowledgeRevisionDetailDtoSource;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    decidedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    diff: string;
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeRevisionDetailDto
     */
    stale: boolean;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDto
     */
    movedFrom: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof KnowledgeRevisionDetailDto
     */
    baseKept: boolean;
    /**
     * 
     * @type {KnowledgeHead}
     * @memberof KnowledgeRevisionDetailDto
     */
    document: KnowledgeHead;
}


/**
 * @export
 */
export const KnowledgeRevisionDetailDtoStatusEnum = {
    Applied: 'applied',
    Pending: 'pending',
    Rejected: 'rejected'
} as const;
export type KnowledgeRevisionDetailDtoStatusEnum = typeof KnowledgeRevisionDetailDtoStatusEnum[keyof typeof KnowledgeRevisionDetailDtoStatusEnum];

/**
 * 
 * @export
 * @interface KnowledgeRevisionDetailDtoSource
 */
export interface KnowledgeRevisionDetailDtoSource {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDtoSource
     */
    actor: KnowledgeRevisionDetailDtoSourceActorEnum;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDtoSource
     */
    runId: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof KnowledgeRevisionDetailDtoSource
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDtoSource
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionDetailDtoSource
     */
    memberId: string | null;
}


/**
 * @export
 */
export const KnowledgeRevisionDetailDtoSourceActorEnum = {
    User: 'user',
    Agent: 'agent',
    Analysis: 'analysis',
    Import: 'import'
} as const;
export type KnowledgeRevisionDetailDtoSourceActorEnum = typeof KnowledgeRevisionDetailDtoSourceActorEnum[keyof typeof KnowledgeRevisionDetailDtoSourceActorEnum];

/**
 * 
 * @export
 * @interface KnowledgeRevisionFiguresDto
 */
export interface KnowledgeRevisionFiguresDto {
    /**
     * 
     * @type {Array<KnowledgeRevisionFiguresDtoFiguresInner>}
     * @memberof KnowledgeRevisionFiguresDto
     */
    figures: Array<KnowledgeRevisionFiguresDtoFiguresInner>;
}
/**
 * 
 * @export
 * @interface KnowledgeRevisionFiguresDtoFiguresInner
 */
export interface KnowledgeRevisionFiguresDtoFiguresInner {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionFiguresDtoFiguresInner
     */
    revisionId: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionFiguresDtoFiguresInner
     */
    added: number;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionFiguresDtoFiguresInner
     */
    removed: number;
}
/**
 * 
 * @export
 * @interface KnowledgeRevisionHead
 */
export interface KnowledgeRevisionHead {
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    documentId: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionHead
     */
    rev: number | null;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    status: KnowledgeRevisionHeadStatusEnum;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionHead
     */
    baseRev: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    whenToRead: string;
    /**
     * 
     * @type {number}
     * @memberof KnowledgeRevisionHead
     */
    bodyBytes: number;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    reason: string | null;
    /**
     * 
     * @type {KnowledgeRevisionDetailDtoSource}
     * @memberof KnowledgeRevisionHead
     */
    source: KnowledgeRevisionDetailDtoSource;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof KnowledgeRevisionHead
     */
    decidedAt: string | null;
}


/**
 * @export
 */
export const KnowledgeRevisionHeadStatusEnum = {
    Applied: 'applied',
    Pending: 'pending',
    Rejected: 'rejected'
} as const;
export type KnowledgeRevisionHeadStatusEnum = typeof KnowledgeRevisionHeadStatusEnum[keyof typeof KnowledgeRevisionHeadStatusEnum];

/**
 * 
 * @export
 * @interface KnowledgeRevisionListDto
 */
export interface KnowledgeRevisionListDto {
    /**
     * 
     * @type {Array<KnowledgeRevisionHead>}
     * @memberof KnowledgeRevisionListDto
     */
    revisions: Array<KnowledgeRevisionHead>;
}
/**
 * 
 * @export
 * @interface KnowledgeRunSearchDto
 */
export interface KnowledgeRunSearchDto {
    /**
     * 
     * @type {Array<KnowledgeHead>}
     * @memberof KnowledgeRunSearchDto
     */
    documents: Array<KnowledgeHead>;
}
/**
 * 
 * @export
 * @interface KnownAccountsDto
 */
export interface KnownAccountsDto {
    /**
     * 
     * @type {Array<AccountReading>}
     * @memberof KnownAccountsDto
     */
    accounts: Array<AccountReading>;
}
/**
 * 
 * @export
 * @interface LabelInstructionDeletedDto
 */
export interface LabelInstructionDeletedDto {
    /**
     * 
     * @type {boolean}
     * @memberof LabelInstructionDeletedDto
     */
    deleted: boolean;
}
/**
 * 
 * @export
 * @interface LabelInstructionDto
 */
export interface LabelInstructionDto {
    /**
     * 
     * @type {string}
     * @memberof LabelInstructionDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LabelInstructionDto
     */
    projectId: string | null;
    /**
     * Whether `label` names a label or a task type
     * @type {InstructionKind}
     * @memberof LabelInstructionDto
     */
    kind: InstructionKind;
    /**
     * 
     * @type {string}
     * @memberof LabelInstructionDto
     */
    label: string;
    /**
     * 
     * @type {string}
     * @memberof LabelInstructionDto
     */
    instructions: string;
    /**
     * 
     * @type {string}
     * @memberof LabelInstructionDto
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof LabelInstructionDto
     */
    updatedAt: string;
}


/**
 * 
 * @export
 * @interface LessonDedup
 */
export interface LessonDedup {
    /**
     * 
     * @type {string}
     * @memberof LessonDedup
     */
    verdict: LessonDedupVerdictEnum;
    /**
     * 
     * @type {string}
     * @memberof LessonDedup
     */
    handle: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonDedup
     */
    reviewReason?: string;
}


/**
 * @export
 */
export const LessonDedupVerdictEnum = {
    New: 'new',
    Refines: 'refines',
    BrokenAgain: 'broken_again'
} as const;
export type LessonDedupVerdictEnum = typeof LessonDedupVerdictEnum[keyof typeof LessonDedupVerdictEnum];

/**
 * 
 * @export
 * @interface LessonEstimate
 */
export interface LessonEstimate {
    /**
     * 
     * @type {AgentKind}
     * @memberof LessonEstimate
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof LessonEstimate
     */
    model: string | null;
    /**
     * 
     * @type {number}
     * @memberof LessonEstimate
     */
    tokens: number;
    /**
     * 
     * @type {number}
     * @memberof LessonEstimate
     */
    usd: number | null;
}


/**
 * 
 * @export
 * @interface LessonEvidence
 */
export interface LessonEvidence {
    /**
     * 
     * @type {number}
     * @memberof LessonEvidence
     */
    seq: number;
    /**
     * 
     * @type {string}
     * @memberof LessonEvidence
     */
    quote: string;
}
/**
 * 
 * @export
 * @interface LessonHistoryCounts
 */
export interface LessonHistoryCounts {
    /**
     * 
     * @type {number}
     * @memberof LessonHistoryCounts
     */
    total: number;
    /**
     * 
     * @type {number}
     * @memberof LessonHistoryCounts
     */
    saved: number;
    /**
     * Waiting for the user's review: proposed, left by a check that failed, or saved to memory pending review
     * @type {number}
     * @memberof LessonHistoryCounts
     */
    waiting: number;
    /**
     * Being checked by a second model
     * @type {number}
     * @memberof LessonHistoryCounts
     */
    checking: number;
    /**
     * Rejected, undone, dropped by the check, already remembered or failed
     * @type {number}
     * @memberof LessonHistoryCounts
     */
    notSaved: number;
}
/**
 * 
 * @export
 * @interface LessonHistoryPageDto
 */
export interface LessonHistoryPageDto {
    /**
     * One page of lessons of every status, newest first
     * @type {Array<LessonProposal>}
     * @memberof LessonHistoryPageDto
     */
    proposals: Array<LessonProposal>;
    /**
     * 
     * @type {string}
     * @memberof LessonHistoryPageDto
     */
    nextBefore: string | null;
    /**
     * Every lesson ever filed, counted over every row
     * @type {LessonHistoryCounts}
     * @memberof LessonHistoryPageDto
     */
    counts: LessonHistoryCounts;
}
/**
 * 
 * @export
 * @interface LessonInstructionsRoom
 */
export interface LessonInstructionsRoom {
    /**
     * 
     * @type {number}
     * @memberof LessonInstructionsRoom
     */
    maxChars: number;
    /**
     * 
     * @type {number}
     * @memberof LessonInstructionsRoom
     */
    charsWithLesson: number;
}
/**
 * 
 * @export
 * @interface LessonKnowledgeTarget
 */
export interface LessonKnowledgeTarget {
    /**
     * 
     * @type {string}
     * @memberof LessonKnowledgeTarget
     */
    kind: LessonKnowledgeTargetKindEnum;
    /**
     * Omitted means project, including older cards
     * @type {string}
     * @memberof LessonKnowledgeTarget
     */
    place?: LessonKnowledgeTargetPlaceEnum;
    /**
     * 
     * @type {string}
     * @memberof LessonKnowledgeTarget
     */
    handle: string | null;
}


/**
 * @export
 */
export const LessonKnowledgeTargetKindEnum = {
    Knowledge: 'knowledge'
} as const;
export type LessonKnowledgeTargetKindEnum = typeof LessonKnowledgeTargetKindEnum[keyof typeof LessonKnowledgeTargetKindEnum];

/**
 * @export
 */
export const LessonKnowledgeTargetPlaceEnum = {
    Project: 'project',
    Team: 'team'
} as const;
export type LessonKnowledgeTargetPlaceEnum = typeof LessonKnowledgeTargetPlaceEnum[keyof typeof LessonKnowledgeTargetPlaceEnum];

/**
 * 
 * @export
 * @interface LessonMemberInstructionsTarget
 */
export interface LessonMemberInstructionsTarget {
    /**
     * 
     * @type {string}
     * @memberof LessonMemberInstructionsTarget
     */
    kind: LessonMemberInstructionsTargetKindEnum;
    /**
     * 
     * @type {string}
     * @memberof LessonMemberInstructionsTarget
     */
    memberId: string;
}


/**
 * @export
 */
export const LessonMemberInstructionsTargetKindEnum = {
    MemberInstructions: 'member_instructions'
} as const;
export type LessonMemberInstructionsTargetKindEnum = typeof LessonMemberInstructionsTargetKindEnum[keyof typeof LessonMemberInstructionsTargetKindEnum];

/**
 * 
 * @export
 * @interface LessonMemoryTarget
 */
export interface LessonMemoryTarget {
    /**
     * 
     * @type {string}
     * @memberof LessonMemoryTarget
     */
    kind: LessonMemoryTargetKindEnum;
    /**
     * 
     * @type {string}
     * @memberof LessonMemoryTarget
     */
    scope: LessonMemoryTargetScopeEnum;
    /**
     * 
     * @type {string}
     * @memberof LessonMemoryTarget
     */
    type: LessonMemoryTargetTypeEnum;
}


/**
 * @export
 */
export const LessonMemoryTargetKindEnum = {
    Memory: 'memory'
} as const;
export type LessonMemoryTargetKindEnum = typeof LessonMemoryTargetKindEnum[keyof typeof LessonMemoryTargetKindEnum];

/**
 * @export
 */
export const LessonMemoryTargetScopeEnum = {
    Project: 'project',
    Team: 'team',
    Global: 'global'
} as const;
export type LessonMemoryTargetScopeEnum = typeof LessonMemoryTargetScopeEnum[keyof typeof LessonMemoryTargetScopeEnum];

/**
 * @export
 */
export const LessonMemoryTargetTypeEnum = {
    User: 'user',
    Feedback: 'feedback',
    Project: 'project',
    Reference: 'reference'
} as const;
export type LessonMemoryTargetTypeEnum = typeof LessonMemoryTargetTypeEnum[keyof typeof LessonMemoryTargetTypeEnum];

/**
 * 
 * @export
 * @interface LessonModelChoice
 */
export interface LessonModelChoice {
    /**
     * An agent kind; one this daemon does not know is ignored
     * @type {string}
     * @memberof LessonModelChoice
     */
    agent: string;
    /**
     * 
     * @type {string}
     * @memberof LessonModelChoice
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonModelChoice
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonModelChoice
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonModelChoice
     */
    contextWindow: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof LessonModelChoice
     */
    modelParameters: { [key: string]: string; };
}
/**
 * 
 * @export
 * @interface LessonOverlayTarget
 */
export interface LessonOverlayTarget {
    /**
     * 
     * @type {string}
     * @memberof LessonOverlayTarget
     */
    kind: LessonOverlayTargetKindEnum;
    /**
     * 
     * @type {string}
     * @memberof LessonOverlayTarget
     */
    memberId?: string;
}


/**
 * @export
 */
export const LessonOverlayTargetKindEnum = {
    OverlayInstructions: 'overlay_instructions'
} as const;
export type LessonOverlayTargetKindEnum = typeof LessonOverlayTargetKindEnum[keyof typeof LessonOverlayTargetKindEnum];


/**
 * 
 * @export
 */
export const LessonOverride = {
    On: 'on',
    Off: 'off'
} as const;
export type LessonOverride = typeof LessonOverride[keyof typeof LessonOverride];

/**
 * 
 * @export
 * @interface LessonPlaceMember
 */
export interface LessonPlaceMember {
    /**
     * 
     * @type {string}
     * @memberof LessonPlaceMember
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LessonPlaceMember
     */
    name: string;
}
/**
 * 
 * @export
 * @interface LessonPlaces
 */
export interface LessonPlaces {
    /**
     * 
     * @type {boolean}
     * @memberof LessonPlaces
     */
    project: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof LessonPlaces
     */
    team: boolean;
    /**
     * 
     * @type {string}
     * @memberof LessonPlaces
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonPlaces
     */
    teamSlug?: string;
    /**
     * 
     * @type {boolean}
     * @memberof LessonPlaces
     */
    overlay?: boolean;
    /**
     * 
     * @type {Array<LessonPlaceMember>}
     * @memberof LessonPlaces
     */
    members: Array<LessonPlaceMember>;
}
/**
 * 
 * @export
 * @interface LessonProjectInstructionsTarget
 */
export interface LessonProjectInstructionsTarget {
    /**
     * 
     * @type {string}
     * @memberof LessonProjectInstructionsTarget
     */
    kind: LessonProjectInstructionsTargetKindEnum;
}


/**
 * @export
 */
export const LessonProjectInstructionsTargetKindEnum = {
    ProjectInstructions: 'project_instructions'
} as const;
export type LessonProjectInstructionsTargetKindEnum = typeof LessonProjectInstructionsTargetKindEnum[keyof typeof LessonProjectInstructionsTargetKindEnum];

/**
 * 
 * @export
 * @interface LessonProposal
 */
export interface LessonProposal {
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    sourceRunId: string;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    sourceTitle: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    reflectionRunId: string;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    rule: string;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    why: string;
    /**
     * 
     * @type {LessonSignalKind}
     * @memberof LessonProposal
     */
    signalKind: LessonSignalKind;
    /**
     * 
     * @type {LessonEvidence}
     * @memberof LessonProposal
     */
    evidence: LessonEvidence;
    /**
     * 
     * @type {LessonTarget}
     * @memberof LessonProposal
     */
    target: LessonTarget;
    /**
     * 
     * @type {LessonDedup}
     * @memberof LessonProposal
     */
    dedup: LessonDedup;
    /**
     * 
     * @type {LessonProposalStatus}
     * @memberof LessonProposal
     */
    status: LessonProposalStatus;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    rejectReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    checkVerdict: LessonProposalCheckVerdictEnum | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    checkReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    memoryHandle: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    resultRef: string | null;
    /**
     * 
     * @type {LessonPlaces}
     * @memberof LessonProposal
     */
    places: LessonPlaces;
    /**
     * 
     * @type {LessonInstructionsRoom}
     * @memberof LessonProposal
     */
    instructionsRoom: LessonInstructionsRoom | null;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    moveUp: LessonProposalMoveUpEnum | null;
    /**
     * A waiting lesson that refines, or was broken again for, a memory entry filed outside the scope the lesson aims at, so neither Update rule nor Move up is applied to it; false otherwise, and for a lesson whose entry is gone
     * @type {boolean}
     * @memberof LessonProposal
     */
    entryOtherScope: boolean;
    /**
     * Undo applies: saved to memory as an entry of its own (Edit applies too), or a change filing made by itself to the memory entry it names. False once that entry is forgotten or deleted
     * @type {boolean}
     * @memberof LessonProposal
     */
    undoable: boolean;
    /**
     * Its own memory entry still waits for the user's review, so no agent uses it yet
     * @type {boolean}
     * @memberof LessonProposal
     */
    memoryPending: boolean;
    /**
     * False once the thread the lesson came from was deleted
     * @type {boolean}
     * @memberof LessonProposal
     */
    sourceExists: boolean;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof LessonProposal
     */
    decidedAt: string | null;
}


/**
 * @export
 */
export const LessonProposalCheckVerdictEnum = {
    Keep: 'keep',
    Rewrite: 'rewrite',
    Drop: 'drop'
} as const;
export type LessonProposalCheckVerdictEnum = typeof LessonProposalCheckVerdictEnum[keyof typeof LessonProposalCheckVerdictEnum];

/**
 * @export
 */
export const LessonProposalMoveUpEnum = {
    MemoryIndex: 'memory_index'
} as const;
export type LessonProposalMoveUpEnum = typeof LessonProposalMoveUpEnum[keyof typeof LessonProposalMoveUpEnum];

/**
 * 
 * @export
 * @interface LessonProposalListDto
 */
export interface LessonProposalListDto {
    /**
     * 
     * @type {Array<LessonProposal>}
     * @memberof LessonProposalListDto
     */
    proposals: Array<LessonProposal>;
}

/**
 * 
 * @export
 */
export const LessonProposalStatus = {
    Proposed: 'proposed',
    Checking: 'checking',
    Saved: 'saved',
    SkippedDuplicate: 'skipped_duplicate',
    Undone: 'undone',
    DroppedByCheck: 'dropped_by_check',
    CheckFailed: 'check_failed',
    Rejected: 'rejected',
    Failed: 'failed'
} as const;
export type LessonProposalStatus = typeof LessonProposalStatus[keyof typeof LessonProposalStatus];

/**
 * 
 * @export
 * @interface LessonReflectionFactsDto
 */
export interface LessonReflectionFactsDto {
    /**
     * 
     * @type {string}
     * @memberof LessonReflectionFactsDto
     */
    reflectionRunId: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof LessonReflectionFactsDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof LessonReflectionFactsDto
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonReflectionFactsDto
     */
    effort: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof LessonReflectionFactsDto
     */
    working: boolean;
    /**
     * 
     * @type {string}
     * @memberof LessonReflectionFactsDto
     */
    startedAt: string;
    /**
     * 
     * @type {number}
     * @memberof LessonReflectionFactsDto
     */
    durationMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof LessonReflectionFactsDto
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof LessonReflectionFactsDto
     */
    tokens: number | null;
}


/**
 * 
 * @export
 * @interface LessonSegment
 */
export interface LessonSegment {
    /**
     * 
     * @type {string}
     * @memberof LessonSegment
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LessonSegment
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof LessonSegment
     */
    sourceTitle: string | null;
    /**
     * 
     * @type {number}
     * @memberof LessonSegment
     */
    fromSeq: number;
    /**
     * 
     * @type {number}
     * @memberof LessonSegment
     */
    toSeq: number;
    /**
     * 
     * @type {LessonSegmentCloser}
     * @memberof LessonSegment
     */
    closedBy: LessonSegmentCloser;
    /**
     * 
     * @type {string}
     * @memberof LessonSegment
     */
    closedAt: string;
    /**
     * 
     * @type {Array<LessonSignalRef>}
     * @memberof LessonSegment
     */
    signals: Array<LessonSignalRef>;
    /**
     * 
     * @type {LessonSegmentStatus}
     * @memberof LessonSegment
     */
    status: LessonSegmentStatus;
    /**
     * 
     * @type {string}
     * @memberof LessonSegment
     */
    reflectionRunId: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonSegment
     */
    checkRunId: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonSegment
     */
    failReason: string | null;
    /**
     * 
     * @type {LessonEstimate}
     * @memberof LessonSegment
     */
    estimate: LessonEstimate;
    /**
     * 
     * @type {LessonEstimate}
     * @memberof LessonSegment
     */
    checkEstimate: LessonEstimate | null;
}



/**
 * 
 * @export
 */
export const LessonSegmentCloser = {
    Manual: 'manual',
    Archive: 'archive',
    Delete: 'delete'
} as const;
export type LessonSegmentCloser = typeof LessonSegmentCloser[keyof typeof LessonSegmentCloser];

/**
 * 
 * @export
 * @interface LessonSegmentListDto
 */
export interface LessonSegmentListDto {
    /**
     * 
     * @type {Array<LessonSegment>}
     * @memberof LessonSegmentListDto
     */
    segments: Array<LessonSegment>;
}

/**
 * 
 * @export
 */
export const LessonSegmentStatus = {
    Queued: 'queued',
    Reflecting: 'reflecting',
    Checking: 'checking',
    Reflected: 'reflected',
    Failed: 'failed',
    Empty: 'empty',
    Skipped: 'skipped'
} as const;
export type LessonSegmentStatus = typeof LessonSegmentStatus[keyof typeof LessonSegmentStatus];


/**
 * 
 * @export
 */
export const LessonSignalKind = {
    UserCorrection: 'user_correction',
    ApprovalRefused: 'approval_refused',
    ErrorThenSuccess: 'error_then_success',
    OutcomeFailed: 'outcome_failed',
    StageReopened: 'stage_reopened',
    ReviewFinding: 'review_finding',
    GoalUnmet: 'goal_unmet',
    PitfallNote: 'pitfall_note'
} as const;
export type LessonSignalKind = typeof LessonSignalKind[keyof typeof LessonSignalKind];

/**
 * 
 * @export
 * @interface LessonSignalRef
 */
export interface LessonSignalRef {
    /**
     * 
     * @type {LessonSignalKind}
     * @memberof LessonSignalRef
     */
    kind: LessonSignalKind;
    /**
     * 
     * @type {number}
     * @memberof LessonSignalRef
     */
    seq: number;
}


/**
 * 
 * @export
 * @interface LessonSpendByStep
 */
export interface LessonSpendByStep {
    /**
     * 
     * @type {number}
     * @memberof LessonSpendByStep
     */
    reflect: number;
    /**
     * 
     * @type {number}
     * @memberof LessonSpendByStep
     */
    check: number;
}
/**
 * @type LessonTarget
 * 
 * @export
 */
export type LessonTarget = LessonKnowledgeTarget | LessonMemberInstructionsTarget | LessonMemoryTarget | LessonOverlayTarget | LessonProjectInstructionsTarget | LessonTeamInstructionsTarget;
/**
 * 
 * @export
 * @interface LessonTeamInstructionsTarget
 */
export interface LessonTeamInstructionsTarget {
    /**
     * 
     * @type {string}
     * @memberof LessonTeamInstructionsTarget
     */
    kind: LessonTeamInstructionsTargetKindEnum;
}


/**
 * @export
 */
export const LessonTeamInstructionsTargetKindEnum = {
    TeamInstructions: 'team_instructions'
} as const;
export type LessonTeamInstructionsTargetKindEnum = typeof LessonTeamInstructionsTargetKindEnum[keyof typeof LessonTeamInstructionsTargetKindEnum];

/**
 * 
 * @export
 * @interface LessonTypicalSpend
 */
export interface LessonTypicalSpend {
    /**
     * How many finished runs the medians are taken over
     * @type {number}
     * @memberof LessonTypicalSpend
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof LessonTypicalSpend
     */
    usd: number | null;
    /**
     * 
     * @type {number}
     * @memberof LessonTypicalSpend
     */
    durationMs: number | null;
    /**
     * 
     * @type {string}
     * @memberof LessonTypicalSpend
     */
    model: string | null;
    /**
     * Whether only runs on the model this reflection would use were counted
     * @type {boolean}
     * @memberof LessonTypicalSpend
     */
    sameModel: boolean;
}
/**
 * 
 * @export
 * @interface LessonsConfigAckDto
 */
export interface LessonsConfigAckDto {
    /**
     * 
     * @type {string}
     * @memberof LessonsConfigAckDto
     */
    mode: LessonsConfigAckDtoModeEnum;
    /**
     * 
     * @type {LessonModelChoice}
     * @memberof LessonsConfigAckDto
     */
    reflector: LessonModelChoice | null;
    /**
     * 
     * @type {LessonModelChoice}
     * @memberof LessonsConfigAckDto
     */
    checker: LessonModelChoice | null;
}


/**
 * @export
 */
export const LessonsConfigAckDtoModeEnum = {
    Off: 'off',
    Auto: 'auto'
} as const;
export type LessonsConfigAckDtoModeEnum = typeof LessonsConfigAckDtoModeEnum[keyof typeof LessonsConfigAckDtoModeEnum];

/**
 * 
 * @export
 * @interface LessonsConfigDto
 */
export interface LessonsConfigDto {
    /**
     * 
     * @type {string}
     * @memberof LessonsConfigDto
     */
    mode: LessonsConfigDtoModeEnum;
    /**
     * 
     * @type {LessonModelChoice}
     * @memberof LessonsConfigDto
     */
    reflector: LessonModelChoice | null;
    /**
     * 
     * @type {LessonModelChoice}
     * @memberof LessonsConfigDto
     */
    checker: LessonModelChoice | null;
}


/**
 * @export
 */
export const LessonsConfigDtoModeEnum = {
    Off: 'off',
    Auto: 'auto'
} as const;
export type LessonsConfigDtoModeEnum = typeof LessonsConfigDtoModeEnum[keyof typeof LessonsConfigDtoModeEnum];

/**
 * 
 * @export
 * @interface LessonsReflectStartedDto
 */
export interface LessonsReflectStartedDto {
    /**
     * 
     * @type {string}
     * @memberof LessonsReflectStartedDto
     */
    reflectionRunId: string;
    /**
     * 
     * @type {string}
     * @memberof LessonsReflectStartedDto
     */
    segmentId: string;
    /**
     * 
     * @type {number}
     * @memberof LessonsReflectStartedDto
     */
    fromSeq: number;
    /**
     * 
     * @type {number}
     * @memberof LessonsReflectStartedDto
     */
    toSeq: number;
}
/**
 * 
 * @export
 * @interface LessonsSpendDto
 */
export interface LessonsSpendDto {
    /**
     * 
     * @type {number}
     * @memberof LessonsSpendDto
     */
    todayUsd: number;
    /**
     * 
     * @type {number}
     * @memberof LessonsSpendDto
     */
    monthUsd: number;
    /**
     * 
     * @type {LessonSpendByStep}
     * @memberof LessonsSpendDto
     */
    todayByStep: LessonSpendByStep;
    /**
     * 
     * @type {LessonSpendByStep}
     * @memberof LessonsSpendDto
     */
    monthByStep: LessonSpendByStep;
    /**
     * Threads reflected on today
     * @type {number}
     * @memberof LessonsSpendDto
     */
    reflectedToday: number;
    /**
     * Lessons saved to memory today
     * @type {number}
     * @memberof LessonsSpendDto
     */
    savedToday: number;
    /**
     * Reflections or checks this month whose CLI reported no cost
     * @type {number}
     * @memberof LessonsSpendDto
     */
    unpricedRuns: number;
    /**
     * 
     * @type {Array<LessonsSpendDtoFailedInner>}
     * @memberof LessonsSpendDto
     */
    failed: Array<LessonsSpendDtoFailedInner>;
}
/**
 * 
 * @export
 * @interface LessonsSpendDtoFailedInner
 */
export interface LessonsSpendDtoFailedInner {
    /**
     * 
     * @type {string}
     * @memberof LessonsSpendDtoFailedInner
     */
    segmentId: string;
    /**
     * 
     * @type {string}
     * @memberof LessonsSpendDtoFailedInner
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof LessonsSpendDtoFailedInner
     */
    sourceTitle: string | null;
    /**
     * 
     * @type {string}
     * @memberof LessonsSpendDtoFailedInner
     */
    reason: string | null;
    /**
     * Why the reflection failed, read from the CLI's own message: the account's usage limit, a lapsed sign-in, or anything else
     * @type {string}
     * @memberof LessonsSpendDtoFailedInner
     */
    cause: LessonsSpendDtoFailedInnerCauseEnum;
    /**
     * 
     * @type {string}
     * @memberof LessonsSpendDtoFailedInner
     */
    resetsAt: string | null;
}


/**
 * @export
 */
export const LessonsSpendDtoFailedInnerCauseEnum = {
    Limit: 'limit',
    SignedOut: 'signed_out',
    Other: 'other'
} as const;
export type LessonsSpendDtoFailedInnerCauseEnum = typeof LessonsSpendDtoFailedInnerCauseEnum[keyof typeof LessonsSpendDtoFailedInnerCauseEnum];

/**
 * 
 * @export
 * @interface LibraryExportOptionsDto
 */
export interface LibraryExportOptionsDto {
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDto
     */
    kind: LibraryExportOptionsDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDto
     */
    fileName: string;
    /**
     * Every agent the file holds; base = there only as a base
     * @type {Array<LibraryExportOptionsDtoAgentsInner>}
     * @memberof LibraryExportOptionsDto
     */
    agents: Array<LibraryExportOptionsDtoAgentsInner>;
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDto
     */
    baseTeam: string | null;
    /**
     * 
     * @type {Array<LibraryExportOptionsDtoDocumentsInner>}
     * @memberof LibraryExportOptionsDto
     */
    documents: Array<LibraryExportOptionsDtoDocumentsInner>;
}


/**
 * @export
 */
export const LibraryExportOptionsDtoKindEnum = {
    Agent: 'agent',
    Team: 'team'
} as const;
export type LibraryExportOptionsDtoKindEnum = typeof LibraryExportOptionsDtoKindEnum[keyof typeof LibraryExportOptionsDtoKindEnum];

/**
 * 
 * @export
 * @interface LibraryExportOptionsDtoAgentsInner
 */
export interface LibraryExportOptionsDtoAgentsInner {
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDtoAgentsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDtoAgentsInner
     */
    name: string;
    /**
     * 
     * @type {boolean}
     * @memberof LibraryExportOptionsDtoAgentsInner
     */
    base: boolean;
}
/**
 * 
 * @export
 * @interface LibraryExportOptionsDtoDocumentsInner
 */
export interface LibraryExportOptionsDtoDocumentsInner {
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDtoDocumentsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDtoDocumentsInner
     */
    title: string;
    /**
     * 
     * @type {number}
     * @memberof LibraryExportOptionsDtoDocumentsInner
     */
    bodyBytes: number;
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDtoDocumentsInner
     */
    place: LibraryExportOptionsDtoDocumentsInnerPlaceEnum;
    /**
     * 
     * @type {string}
     * @memberof LibraryExportOptionsDtoDocumentsInner
     */
    placeName: string;
    /**
     * 
     * @type {boolean}
     * @memberof LibraryExportOptionsDtoDocumentsInner
     */
    reviewed: boolean;
    /**
     * Goes with the file unless it is unticked
     * @type {boolean}
     * @memberof LibraryExportOptionsDtoDocumentsInner
     */
    ticked: boolean;
}


/**
 * @export
 */
export const LibraryExportOptionsDtoDocumentsInnerPlaceEnum = {
    Team: 'team',
    Project: 'project',
    Global: 'global'
} as const;
export type LibraryExportOptionsDtoDocumentsInnerPlaceEnum = typeof LibraryExportOptionsDtoDocumentsInnerPlaceEnum[keyof typeof LibraryExportOptionsDtoDocumentsInnerPlaceEnum];

/**
 * 
 * @export
 * @interface LibraryExportedDto
 */
export interface LibraryExportedDto {
    /**
     * 
     * @type {string}
     * @memberof LibraryExportedDto
     */
    path: string;
}
/**
 * 
 * @export
 * @interface LibraryImportItem
 */
export interface LibraryImportItem {
    /**
     * 
     * @type {string}
     * @memberof LibraryImportItem
     */
    key: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportItem
     */
    kind: LibraryImportItemKindEnum;
    /**
     * What the file was exported for
     * @type {boolean}
     * @memberof LibraryImportItem
     */
    main: boolean;
    /**
     * Its name in the file
     * @type {string}
     * @memberof LibraryImportItem
     */
    name: string;
    /**
     * same: yours is identical and is used; renamed: added under another name, yours of that name differs; mine: yours is used on the user's word
     * @type {string}
     * @memberof LibraryImportItem
     */
    state: LibraryImportItemStateEnum;
    /**
     * The name it ends up under in this library
     * @type {string}
     * @memberof LibraryImportItem
     */
    as: string;
    /**
     * 
     * @type {LibraryImportItemMine}
     * @memberof LibraryImportItem
     */
    mine: LibraryImportItemMine | null;
    /**
     * It as the file holds it, YAML
     * @type {string}
     * @memberof LibraryImportItem
     */
    text: string;
}


/**
 * @export
 */
export const LibraryImportItemKindEnum = {
    Agent: 'agent',
    Team: 'team'
} as const;
export type LibraryImportItemKindEnum = typeof LibraryImportItemKindEnum[keyof typeof LibraryImportItemKindEnum];

/**
 * @export
 */
export const LibraryImportItemStateEnum = {
    Same: 'same',
    New: 'new',
    Renamed: 'renamed',
    Mine: 'mine'
} as const;
export type LibraryImportItemStateEnum = typeof LibraryImportItemStateEnum[keyof typeof LibraryImportItemStateEnum];

/**
 * 
 * @export
 * @interface LibraryImportItemMine
 */
export interface LibraryImportItemMine {
    /**
     * 
     * @type {string}
     * @memberof LibraryImportItemMine
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportItemMine
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportItemMine
     */
    refusal: string | null;
}
/**
 * 
 * @export
 * @interface LibraryImportPreviewDto
 */
export interface LibraryImportPreviewDto {
    /**
     * 
     * @type {string}
     * @memberof LibraryImportPreviewDto
     */
    kind: LibraryImportPreviewDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportPreviewDto
     */
    name: string;
    /**
     * The file as read; an import of another refuses
     * @type {string}
     * @memberof LibraryImportPreviewDto
     */
    hash: string;
    /**
     * 
     * @type {Array<LibraryImportItem>}
     * @memberof LibraryImportPreviewDto
     */
    items: Array<LibraryImportItem>;
    /**
     * 
     * @type {Array<LibraryImportPreviewDtoDocumentsInner>}
     * @memberof LibraryImportPreviewDto
     */
    documents: Array<LibraryImportPreviewDtoDocumentsInner>;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportPreviewDto
     */
    documentsPlace: string | null;
    /**
     * Differences for agents the base team does not have here
     * @type {Array<string>}
     * @memberof LibraryImportPreviewDto
     */
    notApplied: Array<string>;
}


/**
 * @export
 */
export const LibraryImportPreviewDtoKindEnum = {
    Agent: 'agent',
    Team: 'team'
} as const;
export type LibraryImportPreviewDtoKindEnum = typeof LibraryImportPreviewDtoKindEnum[keyof typeof LibraryImportPreviewDtoKindEnum];

/**
 * 
 * @export
 * @interface LibraryImportPreviewDtoDocumentsInner
 */
export interface LibraryImportPreviewDtoDocumentsInner {
    /**
     * 
     * @type {string}
     * @memberof LibraryImportPreviewDtoDocumentsInner
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportPreviewDtoDocumentsInner
     */
    whenToRead: string;
    /**
     * Its handle in the file
     * @type {string}
     * @memberof LibraryImportPreviewDtoDocumentsInner
     */
    handle: string;
    /**
     * The handle it gets here: its own unless that one is taken
     * @type {string}
     * @memberof LibraryImportPreviewDtoDocumentsInner
     */
    as: string;
}
/**
 * 
 * @export
 * @interface LibraryImportedDto
 */
export interface LibraryImportedDto {
    /**
     * 
     * @type {string}
     * @memberof LibraryImportedDto
     */
    kind: LibraryImportedDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportedDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryImportedDto
     */
    name: string;
    /**
     * Agents added
     * @type {number}
     * @memberof LibraryImportedDto
     */
    agents: number;
    /**
     * 
     * @type {number}
     * @memberof LibraryImportedDto
     */
    documents: number;
}


/**
 * @export
 */
export const LibraryImportedDtoKindEnum = {
    Agent: 'agent',
    Team: 'team'
} as const;
export type LibraryImportedDtoKindEnum = typeof LibraryImportedDtoKindEnum[keyof typeof LibraryImportedDtoKindEnum];

/**
 * 
 * @export
 * @interface LibraryMigrationReportDto
 */
export interface LibraryMigrationReportDto {
    /**
     * 
     * @type {AgentLibraryMigrationReport}
     * @memberof LibraryMigrationReportDto
     */
    report: AgentLibraryMigrationReport | null;
}
/**
 * 
 * @export
 * @interface LibraryPlace
 */
export interface LibraryPlace {
    /**
     * 
     * @type {string}
     * @memberof LibraryPlace
     */
    kind: LibraryPlaceKindEnum;
    /**
     * 
     * @type {string}
     * @memberof LibraryPlace
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryPlace
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryPlace
     */
    projectId: string | null;
    /**
     * The teams that keep connection switches of their own for it: the place itself, or a team based on it
     * @type {Array<LibraryPlaceOwnConnectionsInInner>}
     * @memberof LibraryPlace
     */
    ownConnectionsIn?: Array<LibraryPlaceOwnConnectionsInInner>;
}


/**
 * @export
 */
export const LibraryPlaceKindEnum = {
    Agent: 'agent',
    Team: 'team',
    Project: 'project',
    Task: 'task',
    Schedule: 'schedule',
    RunConfig: 'run-config',
    Trigger: 'trigger'
} as const;
export type LibraryPlaceKindEnum = typeof LibraryPlaceKindEnum[keyof typeof LibraryPlaceKindEnum];

/**
 * 
 * @export
 * @interface LibraryPlaceOwnConnectionsInInner
 */
export interface LibraryPlaceOwnConnectionsInInner {
    /**
     * 
     * @type {string}
     * @memberof LibraryPlaceOwnConnectionsInInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LibraryPlaceOwnConnectionsInInner
     */
    name: string;
}
/**
 * 
 * @export
 * @interface LibraryPlacesDto
 */
export interface LibraryPlacesDto {
    /**
     * 
     * @type {Array<LibraryPlace>}
     * @memberof LibraryPlacesDto
     */
    places: Array<LibraryPlace>;
}
/**
 * 
 * @export
 * @interface LineBaselineDto
 */
export interface LineBaselineDto {
    /**
     * 
     * @type {string}
     * @memberof LineBaselineDto
     */
    baseSha: string | null;
}
/**
 * 
 * @export
 * @interface LineBaselineRequestDto
 */
export interface LineBaselineRequestDto {
    /**
     * the thread about to be measured
     * @type {string}
     * @memberof LineBaselineRequestDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof LineBaselineRequestDto
     */
    branch: string | null;
    /**
     * the repository the thread’s folder belongs to, as git names its top level
     * @type {string}
     * @memberof LineBaselineRequestDto
     */
    root: string;
    /**
     * a baseline the folder can no longer be measured from (its commit is gone, or the checkout no longer descends from it); replaced by this thread’s start commit
     * @type {string}
     * @memberof LineBaselineRequestDto
     */
    staleBaseSha?: string;
}
/**
 * 
 * @export
 * @interface LineSnapshotAckDto
 */
export interface LineSnapshotAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof LineSnapshotAckDto
     */
    recorded: LineSnapshotAckDtoRecordedEnum;
}


/**
 * @export
 */
export const LineSnapshotAckDtoRecordedEnum = {
    True: true
} as const;
export type LineSnapshotAckDtoRecordedEnum = typeof LineSnapshotAckDtoRecordedEnum[keyof typeof LineSnapshotAckDtoRecordedEnum];

/**
 * 
 * @export
 * @interface LineSnapshotDto
 */
export interface LineSnapshotDto {
    /**
     * the thread whose finished turn the measurement follows
     * @type {string}
     * @memberof LineSnapshotDto
     */
    runId: string;
    /**
     * the folder baseline the totals were measured against (`POST /v1/stats/line-baselines`); absent, the totals are the thread’s own and are counted per thread
     * @type {string}
     * @memberof LineSnapshotDto
     */
    baseSha?: string;
    /**
     * 
     * @type {string}
     * @memberof LineSnapshotDto
     */
    branch?: string | null;
    /**
     * the repository the folder belongs to, as its baseline was resolved for. Required with `baseSha`
     * @type {string}
     * @memberof LineSnapshotDto
     */
    root?: string;
    /**
     * lines added against the baseline, cumulative
     * @type {number}
     * @memberof LineSnapshotDto
     */
    linesAdded: number;
    /**
     * lines removed against the baseline, cumulative
     * @type {number}
     * @memberof LineSnapshotDto
     */
    linesRemoved: number;
    /**
     * true when the count is a lower bound: a listing was truncated, or some files were not counted
     * @type {boolean}
     * @memberof LineSnapshotDto
     */
    partial: boolean;
    /**
     * when the measurement was taken; the time the daemon received it when omitted
     * @type {string}
     * @memberof LineSnapshotDto
     */
    occurredAt?: string;
}
/**
 * 
 * @export
 * @interface LiveAction
 */
export interface LiveAction {
    /**
     * the publish row — what a press addresses
     * @type {number}
     * @memberof LiveAction
     */
    seq: number;
    /**
     * 
     * @type {string}
     * @memberof LiveAction
     */
    actionId: string;
    /**
     * 
     * @type {string}
     * @memberof LiveAction
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof LiveAction
     */
    conversationId: string;
    /**
     * 
     * @type {string}
     * @memberof LiveAction
     */
    label: string;
    /**
     * 
     * @type {string}
     * @memberof LiveAction
     */
    description?: string;
    /**
     * 
     * @type {boolean}
     * @memberof LiveAction
     */
    once: boolean;
    /**
     * 
     * @type {ActionSpec}
     * @memberof LiveAction
     */
    spec: ActionSpec;
    /**
     * 
     * @type {ActionPublisher}
     * @memberof LiveAction
     */
    publisher: ActionPublisher;
    /**
     * a press is under way
     * @type {boolean}
     * @memberof LiveAction
     */
    pending: boolean;
    /**
     * 
     * @type {ActionOutcomePayload}
     * @memberof LiveAction
     */
    lastOutcome?: ActionOutcomePayload;
}
/**
 * 
 * @export
 * @interface LocalFileDto
 */
export interface LocalFileDto {
    /**
     * the path as it was asked for
     * @type {string}
     * @memberof LocalFileDto
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof LocalFileDto
     */
    state: LocalFileDtoStateEnum;
    /**
     * 
     * @type {number}
     * @memberof LocalFileDto
     */
    size: number | null;
    /**
     * 
     * @type {string}
     * @memberof LocalFileDto
     */
    text: string | null;
    /**
     * whether the text is only the head of a larger file
     * @type {boolean}
     * @memberof LocalFileDto
     */
    truncated: boolean;
    /**
     * 
     * @type {string}
     * @memberof LocalFileDto
     */
    confirmReason: LocalFileDtoConfirmReasonEnum | null;
    /**
     * 
     * @type {string}
     * @memberof LocalFileDto
     */
    confirmToken: string | null;
    /**
     * the largest file shown whole, in bytes
     * @type {number}
     * @memberof LocalFileDto
     */
    limitBytes: number;
}


/**
 * @export
 */
export const LocalFileDtoStateEnum = {
    Text: 'text',
    Confirm: 'confirm',
    TooLarge: 'too-large',
    Binary: 'binary',
    Folder: 'folder'
} as const;
export type LocalFileDtoStateEnum = typeof LocalFileDtoStateEnum[keyof typeof LocalFileDtoStateEnum];

/**
 * @export
 */
export const LocalFileDtoConfirmReasonEnum = {
    Outside: 'outside',
    Sensitive: 'sensitive',
    Linked: 'linked'
} as const;
export type LocalFileDtoConfirmReasonEnum = typeof LocalFileDtoConfirmReasonEnum[keyof typeof LocalFileDtoConfirmReasonEnum];

/**
 * 
 * @export
 * @interface LocalImageDto
 */
export interface LocalImageDto {
    /**
     * the reference exactly as the agent wrote it — the renderer’s cache key
     * @type {string}
     * @memberof LocalImageDto
     */
    path: string;
    /**
     * 
     * @type {AttachmentMediaType}
     * @memberof LocalImageDto
     */
    mediaType: AttachmentMediaType;
    /**
     * base64-encoded image bytes
     * @type {string}
     * @memberof LocalImageDto
     */
    data: string;
}


/**
 * 
 * @export
 * @interface LocalImageSize
 */
export interface LocalImageSize {
    /**
     * the reference exactly as the agent wrote it
     * @type {string}
     * @memberof LocalImageSize
     */
    path: string;
    /**
     * 
     * @type {number}
     * @memberof LocalImageSize
     */
    width: number | null;
    /**
     * 
     * @type {number}
     * @memberof LocalImageSize
     */
    height: number | null;
    /**
     * 
     * @type {string}
     * @memberof LocalImageSize
     */
    refusal: string | null;
}
/**
 * 
 * @export
 * @interface LocalImageSizesDto
 */
export interface LocalImageSizesDto {
    /**
     * 
     * @type {Array<LocalImageSize>}
     * @memberof LocalImageSizesDto
     */
    images: Array<LocalImageSize>;
}
/**
 * 
 * @export
 * @interface LoginCodeBodyDto
 */
export interface LoginCodeBodyDto {
    /**
     * 
     * @type {string}
     * @memberof LoginCodeBodyDto
     */
    code: string;
}
/**
 * 
 * @export
 * @interface LoginReturnBodyDto
 */
export interface LoginReturnBodyDto {
    /**
     * 
     * @type {string}
     * @memberof LoginReturnBodyDto
     */
    query: string;
}
/**
 * 
 * @export
 * @interface LoginSessionDto
 */
export interface LoginSessionDto {
    /**
     * 
     * @type {string}
     * @memberof LoginSessionDto
     */
    id: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof LoginSessionDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof LoginSessionDto
     */
    status: LoginSessionDtoStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof LoginSessionDto
     */
    url: string | null;
    /**
     * 
     * @type {string}
     * @memberof LoginSessionDto
     */
    message: string | null;
    /**
     * 
     * @type {LoginSessionDtoReturnsTo}
     * @memberof LoginSessionDto
     */
    returnsTo?: LoginSessionDtoReturnsTo;
    /**
     * What was learned of the account since an account sign-in ended, which its outcome no longer answers for: macOS withholds the saved login (the sign-in then reads failed, for that reason), or the account works again. Absent while the outcome stands
     * @type {string}
     * @memberof LoginSessionDto
     */
    overtakenBy?: LoginSessionDtoOvertakenByEnum;
}


/**
 * @export
 */
export const LoginSessionDtoStatusEnum = {
    Waiting: 'waiting',
    NeedsCode: 'needs_code',
    Verifying: 'verifying',
    Succeeded: 'succeeded',
    Failed: 'failed',
    Cancelled: 'cancelled'
} as const;
export type LoginSessionDtoStatusEnum = typeof LoginSessionDtoStatusEnum[keyof typeof LoginSessionDtoStatusEnum];

/**
 * @export
 */
export const LoginSessionDtoOvertakenByEnum = {
    Keychain: 'keychain',
    SignedIn: 'signed-in'
} as const;
export type LoginSessionDtoOvertakenByEnum = typeof LoginSessionDtoOvertakenByEnum[keyof typeof LoginSessionDtoOvertakenByEnum];

/**
 * Where the page sends the browser back to on the computer the CLI runs on, for a sign-in whose browser is on another one
 * @export
 * @interface LoginSessionDtoReturnsTo
 */
export interface LoginSessionDtoReturnsTo {
    /**
     * 
     * @type {string}
     * @memberof LoginSessionDtoReturnsTo
     */
    host: LoginSessionDtoReturnsToHostEnum;
    /**
     * 
     * @type {number}
     * @memberof LoginSessionDtoReturnsTo
     */
    port: number;
    /**
     * 
     * @type {string}
     * @memberof LoginSessionDtoReturnsTo
     */
    path: string;
}


/**
 * @export
 */
export const LoginSessionDtoReturnsToHostEnum = {
    Localhost: 'localhost',
    _127001: '127.0.0.1',
    _1: '[::1]'
} as const;
export type LoginSessionDtoReturnsToHostEnum = typeof LoginSessionDtoReturnsToHostEnum[keyof typeof LoginSessionDtoReturnsToHostEnum];

/**
 * 
 * @export
 * @interface LoginsForgottenDto
 */
export interface LoginsForgottenDto {
    /**
     * Ids of sign-ins erased there whose vendor did not confirm the end
     * @type {Array<string>}
     * @memberof LoginsForgottenDto
     */
    unconfirmed: Array<string>;
    /**
     * Sign-ins that could not be erased there; asking again tries again
     * @type {Array<string>}
     * @memberof LoginsForgottenDto
     */
    left: Array<string>;
}
/**
 * 
 * @export
 * @interface LoginsThereDto
 */
export interface LoginsThereDto {
    /**
     * Said back with a sign-in: one given in an earlier term is late
     * @type {string}
     * @memberof LoginsThereDto
     */
    term: string;
    /**
     * CLIs installed there
     * @type {Array<AgentKind>}
     * @memberof LoginsThereDto
     */
    agents: Array<AgentKind>;
    /**
     * 
     * @type {Array<LoginsThereDtoLoginsInner>}
     * @memberof LoginsThereDto
     */
    logins: Array<LoginsThereDtoLoginsInner>;
}
/**
 * 
 * @export
 * @interface LoginsThereDtoLoginsInner
 */
export interface LoginsThereDtoLoginsInner {
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInner
     */
    standing: LoginsThereDtoLoginsInnerStandingEnum;
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInner
     */
    mark: string | null;
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInner
     */
    from: string | null;
    /**
     * 
     * @type {LoginsThereDtoLoginsInnerBlocked}
     * @memberof LoginsThereDtoLoginsInner
     */
    blocked: LoginsThereDtoLoginsInnerBlocked | null;
    /**
     * 
     * @type {Array<LoginsThereDtoLoginsInnerHostsInner>}
     * @memberof LoginsThereDtoLoginsInner
     */
    hosts?: Array<LoginsThereDtoLoginsInnerHostsInner> | null;
}


/**
 * @export
 */
export const LoginsThereDtoLoginsInnerStandingEnum = {
    Missing: 'missing',
    Held: 'held',
    Refused: 'refused',
    Own: 'own',
    Ended: 'ended'
} as const;
export type LoginsThereDtoLoginsInnerStandingEnum = typeof LoginsThereDtoLoginsInnerStandingEnum[keyof typeof LoginsThereDtoLoginsInnerStandingEnum];

/**
 * 
 * @export
 * @interface LoginsThereDtoLoginsInnerBlocked
 */
export interface LoginsThereDtoLoginsInnerBlocked {
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInnerBlocked
     */
    reason: string;
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInnerBlocked
     */
    fix: string | null;
}
/**
 * 
 * @export
 * @interface LoginsThereDtoLoginsInnerHostsInner
 */
export interface LoginsThereDtoLoginsInnerHostsInner {
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInnerHostsInner
     */
    host: string;
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInnerHostsInner
     */
    standing: LoginsThereDtoLoginsInnerHostsInnerStandingEnum;
    /**
     * 
     * @type {string}
     * @memberof LoginsThereDtoLoginsInnerHostsInner
     */
    mark: string | null;
    /**
     * False while the host gives this machine no answer
     * @type {boolean}
     * @memberof LoginsThereDtoLoginsInnerHostsInner
     */
    answers: boolean;
}


/**
 * @export
 */
export const LoginsThereDtoLoginsInnerHostsInnerStandingEnum = {
    Missing: 'missing',
    Held: 'held',
    Refused: 'refused',
    Own: 'own',
    Ended: 'ended'
} as const;
export type LoginsThereDtoLoginsInnerHostsInnerStandingEnum = typeof LoginsThereDtoLoginsInnerHostsInnerStandingEnum[keyof typeof LoginsThereDtoLoginsInnerHostsInnerStandingEnum];

/**
 * 
 * @export
 * @interface LogoutResultDto
 */
export interface LogoutResultDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof LogoutResultDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {boolean}
     * @memberof LogoutResultDto
     */
    ok: boolean;
    /**
     * 
     * @type {string}
     * @memberof LogoutResultDto
     */
    unavailableReason: string | null;
}


/**
 * 
 * @export
 * @interface MachineFactsDto
 */
export interface MachineFactsDto {
    /**
     * 
     * @type {number}
     * @memberof MachineFactsDto
     */
    format: number;
    /**
     * CLIs installed on this machine
     * @type {Array<AgentKind>}
     * @memberof MachineFactsDto
     */
    agents: Array<AgentKind>;
}
/**
 * 
 * @export
 * @interface MachineKeyAgentDto
 */
export interface MachineKeyAgentDto {
    /**
     * 
     * @type {string}
     * @memberof MachineKeyAgentDto
     */
    id: string;
    /**
     * Where `ssh` finds it
     * @type {string}
     * @memberof MachineKeyAgentDto
     */
    socket: string;
}
/**
 * 
 * @export
 * @interface MachineKeyDto
 */
export interface MachineKeyDto {
    /**
     * 
     * @type {string}
     * @memberof MachineKeyDto
     */
    id: string;
    /**
     * As a line of authorized_keys names it
     * @type {string}
     * @memberof MachineKeyDto
     */
    publicKey: string;
}
/**
 * 
 * @export
 * @interface MachineKeyLoadDto
 */
export interface MachineKeyLoadDto {
    /**
     * 
     * @type {MachineKeyLoadDtoKey}
     * @memberof MachineKeyLoadDto
     */
    key: MachineKeyLoadDtoKey;
}
/**
 * 
 * @export
 * @interface MachineKeyLoadDtoKey
 */
export interface MachineKeyLoadDtoKey {
    /**
     * 
     * @type {string}
     * @memberof MachineKeyLoadDtoKey
     */
    id: string;
    /**
     * A key that is kept nowhere: the one of a connection line
     * @type {string}
     * @memberof MachineKeyLoadDtoKey
     */
    once: string;
}
/**
 * 
 * @export
 * @interface MachineKeyLoadDtoKeyAnyOf
 */
export interface MachineKeyLoadDtoKeyAnyOf {
    /**
     * 
     * @type {string}
     * @memberof MachineKeyLoadDtoKeyAnyOf
     */
    id: string;
}
/**
 * 
 * @export
 * @interface MachineKeyLoadDtoKeyAnyOf1
 */
export interface MachineKeyLoadDtoKeyAnyOf1 {
    /**
     * A key that is kept nowhere: the one of a connection line
     * @type {string}
     * @memberof MachineKeyLoadDtoKeyAnyOf1
     */
    once: string;
}

/**
 * 
 * @export
 */
export const MachineLinkState = {
    Ready: 'ready',
    Connecting: 'connecting',
    NoAnswer: 'no-answer',
    NeedsUpdate: 'needs-update'
} as const;
export type MachineLinkState = typeof MachineLinkState[keyof typeof MachineLinkState];

/**
 * 
 * @export
 * @interface MachineLinksConfigDto
 */
export interface MachineLinksConfigDto {
    /**
     * 
     * @type {Array<MachineLinksConfigDtoMachinesInner>}
     * @memberof MachineLinksConfigDto
     */
    machines: Array<MachineLinksConfigDtoMachinesInner>;
    /**
     * 
     * @type {MachineLinksConfigDtoGitIdentity}
     * @memberof MachineLinksConfigDto
     */
    gitIdentity?: MachineLinksConfigDtoGitIdentity | null;
    /**
     * 
     * @type {number}
     * @memberof MachineLinksConfigDto
     */
    codeDoor?: number | null;
}
/**
 * 
 * @export
 * @interface MachineLinksConfigDtoGitIdentity
 */
export interface MachineLinksConfigDtoGitIdentity {
    /**
     * 
     * @type {string}
     * @memberof MachineLinksConfigDtoGitIdentity
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof MachineLinksConfigDtoGitIdentity
     */
    email: string;
}
/**
 * 
 * @export
 * @interface MachineLinksConfigDtoMachinesInner
 */
export interface MachineLinksConfigDtoMachinesInner {
    /**
     * 
     * @type {string}
     * @memberof MachineLinksConfigDtoMachinesInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof MachineLinksConfigDtoMachinesInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof MachineLinksConfigDtoMachinesInner
     */
    geniroId: string;
    /**
     * 
     * @type {MachineLinkState}
     * @memberof MachineLinksConfigDtoMachinesInner
     */
    state: MachineLinkState;
    /**
     * 
     * @type {string}
     * @memberof MachineLinksConfigDtoMachinesInner
     */
    silentSince: string | null;
    /**
     * 
     * @type {number}
     * @memberof MachineLinksConfigDtoMachinesInner
     */
    port: number | null;
    /**
     * 
     * @type {string}
     * @memberof MachineLinksConfigDtoMachinesInner
     */
    session: string | null;
}


/**
 * 
 * @export
 * @interface MachinePlace
 */
export interface MachinePlace {
    /**
     * What a start is given to run there: `machine:<id>`
     * @type {string}
     * @memberof MachinePlace
     */
    location: string;
    /**
     * 
     * @type {string}
     * @memberof MachinePlace
     */
    name: string;
    /**
     * 
     * @type {MachineLinkState}
     * @memberof MachinePlace
     */
    state: MachineLinkState;
    /**
     * 
     * @type {string}
     * @memberof MachinePlace
     */
    silentSince: string | null;
    /**
     * CLIs installed there, as last read
     * @type {Array<AgentKind>}
     * @memberof MachinePlace
     */
    agents: Array<AgentKind>;
}


/**
 * 
 * @export
 * @interface MachinePlacesDto
 */
export interface MachinePlacesDto {
    /**
     * 
     * @type {Array<MachinePlace>}
     * @memberof MachinePlacesDto
     */
    machines: Array<MachinePlace>;
}
/**
 * 
 * @export
 * @interface MachineSetupState
 */
export interface MachineSetupState {
    /**
     * 
     * @type {string}
     * @memberof MachineSetupState
     */
    machineId: string;
    /**
     * 
     * @type {boolean}
     * @memberof MachineSetupState
     */
    running: boolean;
    /**
     * 
     * @type {Array<SetupRow>}
     * @memberof MachineSetupState
     */
    rows: Array<SetupRow>;
}
/**
 * 
 * @export
 * @interface MachineSetupsDto
 */
export interface MachineSetupsDto {
    /**
     * 
     * @type {Array<MachineSetupState>}
     * @memberof MachineSetupsDto
     */
    machines: Array<MachineSetupState>;
    /**
     * Of every shared sign-in
     * @type {Array<SignInVendor>}
     * @memberof MachineSetupsDto
     */
    vendors: Array<SignInVendor>;
    /**
     * Made for a machine that no longer works by it, and its host did not confirm the end: tried again by itself
     * @type {Array<UnrevokedToken>}
     * @memberof MachineSetupsDto
     */
    unrevoked: Array<UnrevokedToken>;
}
/**
 * 
 * @export
 * @interface MachineStartDto
 */
export interface MachineStartDto {
    /**
     * 
     * @type {number}
     * @memberof MachineStartDto
     */
    format: number;
    /**
     * 
     * @type {MachineStartDtoHome}
     * @memberof MachineStartDto
     */
    home: MachineStartDtoHome;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDto
     */
    projectInstructions: string | null;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDto
     */
    note: string | null;
    /**
     * 
     * @type {MachineStartDtoChat}
     * @memberof MachineStartDto
     */
    chat?: MachineStartDtoChat;
    /**
     * 
     * @type {MachineStartDtoTeam}
     * @memberof MachineStartDto
     */
    team?: MachineStartDtoTeam;
}
/**
 * 
 * @export
 * @interface MachineStartDtoChat
 */
export interface MachineStartDtoChat {
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    runId?: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof MachineStartDtoChat
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof MachineStartDtoChat
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    title?: string;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof MachineStartDtoChat
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof MachineStartDtoChat
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof MachineStartDtoChat
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof MachineStartDtoChat
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * `machine:<id>`: a machine of Settings → Machines. Absent: this Mac
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    location?: string | null;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    resumeSessionId?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    projectId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    firstMessage?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    taskInstructions?: string;
    /**
     * 
     * @type {boolean}
     * @memberof MachineStartDtoChat
     */
    startedUnattended?: boolean;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChat
     */
    openingNote?: string;
    /**
     * 
     * @type {MachineStartDtoChatAllOfStartedBy}
     * @memberof MachineStartDtoChat
     */
    startedBy?: MachineStartDtoChatAllOfStartedBy;
}


/**
 * The access key of a program that asked for the chat
 * @export
 * @interface MachineStartDtoChatAllOfStartedBy
 */
export interface MachineStartDtoChatAllOfStartedBy {
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChatAllOfStartedBy
     */
    keyId: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChatAllOfStartedBy
     */
    keyName: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoChatAllOfStartedBy
     */
    digest: string;
}
/**
 * Whose chat it is: its memory, knowledge and MCP servers are what that Geniro shares
 * @export
 * @interface MachineStartDtoHome
 */
export interface MachineStartDtoHome {
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoHome
     */
    geniroId: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoHome
     */
    projectId: string | null;
}
/**
 * 
 * @export
 * @interface MachineStartDtoTeam
 */
export interface MachineStartDtoTeam {
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    runId?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    prompt: string;
    /**
     * 
     * @type {Array<SendMessageDtoImagesInner>}
     * @memberof MachineStartDtoTeam
     */
    images?: Array<SendMessageDtoImagesInner>;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof MachineStartDtoTeam
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof MachineStartDtoTeam
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    projectId?: string | null;
    /**
     * `machine:<id>`: a machine of Settings → Machines. Absent: this Mac
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    location?: string | null;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    title?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    taskInstructions?: string;
    /**
     * 
     * @type {boolean}
     * @memberof MachineStartDtoTeam
     */
    startedUnattended?: boolean;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    openingNote?: string;
    /**
     * 
     * @type {MachineStartDtoChatAllOfStartedBy}
     * @memberof MachineStartDtoTeam
     */
    startedBy?: MachineStartDtoChatAllOfStartedBy;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    slug: string;
    /**
     * When a person typed its prompt; left out for any other
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    typedAt?: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof MachineStartDtoTeam
     */
    commitIdentity: string | null;
    /**
     * 
     * @type {Team}
     * @memberof MachineStartDtoTeam
     */
    team: Team;
}
/**
 * 
 * @export
 * @interface MarkRunReadDto
 */
export interface MarkRunReadDto {
    /**
     * 
     * @type {number}
     * @memberof MarkRunReadDto
     */
    seq: number;
}
/**
 * 
 * @export
 * @interface McpAccountSwitches
 */
export interface McpAccountSwitches {
    /**
     * The CLI whose account it is
     * @type {AgentKind}
     * @memberof McpAccountSwitches
     */
    agent: AgentKind;
    /**
     * Its config directory; omitted = the CLI’s default account
     * @type {string}
     * @memberof McpAccountSwitches
     */
    configDir?: string;
    /**
     * MCP servers off on this account alone, by the name the CLI gives them there
     * @type {Array<string>}
     * @memberof McpAccountSwitches
     */
    mcpDisabled?: Array<string>;
    /**
     * The only MCP servers this account loads besides geniro’s own; an older setting, never to be added
     * @type {Array<string>}
     * @memberof McpAccountSwitches
     */
    mcpAllowed?: Array<string>;
    /**
     * Geniro registry servers off on this account alone, by id
     * @type {Array<string>}
     * @memberof McpAccountSwitches
     */
    mcpRegistryDisabled?: Array<string>;
}


/**
 * 
 * @export
 * @interface McpDiscoverRequestDto
 */
export interface McpDiscoverRequestDto {
    /**
     * 
     * @type {Array<MemoryImportPreviewRequestDtoProfilesInner>}
     * @memberof McpDiscoverRequestDto
     */
    profiles: Array<MemoryImportPreviewRequestDtoProfilesInner>;
    /**
     * 
     * @type {McpDiscoverRequestDtoOnly}
     * @memberof McpDiscoverRequestDto
     */
    only?: McpDiscoverRequestDtoOnly;
}
/**
 * List only the servers this profile has that are not moved yet
 * @export
 * @interface McpDiscoverRequestDtoOnly
 */
export interface McpDiscoverRequestDtoOnly {
    /**
     * 
     * @type {AgentKind}
     * @memberof McpDiscoverRequestDtoOnly
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoverRequestDtoOnly
     */
    dir: string | null;
}


/**
 * 
 * @export
 * @interface McpDiscoveredListDto
 */
export interface McpDiscoveredListDto {
    /**
     * 
     * @type {Array<McpDiscoveredServer>}
     * @memberof McpDiscoveredListDto
     */
    servers: Array<McpDiscoveredServer>;
    /**
     * CLI configs that could not be read, and why
     * @type {Array<McpDiscoveredListDtoUnreadableInner>}
     * @memberof McpDiscoveredListDto
     */
    unreadable: Array<McpDiscoveredListDtoUnreadableInner>;
}
/**
 * 
 * @export
 * @interface McpDiscoveredListDtoUnreadableInner
 */
export interface McpDiscoveredListDtoUnreadableInner {
    /**
     * 
     * @type {AgentKind}
     * @memberof McpDiscoveredListDtoUnreadableInner
     */
    cli: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredListDtoUnreadableInner
     */
    file: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredListDtoUnreadableInner
     */
    reason: string;
}


/**
 * 
 * @export
 * @interface McpDiscoveredServer
 */
export interface McpDiscoveredServer {
    /**
     * Stable for one URL or one command line
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    key: string;
    /**
     * The registry name it moves under
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    kind: McpDiscoveredServerKindEnum;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    target: string;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    signIn: McpDiscoveredServerSignInEnum;
    /**
     * Secret values written in the CLI config, for Copy key
     * @type {number}
     * @memberof McpDiscoveredServer
     */
    secretCount: number;
    /**
     * 
     * @type {Array<McpDiscoveredSource>}
     * @memberof McpDiscoveredServer
     */
    sources: Array<McpDiscoveredSource>;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    destination: McpDiscoveredServerDestinationEnum;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    folder: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    projectName: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    blocked: string | null;
    /**
     * A key is written into its address or command line, so it is added by hand with the key in a secret field
     * @type {boolean}
     * @memberof McpDiscoveredServer
     */
    keyInDefinition: boolean;
    /**
     * Its destination list already has the name
     * @type {boolean}
     * @memberof McpDiscoveredServer
     */
    nameTaken: boolean;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    inGeniro: string | null;
    /**
     * Registry ids, in any place, of Geniro servers with the same URL or command line
     * @type {Array<string>}
     * @memberof McpDiscoveredServer
     */
    heldIn: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredServer
     */
    renamedFrom: string | null;
}


/**
 * @export
 */
export const McpDiscoveredServerKindEnum = {
    Remote: 'remote',
    Command: 'command'
} as const;
export type McpDiscoveredServerKindEnum = typeof McpDiscoveredServerKindEnum[keyof typeof McpDiscoveredServerKindEnum];

/**
 * @export
 */
export const McpDiscoveredServerSignInEnum = {
    Oauth: 'oauth',
    HeaderKey: 'header_key',
    EnvSecrets: 'env_secrets',
    None: 'none',
    Unknown: 'unknown'
} as const;
export type McpDiscoveredServerSignInEnum = typeof McpDiscoveredServerSignInEnum[keyof typeof McpDiscoveredServerSignInEnum];

/**
 * @export
 */
export const McpDiscoveredServerDestinationEnum = {
    Global: 'global',
    Project: 'project',
    NoProject: 'no_project'
} as const;
export type McpDiscoveredServerDestinationEnum = typeof McpDiscoveredServerDestinationEnum[keyof typeof McpDiscoveredServerDestinationEnum];

/**
 * 
 * @export
 * @interface McpDiscoveredSource
 */
export interface McpDiscoveredSource {
    /**
     * 
     * @type {AgentKind}
     * @memberof McpDiscoveredSource
     */
    cli: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredSource
     */
    profile: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredSource
     */
    profileName: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredSource
     */
    scope: McpDiscoveredSourceScopeEnum;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredSource
     */
    folder: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredSource
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof McpDiscoveredSource
     */
    file: string | null;
    /**
     * A registry file already names this source
     * @type {boolean}
     * @memberof McpDiscoveredSource
     */
    moved: boolean;
    /**
     * Names this source in a move
     * @type {string}
     * @memberof McpDiscoveredSource
     */
    id: string;
    /**
     * Moved by default: every profile of a server with no sign-in, only the first profile of each CLI for one signed in or keyed
     * @type {boolean}
     * @memberof McpDiscoveredSource
     */
    ticked: boolean;
}


/**
 * @export
 */
export const McpDiscoveredSourceScopeEnum = {
    User: 'user',
    Local: 'local',
    Project: 'project',
    Plugin: 'plugin',
    Connector: 'connector'
} as const;
export type McpDiscoveredSourceScopeEnum = typeof McpDiscoveredSourceScopeEnum[keyof typeof McpDiscoveredSourceScopeEnum];

/**
 * 
 * @export
 * @interface McpMatchingCopiesDto
 */
export interface McpMatchingCopiesDto {
    /**
     * The CLI copies of this URL or command line; `ticked` is each CLI's default profile
     * @type {Array<McpDiscoveredSource>}
     * @memberof McpMatchingCopiesDto
     */
    copies: Array<McpDiscoveredSource>;
}
/**
 * 
 * @export
 * @interface McpMatchingCopiesRequestDto
 */
export interface McpMatchingCopiesRequestDto {
    /**
     * 
     * @type {Array<MemoryImportPreviewRequestDtoProfilesInner>}
     * @memberof McpMatchingCopiesRequestDto
     */
    profiles: Array<MemoryImportPreviewRequestDtoProfilesInner>;
    /**
     * 
     * @type {string}
     * @memberof McpMatchingCopiesRequestDto
     */
    kind: McpMatchingCopiesRequestDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof McpMatchingCopiesRequestDto
     */
    url?: string;
    /**
     * 
     * @type {string}
     * @memberof McpMatchingCopiesRequestDto
     */
    command?: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof McpMatchingCopiesRequestDto
     */
    args?: Array<string>;
}


/**
 * @export
 */
export const McpMatchingCopiesRequestDtoKindEnum = {
    Remote: 'remote',
    Command: 'command'
} as const;
export type McpMatchingCopiesRequestDtoKindEnum = typeof McpMatchingCopiesRequestDtoKindEnum[keyof typeof McpMatchingCopiesRequestDtoKindEnum];

/**
 * 
 * @export
 * @interface McpMoveRequestDto
 */
export interface McpMoveRequestDto {
    /**
     * 
     * @type {Array<MemoryImportPreviewRequestDtoProfilesInner>}
     * @memberof McpMoveRequestDto
     */
    profiles: Array<MemoryImportPreviewRequestDtoProfilesInner>;
    /**
     * 
     * @type {Array<McpMoveRequestDtoItemsInner>}
     * @memberof McpMoveRequestDto
     */
    items: Array<McpMoveRequestDtoItemsInner>;
}
/**
 * 
 * @export
 * @interface McpMoveRequestDtoItemsInner
 */
export interface McpMoveRequestDtoItemsInner {
    /**
     * 
     * @type {string}
     * @memberof McpMoveRequestDtoItemsInner
     */
    key: string;
    /**
     * The registry name to move it under; its found name by default
     * @type {string}
     * @memberof McpMoveRequestDtoItemsInner
     */
    name?: string;
    /**
     * The source ids to move and switch off; the ticked ones by default
     * @type {Array<string>}
     * @memberof McpMoveRequestDtoItemsInner
     */
    sources?: Array<string>;
    /**
     * Move a folder server to the global list instead of its project
     * @type {boolean}
     * @memberof McpMoveRequestDtoItemsInner
     */
    toGlobal?: boolean;
    /**
     * Move it into this project instead of where it was found
     * @type {string}
     * @memberof McpMoveRequestDtoItemsInner
     */
    projectId?: string;
    /**
     * Tie the chosen CLI copies to the server but leave them on on Geniro's turns
     * @type {boolean}
     * @memberof McpMoveRequestDtoItemsInner
     */
    keepCopiesOn?: boolean;
}
/**
 * 
 * @export
 * @interface McpMoveResultDto
 */
export interface McpMoveResultDto {
    /**
     * Registry ids written
     * @type {Array<string>}
     * @memberof McpMoveResultDto
     */
    moved: Array<string>;
    /**
     * 
     * @type {Array<MemoryImportResultDtoSkippedInner>}
     * @memberof McpMoveResultDto
     */
    skipped: Array<MemoryImportResultDtoSkippedInner>;
}
/**
 * 
 * @export
 * @interface McpMovedFrom
 */
export interface McpMovedFrom {
    /**
     * 
     * @type {AgentKind}
     * @memberof McpMovedFrom
     */
    cli: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof McpMovedFrom
     */
    profile: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpMovedFrom
     */
    scope: McpMovedFromScopeEnum;
    /**
     * 
     * @type {string}
     * @memberof McpMovedFrom
     */
    folder?: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpMovedFrom
     */
    name: string;
    /**
     * The CLI keeps loading this copy on Geniro's turns; absent or false switches it off
     * @type {boolean}
     * @memberof McpMovedFrom
     */
    on?: boolean;
    /**
     * The hash of the URL or command line it was moved at; a copy defined anew elsewhere is another server
     * @type {string}
     * @memberof McpMovedFrom
     */
    match?: string;
}


/**
 * @export
 */
export const McpMovedFromScopeEnum = {
    User: 'user',
    Local: 'local',
    Project: 'project',
    Plugin: 'plugin',
    Connector: 'connector'
} as const;
export type McpMovedFromScopeEnum = typeof McpMovedFromScopeEnum[keyof typeof McpMovedFromScopeEnum];

/**
 * 
 * @export
 * @interface McpOAuthClientRequestDto
 */
export interface McpOAuthClientRequestDto {
    /**
     * 
     * @type {string}
     * @memberof McpOAuthClientRequestDto
     */
    clientId: string;
    /**
     * 
     * @type {string}
     * @memberof McpOAuthClientRequestDto
     */
    clientSecret?: string | null;
}
/**
 * 
 * @export
 * @interface McpProjectDisabledDto
 */
export interface McpProjectDisabledDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof McpProjectDisabledDto
     */
    names: Array<string>;
}
/**
 * 
 * @export
 * @interface McpProjectDisabledRequestDto
 */
export interface McpProjectDisabledRequestDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof McpProjectDisabledRequestDto
     */
    names: Array<string>;
}
/**
 * 
 * @export
 * @interface McpRegistryListDto
 */
export interface McpRegistryListDto {
    /**
     * 
     * @type {Array<McpRegistryServer>}
     * @memberof McpRegistryListDto
     */
    servers: Array<McpRegistryServer>;
    /**
     * The global servers the asked project switched off; [] with no project
     * @type {Array<string>}
     * @memberof McpRegistryListDto
     */
    projectDisabled: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryListDto
     */
    redirectUri: string | null;
    /**
     * What is off for every agent, one entry per agent app whose account connections Geniro can keep off
     * @type {Array<AccountConnectionsOff>}
     * @memberof McpRegistryListDto
     */
    accountConnections: Array<AccountConnectionsOff>;
}
/**
 * 
 * @export
 * @interface McpRegistryOverviewDto
 */
export interface McpRegistryOverviewDto {
    /**
     * The global servers and every project's own
     * @type {Array<McpRegistryServer>}
     * @memberof McpRegistryOverviewDto
     */
    servers: Array<McpRegistryServer>;
    /**
     * Every project, in the order the projects are listed
     * @type {Array<McpRegistryOverviewDtoProjectsInner>}
     * @memberof McpRegistryOverviewDto
     */
    projects: Array<McpRegistryOverviewDtoProjectsInner>;
    /**
     * The issue trackers Connect can add
     * @type {Array<McpRegistryOverviewDtoTrackersInner>}
     * @memberof McpRegistryOverviewDto
     */
    trackers: Array<McpRegistryOverviewDtoTrackersInner>;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryOverviewDto
     */
    redirectUri: string | null;
}
/**
 * 
 * @export
 * @interface McpRegistryOverviewDtoProjectsInner
 */
export interface McpRegistryOverviewDtoProjectsInner {
    /**
     * 
     * @type {string}
     * @memberof McpRegistryOverviewDtoProjectsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryOverviewDtoProjectsInner
     */
    name: string;
    /**
     * The global servers the project switched off, by name
     * @type {Array<string>}
     * @memberof McpRegistryOverviewDtoProjectsInner
     */
    disabled: Array<string>;
}
/**
 * 
 * @export
 * @interface McpRegistryOverviewDtoTrackersInner
 */
export interface McpRegistryOverviewDtoTrackersInner {
    /**
     * 
     * @type {IssueTrackerKind}
     * @memberof McpRegistryOverviewDtoTrackersInner
     */
    kind: IssueTrackerKind;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryOverviewDtoTrackersInner
     */
    title: string;
    /**
     * A global connection to it is already in the list
     * @type {boolean}
     * @memberof McpRegistryOverviewDtoTrackersInner
     */
    added: boolean;
}


/**
 * 
 * @export
 * @interface McpRegistryServer
 */
export interface McpRegistryServer {
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    scope: McpRegistryServerScopeEnum;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    kind: McpRegistryServerKindEnum | null;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    target: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    signIn: McpRegistryServerSignInEnum | null;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    approval: McpRegistryServerApprovalEnum;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    status: McpRegistryServerStatusEnum;
    /**
     * Agents are given it, unless a project or a member switches it off
     * @type {boolean}
     * @memberof McpRegistryServer
     */
    offered: boolean;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    detail: string | null;
    /**
     * A connection check of it is under way
     * @type {boolean}
     * @memberof McpRegistryServer
     */
    checking: boolean;
    /**
     * It worked before, stopped answering, and Geniro is trying it again by itself: nothing for the user to do yet
     * @type {boolean}
     * @memberof McpRegistryServer
     */
    retrying: boolean;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    hash: string;
    /**
     * The file as it stands, for the review dialog
     * @type {string}
     * @memberof McpRegistryServer
     */
    text: string;
    /**
     * 
     * @type {McpServerDefinition}
     * @memberof McpRegistryServer
     */
    definition: McpServerDefinition | null;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    approvedText: string | null;
    /**
     * 
     * @type {McpRegistryServerSecretNames}
     * @memberof McpRegistryServer
     */
    secretNames: McpRegistryServerSecretNames;
    /**
     * 
     * @type {Array<string>}
     * @memberof McpRegistryServer
     */
    secretsMissing: Array<string>;
    /**
     * 
     * @type {Array<McpMovedFrom>}
     * @memberof McpRegistryServer
     */
    movedFrom: Array<McpMovedFrom>;
    /**
     * Its CLI copies are switched off on Geniro's turns
     * @type {boolean}
     * @memberof McpRegistryServer
     */
    cliCopyOff: boolean;
    /**
     * 
     * @type {number}
     * @memberof McpRegistryServer
     */
    toolCount: number | null;
    /**
     * 
     * @type {number}
     * @memberof McpRegistryServer
     */
    promptCount: number | null;
    /**
     * 
     * @type {number}
     * @memberof McpRegistryServer
     */
    resourceCount: number | null;
    /**
     * What the server declared at its last check that reaches a CLI only through the CLI's own copy: `skills` (Skills over MCP), `tasks` (MCP Tasks, which Geniro follows to the end itself, so the call cannot run in the background). Empty until it was reached
     * @type {Array<string>}
     * @memberof McpRegistryServer
     */
    gatewayDrops: Array<McpRegistryServerGatewayDropsEnum>;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    lastCheckedAt: string | null;
    /**
     * Geniro holds a sign-in for the server's current URL
     * @type {boolean}
     * @memberof McpRegistryServer
     */
    signedIn: boolean;
    /**
     * 
     * @type {string}
     * @memberof McpRegistryServer
     */
    signInProblem: McpRegistryServerSignInProblemEnum | null;
    /**
     * 
     * @type {IssueTrackerKind}
     * @memberof McpRegistryServer
     */
    tracker: IssueTrackerKind | null;
}


/**
 * @export
 */
export const McpRegistryServerScopeEnum = {
    Global: 'global',
    Project: 'project'
} as const;
export type McpRegistryServerScopeEnum = typeof McpRegistryServerScopeEnum[keyof typeof McpRegistryServerScopeEnum];

/**
 * @export
 */
export const McpRegistryServerKindEnum = {
    Remote: 'remote',
    Command: 'command'
} as const;
export type McpRegistryServerKindEnum = typeof McpRegistryServerKindEnum[keyof typeof McpRegistryServerKindEnum];

/**
 * @export
 */
export const McpRegistryServerSignInEnum = {
    Oauth: 'oauth',
    HeaderKey: 'header_key',
    EnvSecrets: 'env_secrets',
    None: 'none',
    Unknown: 'unknown'
} as const;
export type McpRegistryServerSignInEnum = typeof McpRegistryServerSignInEnum[keyof typeof McpRegistryServerSignInEnum];

/**
 * @export
 */
export const McpRegistryServerApprovalEnum = {
    Approved: 'approved',
    Unapproved: 'unapproved',
    Changed: 'changed',
    Invalid: 'invalid'
} as const;
export type McpRegistryServerApprovalEnum = typeof McpRegistryServerApprovalEnum[keyof typeof McpRegistryServerApprovalEnum];

/**
 * @export
 */
export const McpRegistryServerStatusEnum = {
    Ready: 'ready',
    NeedsSignIn: 'needs_sign_in',
    KeysMissing: 'keys_missing',
    NotApproved: 'not_approved',
    Invalid: 'invalid',
    Disabled: 'disabled',
    NotChecked: 'not_checked',
    Failed: 'failed'
} as const;
export type McpRegistryServerStatusEnum = typeof McpRegistryServerStatusEnum[keyof typeof McpRegistryServerStatusEnum];

/**
 * @export
 */
export const McpRegistryServerGatewayDropsEnum = {
    Skills: 'skills',
    Tasks: 'tasks'
} as const;
export type McpRegistryServerGatewayDropsEnum = typeof McpRegistryServerGatewayDropsEnum[keyof typeof McpRegistryServerGatewayDropsEnum];

/**
 * @export
 */
export const McpRegistryServerSignInProblemEnum = {
    Client: 'client',
    Keychain: 'keychain'
} as const;
export type McpRegistryServerSignInProblemEnum = typeof McpRegistryServerSignInProblemEnum[keyof typeof McpRegistryServerSignInProblemEnum];

/**
 * 
 * @export
 * @interface McpRegistryServerSecretNames
 */
export interface McpRegistryServerSecretNames {
    /**
     * 
     * @type {Array<string>}
     * @memberof McpRegistryServerSecretNames
     */
    env: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof McpRegistryServerSecretNames
     */
    headers: Array<string>;
}
/**
 * 
 * @export
 * @interface McpServerAddRequestDto
 */
export interface McpServerAddRequestDto {
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDto
     */
    kind: McpServerAddRequestDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDto
     */
    url?: string;
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDto
     */
    transport?: McpServerAddRequestDtoTransportEnum;
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDto
     */
    command?: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof McpServerAddRequestDto
     */
    args?: Array<string>;
    /**
     * 
     * @type {{ [key: string]: McpServerAddRequestDtoEnvValue; }}
     * @memberof McpServerAddRequestDto
     */
    env?: { [key: string]: McpServerAddRequestDtoEnvValue; };
    /**
     * 
     * @type {{ [key: string]: McpServerAddRequestDtoEnvValue; }}
     * @memberof McpServerAddRequestDto
     */
    headers?: { [key: string]: McpServerAddRequestDtoEnvValue; };
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDto
     */
    auth: McpServerAddRequestDtoAuthEnum;
    /**
     * 
     * @type {boolean}
     * @memberof McpServerAddRequestDto
     */
    enabled?: boolean;
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDto
     */
    projectId: string | null;
}


/**
 * @export
 */
export const McpServerAddRequestDtoKindEnum = {
    Remote: 'remote',
    Command: 'command'
} as const;
export type McpServerAddRequestDtoKindEnum = typeof McpServerAddRequestDtoKindEnum[keyof typeof McpServerAddRequestDtoKindEnum];

/**
 * @export
 */
export const McpServerAddRequestDtoTransportEnum = {
    Auto: 'auto',
    StreamableHttp: 'streamable-http',
    Sse: 'sse'
} as const;
export type McpServerAddRequestDtoTransportEnum = typeof McpServerAddRequestDtoTransportEnum[keyof typeof McpServerAddRequestDtoTransportEnum];

/**
 * @export
 */
export const McpServerAddRequestDtoAuthEnum = {
    Oauth: 'oauth',
    Key: 'key',
    None: 'none'
} as const;
export type McpServerAddRequestDtoAuthEnum = typeof McpServerAddRequestDtoAuthEnum[keyof typeof McpServerAddRequestDtoAuthEnum];

/**
 * 
 * @export
 * @interface McpServerAddRequestDtoEnvValue
 */
export interface McpServerAddRequestDtoEnvValue {
    /**
     * 
     * @type {string}
     * @memberof McpServerAddRequestDtoEnvValue
     */
    value: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof McpServerAddRequestDtoEnvValue
     */
    secret: boolean;
    /**
     * The name a kept secret is stored under, when the edit renames it
     * @type {string}
     * @memberof McpServerAddRequestDtoEnvValue
     */
    storedAs?: string;
}
/**
 * 
 * @export
 * @interface McpServerAddToProjectRequestDto
 */
export interface McpServerAddToProjectRequestDto {
    /**
     * The project that gets a server of its own
     * @type {string}
     * @memberof McpServerAddToProjectRequestDto
     */
    projectId: string;
    /**
     * Give the copy the same stored keys; a sign-in is never copied
     * @type {boolean}
     * @memberof McpServerAddToProjectRequestDto
     */
    keepKeys: boolean;
}
/**
 * 
 * @export
 * @interface McpServerApproveRequestDto
 */
export interface McpServerApproveRequestDto {
    /**
     * 
     * @type {string}
     * @memberof McpServerApproveRequestDto
     */
    hash: string;
}
/**
 * 
 * @export
 * @interface McpServerCopyRequestDto
 */
export interface McpServerCopyRequestDto {
    /**
     * 
     * @type {McpServerCopyRequestDtoCopy}
     * @memberof McpServerCopyRequestDto
     */
    copy: McpServerCopyRequestDtoCopy;
    /**
     * 
     * @type {boolean}
     * @memberof McpServerCopyRequestDto
     */
    on: boolean | null;
}
/**
 * 
 * @export
 * @interface McpServerCopyRequestDtoCopy
 */
export interface McpServerCopyRequestDtoCopy {
    /**
     * 
     * @type {AgentKind}
     * @memberof McpServerCopyRequestDtoCopy
     */
    cli: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof McpServerCopyRequestDtoCopy
     */
    profile: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpServerCopyRequestDtoCopy
     */
    scope: McpServerCopyRequestDtoCopyScopeEnum;
    /**
     * 
     * @type {string}
     * @memberof McpServerCopyRequestDtoCopy
     */
    folder?: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpServerCopyRequestDtoCopy
     */
    name: string;
}


/**
 * @export
 */
export const McpServerCopyRequestDtoCopyScopeEnum = {
    User: 'user',
    Local: 'local',
    Project: 'project',
    Plugin: 'plugin',
    Connector: 'connector'
} as const;
export type McpServerCopyRequestDtoCopyScopeEnum = typeof McpServerCopyRequestDtoCopyScopeEnum[keyof typeof McpServerCopyRequestDtoCopyScopeEnum];

/**
 * 
 * @export
 * @interface McpServerDefinition
 */
export interface McpServerDefinition {
    /**
     * 
     * @type {string}
     * @memberof McpServerDefinition
     */
    kind: McpServerDefinitionKindEnum;
    /**
     * 
     * @type {string}
     * @memberof McpServerDefinition
     */
    url?: string;
    /**
     * 
     * @type {string}
     * @memberof McpServerDefinition
     */
    transport?: McpServerDefinitionTransportEnum;
    /**
     * 
     * @type {string}
     * @memberof McpServerDefinition
     */
    command?: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof McpServerDefinition
     */
    args?: Array<string>;
    /**
     * 
     * @type {{ [key: string]: McpServerDefinitionEnvValue; }}
     * @memberof McpServerDefinition
     */
    env?: { [key: string]: McpServerDefinitionEnvValue; };
    /**
     * 
     * @type {{ [key: string]: McpServerDefinitionEnvValue; }}
     * @memberof McpServerDefinition
     */
    headers?: { [key: string]: McpServerDefinitionEnvValue; };
    /**
     * 
     * @type {string}
     * @memberof McpServerDefinition
     */
    auth: McpServerDefinitionAuthEnum;
}


/**
 * @export
 */
export const McpServerDefinitionKindEnum = {
    Remote: 'remote',
    Command: 'command'
} as const;
export type McpServerDefinitionKindEnum = typeof McpServerDefinitionKindEnum[keyof typeof McpServerDefinitionKindEnum];

/**
 * @export
 */
export const McpServerDefinitionTransportEnum = {
    Auto: 'auto',
    StreamableHttp: 'streamable-http',
    Sse: 'sse'
} as const;
export type McpServerDefinitionTransportEnum = typeof McpServerDefinitionTransportEnum[keyof typeof McpServerDefinitionTransportEnum];

/**
 * @export
 */
export const McpServerDefinitionAuthEnum = {
    Oauth: 'oauth',
    Key: 'key',
    None: 'none',
    Unknown: 'unknown'
} as const;
export type McpServerDefinitionAuthEnum = typeof McpServerDefinitionAuthEnum[keyof typeof McpServerDefinitionAuthEnum];

/**
 * 
 * @export
 * @interface McpServerDefinitionEnvValue
 */
export interface McpServerDefinitionEnvValue {
    /**
     * 
     * @type {boolean}
     * @memberof McpServerDefinitionEnvValue
     */
    secret: McpServerDefinitionEnvValueSecretEnum;
}


/**
 * @export
 */
export const McpServerDefinitionEnvValueSecretEnum = {
    True: true
} as const;
export type McpServerDefinitionEnvValueSecretEnum = typeof McpServerDefinitionEnvValueSecretEnum[keyof typeof McpServerDefinitionEnvValueSecretEnum];

/**
 * 
 * @export
 * @interface McpServerDefinitionEnvValueAnyOf
 */
export interface McpServerDefinitionEnvValueAnyOf {
    /**
     * 
     * @type {boolean}
     * @memberof McpServerDefinitionEnvValueAnyOf
     */
    secret: McpServerDefinitionEnvValueAnyOfSecretEnum;
}


/**
 * @export
 */
export const McpServerDefinitionEnvValueAnyOfSecretEnum = {
    True: true
} as const;
export type McpServerDefinitionEnvValueAnyOfSecretEnum = typeof McpServerDefinitionEnvValueAnyOfSecretEnum[keyof typeof McpServerDefinitionEnvValueAnyOfSecretEnum];

/**
 * 
 * @export
 * @interface McpServerEditRequestDto
 */
export interface McpServerEditRequestDto {
    /**
     * 
     * @type {string}
     * @memberof McpServerEditRequestDto
     */
    kind: McpServerEditRequestDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof McpServerEditRequestDto
     */
    url?: string;
    /**
     * 
     * @type {string}
     * @memberof McpServerEditRequestDto
     */
    transport?: McpServerEditRequestDtoTransportEnum;
    /**
     * 
     * @type {string}
     * @memberof McpServerEditRequestDto
     */
    command?: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof McpServerEditRequestDto
     */
    args?: Array<string>;
    /**
     * 
     * @type {{ [key: string]: McpServerAddRequestDtoEnvValue; }}
     * @memberof McpServerEditRequestDto
     */
    env?: { [key: string]: McpServerAddRequestDtoEnvValue; };
    /**
     * 
     * @type {{ [key: string]: McpServerAddRequestDtoEnvValue; }}
     * @memberof McpServerEditRequestDto
     */
    headers?: { [key: string]: McpServerAddRequestDtoEnvValue; };
    /**
     * 
     * @type {string}
     * @memberof McpServerEditRequestDto
     */
    auth: McpServerEditRequestDtoAuthEnum;
    /**
     * 
     * @type {boolean}
     * @memberof McpServerEditRequestDto
     */
    enabled?: boolean;
    /**
     * 
     * @type {string}
     * @memberof McpServerEditRequestDto
     */
    baseHash: string;
}


/**
 * @export
 */
export const McpServerEditRequestDtoKindEnum = {
    Remote: 'remote',
    Command: 'command'
} as const;
export type McpServerEditRequestDtoKindEnum = typeof McpServerEditRequestDtoKindEnum[keyof typeof McpServerEditRequestDtoKindEnum];

/**
 * @export
 */
export const McpServerEditRequestDtoTransportEnum = {
    Auto: 'auto',
    StreamableHttp: 'streamable-http',
    Sse: 'sse'
} as const;
export type McpServerEditRequestDtoTransportEnum = typeof McpServerEditRequestDtoTransportEnum[keyof typeof McpServerEditRequestDtoTransportEnum];

/**
 * @export
 */
export const McpServerEditRequestDtoAuthEnum = {
    Oauth: 'oauth',
    Key: 'key',
    None: 'none'
} as const;
export type McpServerEditRequestDtoAuthEnum = typeof McpServerEditRequestDtoAuthEnum[keyof typeof McpServerEditRequestDtoAuthEnum];

/**
 * 
 * @export
 * @interface McpServerEnabledRequestDto
 */
export interface McpServerEnabledRequestDto {
    /**
     * 
     * @type {boolean}
     * @memberof McpServerEnabledRequestDto
     */
    enabled: boolean;
}
/**
 * 
 * @export
 * @interface McpServerMoveRequestDto
 */
export interface McpServerMoveRequestDto {
    /**
     * 
     * @type {string}
     * @memberof McpServerMoveRequestDto
     */
    projectId: string | null;
}
/**
 * 
 * @export
 * @interface McpServerRemovedDto
 */
export interface McpServerRemovedDto {
    /**
     * 
     * @type {boolean}
     * @memberof McpServerRemovedDto
     */
    removed: boolean;
}
/**
 * 
 * @export
 * @interface McpServerSecretsRequestDto
 */
export interface McpServerSecretsRequestDto {
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof McpServerSecretsRequestDto
     */
    env?: { [key: string]: string; };
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof McpServerSecretsRequestDto
     */
    headers?: { [key: string]: string; };
}
/**
 * 
 * @export
 * @interface McpServerUse
 */
export interface McpServerUse {
    /**
     * 
     * @type {string}
     * @memberof McpServerUse
     */
    server: string;
    /**
     * 
     * @type {number}
     * @memberof McpServerUse
     */
    calls: number;
    /**
     * 
     * @type {number}
     * @memberof McpServerUse
     */
    errors: number;
    /**
     * distinct tools of it that were called
     * @type {number}
     * @memberof McpServerUse
     */
    tools: number;
    /**
     * 
     * @type {number}
     * @memberof McpServerUse
     */
    totalMs: number | null;
}
/**
 * 
 * @export
 * @interface McpSignInStartDto
 */
export interface McpSignInStartDto {
    /**
     * 
     * @type {string}
     * @memberof McpSignInStartDto
     */
    signInId: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpSignInStartDto
     */
    authorizeUrl: string | null;
    /**
     * The return address Geniro registered
     * @type {string}
     * @memberof McpSignInStartDto
     */
    redirectUri: string;
    /**
     * 
     * @type {string}
     * @memberof McpSignInStartDto
     */
    clientRequired: string | null;
}
/**
 * 
 * @export
 * @interface McpSignInStateDto
 */
export interface McpSignInStateDto {
    /**
     * 
     * @type {string}
     * @memberof McpSignInStateDto
     */
    signInId: string;
    /**
     * 
     * @type {string}
     * @memberof McpSignInStateDto
     */
    state: McpSignInStateDtoStateEnum;
    /**
     * 
     * @type {string}
     * @memberof McpSignInStateDto
     */
    error: string | null;
    /**
     * 
     * @type {string}
     * @memberof McpSignInStateDto
     */
    problem: McpSignInStateDtoProblemEnum | null;
}


/**
 * @export
 */
export const McpSignInStateDtoStateEnum = {
    Waiting: 'waiting',
    Done: 'done',
    Failed: 'failed',
    Expired: 'expired'
} as const;
export type McpSignInStateDtoStateEnum = typeof McpSignInStateDtoStateEnum[keyof typeof McpSignInStateDtoStateEnum];

/**
 * @export
 */
export const McpSignInStateDtoProblemEnum = {
    Client: 'client',
    Keychain: 'keychain'
} as const;
export type McpSignInStateDtoProblemEnum = typeof McpSignInStateDtoProblemEnum[keyof typeof McpSignInStateDtoProblemEnum];

/**
 * 
 * @export
 * @interface MeasureFreshSessionBasesDto
 */
export interface MeasureFreshSessionBasesDto {
    /**
     * 
     * @type {string}
     * @memberof MeasureFreshSessionBasesDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof MeasureFreshSessionBasesDto
     */
    replyLanguage?: string;
}
/**
 * 
 * @export
 * @interface MeasureInstructionSizesDto
 */
export interface MeasureInstructionSizesDto {
    /**
     * 
     * @type {Team}
     * @memberof MeasureInstructionSizesDto
     */
    team: Team;
    /**
     * 
     * @type {string}
     * @memberof MeasureInstructionSizesDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof MeasureInstructionSizesDto
     */
    replyLanguage?: string;
}
/**
 * 
 * @export
 * @interface MeasureProjectInstructionSizesDto
 */
export interface MeasureProjectInstructionSizesDto {
    /**
     * 
     * @type {string}
     * @memberof MeasureProjectInstructionSizesDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof MeasureProjectInstructionSizesDto
     */
    replyLanguage?: string;
}
/**
 * 
 * @export
 * @interface MeasureRecommendationsDto
 */
export interface MeasureRecommendationsDto {
    /**
     * 
     * @type {number}
     * @memberof MeasureRecommendationsDto
     */
    cardSeq: number;
    /**
     * 
     * @type {Array<string>}
     * @memberof MeasureRecommendationsDto
     */
    ids: Array<string>;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof MeasureRecommendationsDto
     */
    choices?: { [key: string]: string; };
}


/**
 * @export
 */
export const MeasureRecommendationsDtoChoicesEnum = {
    A: 'a',
    B: 'b',
    C: 'c',
    D: 'd'
} as const;
export type MeasureRecommendationsDtoChoicesEnum = typeof MeasureRecommendationsDtoChoicesEnum[keyof typeof MeasureRecommendationsDtoChoicesEnum];

/**
 * 
 * @export
 * @interface MemberAssessmentEntry
 */
export interface MemberAssessmentEntry {
    /**
     * the chat that filed it — it may be gone
     * @type {string}
     * @memberof MemberAssessmentEntry
     */
    chatRunId: string;
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntry
     */
    chatKind: MemberAssessmentEntryChatKindEnum;
    /**
     * 
     * @type {number}
     * @memberof MemberAssessmentEntry
     */
    cardSeq: number;
    /**
     * ISO-8601
     * @type {string}
     * @memberof MemberAssessmentEntry
     */
    filedAt: string;
    /**
     * how many runs the analysis read
     * @type {number}
     * @memberof MemberAssessmentEntry
     */
    runs: number;
    /**
     * the team versions the analysed runs ran, oldest first — what the marks describe
     * @type {Array<MemberChangeFrom>}
     * @memberof MemberAssessmentEntry
     */
    versions: Array<MemberChangeFrom>;
    /**
     * 
     * @type {number}
     * @memberof MemberAssessmentEntry
     */
    usefulness: number | null;
    /**
     * 
     * @type {number}
     * @memberof MemberAssessmentEntry
     */
    quality: number | null;
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntry
     */
    verdict: MemberAssessmentEntryVerdictEnum;
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntry
     */
    summary: string;
    /**
     * 
     * @type {Array<MemberAssessmentEntryEvidenceInner>}
     * @memberof MemberAssessmentEntry
     */
    evidence: Array<MemberAssessmentEntryEvidenceInner>;
    /**
     * the card items that carry the verdict out
     * @type {Array<MemberAssessmentEntryItemsInner>}
     * @memberof MemberAssessmentEntry
     */
    items: Array<MemberAssessmentEntryItemsInner>;
    /**
     * 
     * @type {MemberAssessmentEntryJudge}
     * @memberof MemberAssessmentEntry
     */
    judge: MemberAssessmentEntryJudge;
}


/**
 * @export
 */
export const MemberAssessmentEntryChatKindEnum = {
    Analysis: 'analysis',
    Builder: 'builder',
    Thread: 'thread'
} as const;
export type MemberAssessmentEntryChatKindEnum = typeof MemberAssessmentEntryChatKindEnum[keyof typeof MemberAssessmentEntryChatKindEnum];

/**
 * @export
 */
export const MemberAssessmentEntryVerdictEnum = {
    Keep: 'keep',
    Tune: 'tune',
    Reconfigure: 'reconfigure',
    Replace: 'replace',
    Remove: 'remove'
} as const;
export type MemberAssessmentEntryVerdictEnum = typeof MemberAssessmentEntryVerdictEnum[keyof typeof MemberAssessmentEntryVerdictEnum];

/**
 * 
 * @export
 * @interface MemberAssessmentEntryEvidenceInner
 */
export interface MemberAssessmentEntryEvidenceInner {
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntryEvidenceInner
     */
    runId: string | null;
    /**
     * 
     * @type {number}
     * @memberof MemberAssessmentEntryEvidenceInner
     */
    seq: number;
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntryEvidenceInner
     */
    quote: string;
}
/**
 * 
 * @export
 * @interface MemberAssessmentEntryItemsInner
 */
export interface MemberAssessmentEntryItemsInner {
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntryItemsInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntryItemsInner
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntryItemsInner
     */
    status: MemberAssessmentEntryItemsInnerStatusEnum | null;
}


/**
 * @export
 */
export const MemberAssessmentEntryItemsInnerStatusEnum = {
    Applied: 'applied',
    Skipped: 'skipped',
    Failed: 'failed',
    Selected: 'selected',
    Open: 'open',
    NotSelected: 'not-selected',
    Unanswered: 'unanswered'
} as const;
export type MemberAssessmentEntryItemsInnerStatusEnum = typeof MemberAssessmentEntryItemsInnerStatusEnum[keyof typeof MemberAssessmentEntryItemsInnerStatusEnum];

/**
 * the CLI and model of the chat that marked it
 * @export
 * @interface MemberAssessmentEntryJudge
 */
export interface MemberAssessmentEntryJudge {
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntryJudge
     */
    agent: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemberAssessmentEntryJudge
     */
    model: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof MemberAssessmentEntryJudge
     */
    sameVendor: boolean | null;
}
/**
 * 
 * @export
 * @interface MemberAvatar
 */
export interface MemberAvatar {
    /**
     * 
     * @type {string}
     * @memberof MemberAvatar
     */
    kind: MemberAvatarKindEnum;
    /**
     * The initials, the emoji, or the stored picture’s id
     * @type {string}
     * @memberof MemberAvatar
     */
    value?: string;
    /**
     * Colour token the avatar is drawn in
     * @type {string}
     * @memberof MemberAvatar
     */
    tone?: string;
}


/**
 * @export
 */
export const MemberAvatarKindEnum = {
    Initials: 'initials',
    Emoji: 'emoji',
    Picture: 'picture'
} as const;
export type MemberAvatarKindEnum = typeof MemberAvatarKindEnum[keyof typeof MemberAvatarKindEnum];

/**
 * 
 * @export
 * @interface MemberCall
 */
export interface MemberCall {
    /**
     * 
     * @type {string}
     * @memberof MemberCall
     */
    caller: string;
    /**
     * 
     * @type {string}
     * @memberof MemberCall
     */
    callee: string;
    /**
     * 
     * @type {number}
     * @memberof MemberCall
     */
    calls: number;
    /**
     * calls that ended without an answer
     * @type {number}
     * @memberof MemberCall
     */
    failed: number;
    /**
     * the callee's turns inside them
     * @type {number}
     * @memberof MemberCall
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof MemberCall
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof MemberCall
     */
    avgMs: number | null;
}
/**
 * 
 * @export
 * @interface MemberChange
 */
export interface MemberChange {
    /**
     * 
     * @type {MemberChangeFrom}
     * @memberof MemberChange
     */
    from: MemberChangeFrom;
    /**
     * 
     * @type {MemberChangeFrom}
     * @memberof MemberChange
     */
    to: MemberChangeFrom;
    /**
     * ISO-8601: the first run of the new version after the old
     * @type {string}
     * @memberof MemberChange
     */
    at: string;
    /**
     * what changed
     * @type {Array<string>}
     * @memberof MemberChange
     */
    kinds: Array<MemberChangeKindsEnum>;
    /**
     * 
     * @type {string}
     * @memberof MemberChange
     */
    source: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemberChange
     */
    summary: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof MemberChange
     */
    recommendationIds: Array<string>;
    /**
     * 
     * @type {MemberVersionFigures}
     * @memberof MemberChange
     */
    before: MemberVersionFigures | null;
    /**
     * 
     * @type {MemberVersionFigures}
     * @memberof MemberChange
     */
    after: MemberVersionFigures | null;
    /**
     * 
     * @type {MemberChangeTeam}
     * @memberof MemberChange
     */
    team: MemberChangeTeam;
    /**
     * better or worse when every figure that moved by a tenth or more moved that way, mixed when they disagree; too-few-runs under two runs on either side
     * @type {string}
     * @memberof MemberChange
     */
    effect: MemberChangeEffectEnum;
    /**
     * the figures that moved by a tenth or more, and which way
     * @type {Array<MemberChangeMovedInner>}
     * @memberof MemberChange
     */
    moved: Array<MemberChangeMovedInner>;
}


/**
 * @export
 */
export const MemberChangeKindsEnum = {
    Added: 'added',
    Removed: 'removed',
    Role: 'role',
    Instructions: 'instructions',
    Character: 'character',
    Agent: 'agent',
    Model: 'model',
    Effort: 'effort',
    Approval: 'approval',
    Pool: 'pool',
    Tools: 'tools',
    Stages: 'stages',
    Blocks: 'blocks'
} as const;
export type MemberChangeKindsEnum = typeof MemberChangeKindsEnum[keyof typeof MemberChangeKindsEnum];

/**
 * @export
 */
export const MemberChangeEffectEnum = {
    Better: 'better',
    Worse: 'worse',
    Mixed: 'mixed',
    NoChange: 'no-change',
    TooFewRuns: 'too-few-runs'
} as const;
export type MemberChangeEffectEnum = typeof MemberChangeEffectEnum[keyof typeof MemberChangeEffectEnum];

/**
 * 
 * @export
 * @interface MemberChangeFrom
 */
export interface MemberChangeFrom {
    /**
     * 
     * @type {number}
     * @memberof MemberChangeFrom
     */
    number: number | null;
    /**
     * 
     * @type {boolean}
     * @memberof MemberChangeFrom
     */
    current: boolean;
}
/**
 * 
 * @export
 * @interface MemberChangeMovedInner
 */
export interface MemberChangeMovedInner {
    /**
     * 
     * @type {string}
     * @memberof MemberChangeMovedInner
     */
    figure: string;
    /**
     * dollars or milliseconds per run, moved by a tenth of where they stood; a share (0–1), moved by 0.1
     * @type {string}
     * @memberof MemberChangeMovedInner
     */
    unit: MemberChangeMovedInnerUnitEnum;
    /**
     * 
     * @type {number}
     * @memberof MemberChangeMovedInner
     */
    from: number;
    /**
     * 
     * @type {number}
     * @memberof MemberChangeMovedInner
     */
    to: number;
    /**
     * 
     * @type {string}
     * @memberof MemberChangeMovedInner
     */
    direction: MemberChangeMovedInnerDirectionEnum;
}


/**
 * @export
 */
export const MemberChangeMovedInnerUnitEnum = {
    Usd: 'usd',
    Ms: 'ms',
    Share: 'share'
} as const;
export type MemberChangeMovedInnerUnitEnum = typeof MemberChangeMovedInnerUnitEnum[keyof typeof MemberChangeMovedInnerUnitEnum];

/**
 * @export
 */
export const MemberChangeMovedInnerDirectionEnum = {
    Better: 'better',
    Worse: 'worse'
} as const;
export type MemberChangeMovedInnerDirectionEnum = typeof MemberChangeMovedInnerDirectionEnum[keyof typeof MemberChangeMovedInnerDirectionEnum];

/**
 * 
 * @export
 * @interface MemberChangeTeam
 */
export interface MemberChangeTeam {
    /**
     * 
     * @type {TeamVersionRunFigures}
     * @memberof MemberChangeTeam
     */
    before: TeamVersionRunFigures;
    /**
     * 
     * @type {TeamVersionRunFigures}
     * @memberof MemberChangeTeam
     */
    after: TeamVersionRunFigures;
}
/**
 * 
 * @export
 * @interface MemberCommitsAckDto
 */
export interface MemberCommitsAckDto {
    /**
     * commits named by this post, recorded now or before
     * @type {number}
     * @memberof MemberCommitsAckDto
     */
    recorded: number;
}
/**
 * 
 * @export
 * @interface MemberCommitsDto
 */
export interface MemberCommitsDto {
    /**
     * 
     * @type {string}
     * @memberof MemberCommitsDto
     */
    runId: string;
    /**
     * 
     * @type {Array<MemberCommitsDtoCommitsInner>}
     * @memberof MemberCommitsDto
     */
    commits: Array<MemberCommitsDtoCommitsInner>;
}
/**
 * 
 * @export
 * @interface MemberCommitsDtoCommitsInner
 */
export interface MemberCommitsDtoCommitsInner {
    /**
     * 
     * @type {string}
     * @memberof MemberCommitsDtoCommitsInner
     */
    sha: string;
    /**
     * 
     * @type {string}
     * @memberof MemberCommitsDtoCommitsInner
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof MemberCommitsDtoCommitsInner
     */
    committedAt: string;
}
/**
 * 
 * @export
 * @interface MemberHealth
 */
export interface MemberHealth {
    /**
     * 
     * @type {string}
     * @memberof MemberHealth
     */
    memberId: string;
    /**
     * Each CLI and profile the member runs on, so a reader can add its own sign-in reading
     * @type {Array<MemberSeat>}
     * @memberof MemberHealth
     */
    seats: Array<MemberSeat>;
    /**
     * error if any problem blocks a run, else checking while MCP is still being read, else warning if any problem informs, else ok
     * @type {string}
     * @memberof MemberHealth
     */
    status: MemberHealthStatusEnum;
    /**
     * A read of the member's MCP servers is still running, whatever its status
     * @type {boolean}
     * @memberof MemberHealth
     */
    checking: boolean;
    /**
     * 
     * @type {Array<HealthProblem>}
     * @memberof MemberHealth
     */
    problems: Array<HealthProblem>;
    /**
     * 
     * @type {string}
     * @memberof MemberHealth
     */
    mcpCheckedAt: string | null;
}


/**
 * @export
 */
export const MemberHealthStatusEnum = {
    Ok: 'ok',
    Warning: 'warning',
    Error: 'error',
    Checking: 'checking'
} as const;
export type MemberHealthStatusEnum = typeof MemberHealthStatusEnum[keyof typeof MemberHealthStatusEnum];

/**
 * 
 * @export
 * @interface MemberInstructionSize
 */
export interface MemberInstructionSize {
    /**
     * 
     * @type {string}
     * @memberof MemberInstructionSize
     */
    memberId: string;
    /**
     * The CLI measured — the member’s own, a pool’s first member
     * @type {AgentKind}
     * @memberof MemberInstructionSize
     */
    agent: AgentKind;
    /**
     * Which turn was measured: the member’s own turn, or — for a member only ever called — a turn answering a call
     * @type {string}
     * @memberof MemberInstructionSize
     */
    turn: MemberInstructionSizeTurnEnum;
    /**
     * Length of the composed block, exactly
     * @type {number}
     * @memberof MemberInstructionSize
     */
    totalChars: number;
    /**
     * 
     * @type {number}
     * @memberof MemberInstructionSize
     */
    approxTokens: number;
    /**
     * The paragraph breaks between parts — totalChars less the parts
     * @type {number}
     * @memberof MemberInstructionSize
     */
    separatorChars: number;
    /**
     * 
     * @type {Array<InstructionSizePart>}
     * @memberof MemberInstructionSize
     */
    parts: Array<InstructionSizePart>;
}


/**
 * @export
 */
export const MemberInstructionSizeTurnEnum = {
    Own: 'own',
    Call: 'call'
} as const;
export type MemberInstructionSizeTurnEnum = typeof MemberInstructionSizeTurnEnum[keyof typeof MemberInstructionSizeTurnEnum];

/**
 * 
 * @export
 * @interface MemberSeat
 */
export interface MemberSeat {
    /**
     * 
     * @type {AgentKind}
     * @memberof MemberSeat
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof MemberSeat
     */
    configDir: string | null;
    /**
     * 
     * @type {number}
     * @memberof MemberSeat
     */
    poolMember: number | null;
}


/**
 * 
 * @export
 * @interface MemberVersionFigures
 */
export interface MemberVersionFigures {
    /**
     * runs of the version it took part in
     * @type {number}
     * @memberof MemberVersionFigures
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof MemberVersionFigures
     */
    costPerRunUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof MemberVersionFigures
     */
    workedPerRunMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof MemberVersionFigures
     */
    callFailureShare: number | null;
    /**
     * 
     * @type {number}
     * @memberof MemberVersionFigures
     */
    reworkShare: number | null;
    /**
     * 
     * @type {number}
     * @memberof MemberVersionFigures
     */
    cleanShare: number | null;
}
/**
 * 
 * @export
 * @interface MemberWork
 */
export interface MemberWork {
    /**
     * runs the metric ledgers watched from their start that the member took part in — what every figure here is counted over
     * @type {number}
     * @memberof MemberWork
     */
    measuredRuns: number;
    /**
     * calls other members made to it
     * @type {number}
     * @memberof MemberWork
     */
    callsAnswered: number;
    /**
     * of those, the calls that ended in an error
     * @type {number}
     * @memberof MemberWork
     */
    callsFailed: number;
    /**
     * 
     * @type {number}
     * @memberof MemberWork
     */
    avgAnswerMs: number | null;
    /**
     * calls it made to other members
     * @type {number}
     * @memberof MemberWork
     */
    callsMade: number;
    /**
     * 
     * @type {number}
     * @memberof MemberWork
     */
    toolCalls: number;
    /**
     * tool calls that ended in an error
     * @type {number}
     * @memberof MemberWork
     */
    toolErrors: number;
    /**
     * 
     * @type {MemberWorkGoals}
     * @memberof MemberWork
     */
    goals: MemberWorkGoals;
    /**
     * of the measured runs, those where none of its work failed or was redone: no call to it failed, no stage it owns was reopened, no goal it recorded ended not achieved
     * @type {number}
     * @memberof MemberWork
     */
    cleanRuns: number;
    /**
     * completions of stages it was responsible for in its run’s team version, whoever moved them
     * @type {number}
     * @memberof MemberWork
     */
    stagesCompleted: number;
    /**
     * of those, the completions a later move reopened in the same run — rework
     * @type {number}
     * @memberof MemberWork
     */
    completionsReopened: number;
}
/**
 * the goals it recorded
 * @export
 * @interface MemberWorkGoals
 */
export interface MemberWorkGoals {
    /**
     * goals it recorded, dropped ones included
     * @type {number}
     * @memberof MemberWorkGoals
     */
    recorded: number;
    /**
     * 
     * @type {number}
     * @memberof MemberWorkGoals
     */
    achieved: number;
    /**
     * 
     * @type {number}
     * @memberof MemberWorkGoals
     */
    notAchieved: number;
    /**
     * 
     * @type {number}
     * @memberof MemberWorkGoals
     */
    open: number;
    /**
     * 
     * @type {number}
     * @memberof MemberWorkGoals
     */
    dropped: number;
    /**
     * 
     * @type {number}
     * @memberof MemberWorkGoals
     */
    achievedShare: number | null;
}
/**
 * 
 * @export
 * @interface MemoryConfigAckDto
 */
export interface MemoryConfigAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof MemoryConfigAckDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof MemoryConfigAckDto
     */
    agentWrites: MemoryConfigAckDtoAgentWritesEnum;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryConfigAckDto
     */
    nativeMemoryOff: boolean;
    /**
     * 
     * @type {number}
     * @memberof MemoryConfigAckDto
     */
    autoForgetAfterDays: number | null;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryConfigAckDto
     */
    removeNotUseful: boolean;
}


/**
 * @export
 */
export const MemoryConfigAckDtoAgentWritesEnum = {
    Active: 'active',
    Pending: 'pending'
} as const;
export type MemoryConfigAckDtoAgentWritesEnum = typeof MemoryConfigAckDtoAgentWritesEnum[keyof typeof MemoryConfigAckDtoAgentWritesEnum];

/**
 * 
 * @export
 * @interface MemoryConfigDto
 */
export interface MemoryConfigDto {
    /**
     * 
     * @type {boolean}
     * @memberof MemoryConfigDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof MemoryConfigDto
     */
    agentWrites: MemoryConfigDtoAgentWritesEnum;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryConfigDto
     */
    nativeMemoryOff: boolean;
    /**
     * 
     * @type {number}
     * @memberof MemoryConfigDto
     */
    autoForgetAfterDays: number | null;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryConfigDto
     */
    removeNotUseful: boolean;
}


/**
 * @export
 */
export const MemoryConfigDtoAgentWritesEnum = {
    Active: 'active',
    Pending: 'pending'
} as const;
export type MemoryConfigDtoAgentWritesEnum = typeof MemoryConfigDtoAgentWritesEnum[keyof typeof MemoryConfigDtoAgentWritesEnum];

/**
 * 
 * @export
 * @interface MemoryEntry
 */
export interface MemoryEntry {
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    type: MemoryEntryTypeEnum;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    status: MemoryEntryStatusEnum;
    /**
     * 
     * @type {number}
     * @memberof MemoryEntry
     */
    rev: number;
    /**
     * 
     * @type {MemoryEntrySource}
     * @memberof MemoryEntry
     */
    source: MemoryEntrySource;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    lastUsedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    approvedAt: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryEntry
     */
    indexed: boolean;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    promotedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    forgetReason: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntry
     */
    purgeAt: string | null;
}


/**
 * @export
 */
export const MemoryEntryTypeEnum = {
    User: 'user',
    Feedback: 'feedback',
    Project: 'project',
    Reference: 'reference'
} as const;
export type MemoryEntryTypeEnum = typeof MemoryEntryTypeEnum[keyof typeof MemoryEntryTypeEnum];

/**
 * @export
 */
export const MemoryEntryStatusEnum = {
    Active: 'active',
    Pending: 'pending',
    Forgotten: 'forgotten'
} as const;
export type MemoryEntryStatusEnum = typeof MemoryEntryStatusEnum[keyof typeof MemoryEntryStatusEnum];

/**
 * 
 * @export
 * @interface MemoryEntrySource
 */
export interface MemoryEntrySource {
    /**
     * 
     * @type {string}
     * @memberof MemoryEntrySource
     */
    actor: MemoryEntrySourceActorEnum;
    /**
     * 
     * @type {AgentKind}
     * @memberof MemoryEntrySource
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntrySource
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntrySource
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryEntrySource
     */
    importedFrom: string | null;
}


/**
 * @export
 */
export const MemoryEntrySourceActorEnum = {
    Agent: 'agent',
    User: 'user',
    Import: 'import',
    Analysis: 'analysis',
    Lesson: 'lesson'
} as const;
export type MemoryEntrySourceActorEnum = typeof MemoryEntrySourceActorEnum[keyof typeof MemoryEntrySourceActorEnum];

/**
 * 
 * @export
 * @interface MemoryExportDto
 */
export interface MemoryExportDto {
    /**
     * 
     * @type {string}
     * @memberof MemoryExportDto
     */
    markdown: string;
    /**
     * 
     * @type {number}
     * @memberof MemoryExportDto
     */
    count: number;
}
/**
 * 
 * @export
 * @interface MemoryFinding
 */
export interface MemoryFinding {
    /**
     * 
     * @type {string}
     * @memberof MemoryFinding
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryFinding
     */
    kind: MemoryFindingKindEnum;
    /**
     * 
     * @type {MemoryEntry}
     * @memberof MemoryFinding
     */
    a: MemoryEntry;
    /**
     * 
     * @type {MemoryEntry}
     * @memberof MemoryFinding
     */
    b: MemoryEntry;
    /**
     * 
     * @type {string}
     * @memberof MemoryFinding
     */
    quoteA: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryFinding
     */
    quoteB: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryFinding
     */
    reason: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof MemoryFinding
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof MemoryFinding
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryFinding
     */
    checkedAt: string;
}


/**
 * @export
 */
export const MemoryFindingKindEnum = {
    Duplicate: 'duplicate',
    Supersedes: 'supersedes',
    Contradicts: 'contradicts',
    Conditional: 'conditional'
} as const;
export type MemoryFindingKindEnum = typeof MemoryFindingKindEnum[keyof typeof MemoryFindingKindEnum];

/**
 * 
 * @export
 * @interface MemoryFindingListDto
 */
export interface MemoryFindingListDto {
    /**
     * 
     * @type {Array<MemoryFinding>}
     * @memberof MemoryFindingListDto
     */
    findings: Array<MemoryFinding>;
}
/**
 * 
 * @export
 * @interface MemoryForgetBatch
 */
export interface MemoryForgetBatch {
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatch
     */
    batchId: string;
    /**
     * 
     * @type {number}
     * @memberof MemoryForgetBatch
     */
    count: number;
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatch
     */
    forgottenAt: string;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryForgetBatch
     */
    automatic: boolean;
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatch
     */
    kind: MemoryForgetBatchKindEnum;
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatch
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatch
     */
    reason: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatch
     */
    purgeAt: string | null;
}


/**
 * @export
 */
export const MemoryForgetBatchKindEnum = {
    Manual: 'manual',
    Automatic: 'automatic',
    Marks: 'marks',
    ExpiredLesson: 'expired_lesson'
} as const;
export type MemoryForgetBatchKindEnum = typeof MemoryForgetBatchKindEnum[keyof typeof MemoryForgetBatchKindEnum];

/**
 * 
 * @export
 * @interface MemoryForgetBatchListDto
 */
export interface MemoryForgetBatchListDto {
    /**
     * 
     * @type {Array<MemoryForgetBatch>}
     * @memberof MemoryForgetBatchListDto
     */
    batches: Array<MemoryForgetBatch>;
}
/**
 * 
 * @export
 * @interface MemoryForgetBatchResultDto
 */
export interface MemoryForgetBatchResultDto {
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatchResultDto
     */
    batchId: string | null;
    /**
     * 
     * @type {number}
     * @memberof MemoryForgetBatchResultDto
     */
    forgotten: number;
    /**
     * 
     * @type {Array<MemoryForgetBatchResultDtoSkippedInner>}
     * @memberof MemoryForgetBatchResultDto
     */
    skipped: Array<MemoryForgetBatchResultDtoSkippedInner>;
}
/**
 * 
 * @export
 * @interface MemoryForgetBatchResultDtoSkippedInner
 */
export interface MemoryForgetBatchResultDtoSkippedInner {
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatchResultDtoSkippedInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatchResultDtoSkippedInner
     */
    handle: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryForgetBatchResultDtoSkippedInner
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface MemoryImportPreviewDto
 */
export interface MemoryImportPreviewDto {
    /**
     * 
     * @type {Array<MemoryImportRow>}
     * @memberof MemoryImportPreviewDto
     */
    rows: Array<MemoryImportRow>;
    /**
     * 
     * @type {Array<AgentKind>}
     * @memberof MemoryImportPreviewDto
     */
    triageAgents: Array<AgentKind>;
    /**
     * 
     * @type {Array<MemoryImportPreviewDtoSourcesInner>}
     * @memberof MemoryImportPreviewDto
     */
    sources: Array<MemoryImportPreviewDtoSourcesInner>;
}
/**
 * 
 * @export
 * @interface MemoryImportPreviewDtoSourcesInner
 */
export interface MemoryImportPreviewDtoSourcesInner {
    /**
     * 
     * @type {AgentKind}
     * @memberof MemoryImportPreviewDtoSourcesInner
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportPreviewDtoSourcesInner
     */
    path: string;
    /**
     * 
     * @type {number}
     * @memberof MemoryImportPreviewDtoSourcesInner
     */
    found: number;
}


/**
 * 
 * @export
 * @interface MemoryImportPreviewRequestDto
 */
export interface MemoryImportPreviewRequestDto {
    /**
     * 
     * @type {Array<MemoryImportPreviewRequestDtoProfilesInner>}
     * @memberof MemoryImportPreviewRequestDto
     */
    profiles: Array<MemoryImportPreviewRequestDtoProfilesInner>;
}
/**
 * 
 * @export
 * @interface MemoryImportPreviewRequestDtoProfilesInner
 */
export interface MemoryImportPreviewRequestDtoProfilesInner {
    /**
     * 
     * @type {string}
     * @memberof MemoryImportPreviewRequestDtoProfilesInner
     */
    agentKind: MemoryImportPreviewRequestDtoProfilesInnerAgentKindEnum;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportPreviewRequestDtoProfilesInner
     */
    dir: string;
}


/**
 * @export
 */
export const MemoryImportPreviewRequestDtoProfilesInnerAgentKindEnum = {
    Claude: 'claude',
    CursorAgent: 'cursor-agent',
    Grok: 'grok',
    Codex: 'codex'
} as const;
export type MemoryImportPreviewRequestDtoProfilesInnerAgentKindEnum = typeof MemoryImportPreviewRequestDtoProfilesInnerAgentKindEnum[keyof typeof MemoryImportPreviewRequestDtoProfilesInnerAgentKindEnum];

/**
 * 
 * @export
 * @interface MemoryImportResultDto
 */
export interface MemoryImportResultDto {
    /**
     * 
     * @type {number}
     * @memberof MemoryImportResultDto
     */
    imported: number;
    /**
     * 
     * @type {Array<MemoryImportResultDtoSkippedInner>}
     * @memberof MemoryImportResultDto
     */
    skipped: Array<MemoryImportResultDtoSkippedInner>;
}
/**
 * 
 * @export
 * @interface MemoryImportResultDtoSkippedInner
 */
export interface MemoryImportResultDtoSkippedInner {
    /**
     * 
     * @type {string}
     * @memberof MemoryImportResultDtoSkippedInner
     */
    key: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportResultDtoSkippedInner
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface MemoryImportRow
 */
export interface MemoryImportRow {
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    key: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof MemoryImportRow
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    sourcePath: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    profile: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    folder: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    type: MemoryImportRowTypeEnum;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    projectMatch: MemoryImportRowProjectMatchEnum;
    /**
     * 
     * @type {Array<MemoryImportRowSimilarToInner>}
     * @memberof MemoryImportRow
     */
    similarTo: Array<MemoryImportRowSimilarToInner>;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    sameAs: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryImportRow
     */
    alreadyImported: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryImportRow
     */
    forgottenEarlier: boolean;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRow
     */
    problem: string | null;
}


/**
 * @export
 */
export const MemoryImportRowTypeEnum = {
    User: 'user',
    Feedback: 'feedback',
    Project: 'project',
    Reference: 'reference'
} as const;
export type MemoryImportRowTypeEnum = typeof MemoryImportRowTypeEnum[keyof typeof MemoryImportRowTypeEnum];

/**
 * @export
 */
export const MemoryImportRowProjectMatchEnum = {
    Matched: 'matched',
    None: 'none',
    Ambiguous: 'ambiguous'
} as const;
export type MemoryImportRowProjectMatchEnum = typeof MemoryImportRowProjectMatchEnum[keyof typeof MemoryImportRowProjectMatchEnum];

/**
 * 
 * @export
 * @interface MemoryImportRowSimilarToInner
 */
export interface MemoryImportRowSimilarToInner {
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRowSimilarToInner
     */
    handle: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRowSimilarToInner
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportRowSimilarToInner
     */
    status: MemoryImportRowSimilarToInnerStatusEnum;
}


/**
 * @export
 */
export const MemoryImportRowSimilarToInnerStatusEnum = {
    Active: 'active',
    Pending: 'pending',
    Forgotten: 'forgotten'
} as const;
export type MemoryImportRowSimilarToInnerStatusEnum = typeof MemoryImportRowSimilarToInnerStatusEnum[keyof typeof MemoryImportRowSimilarToInnerStatusEnum];

/**
 * 
 * @export
 * @interface MemoryImportTriageDto
 */
export interface MemoryImportTriageDto {
    /**
     * 
     * @type {Array<MemoryImportTriageDtoVerdictsInner>}
     * @memberof MemoryImportTriageDto
     */
    verdicts: Array<MemoryImportTriageDtoVerdictsInner>;
}
/**
 * 
 * @export
 * @interface MemoryImportTriageDtoVerdictsInner
 */
export interface MemoryImportTriageDtoVerdictsInner {
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageDtoVerdictsInner
     */
    key: string;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryImportTriageDtoVerdictsInner
     */
    keep: boolean;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageDtoVerdictsInner
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface MemoryImportTriageRequestDto
 */
export interface MemoryImportTriageRequestDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof MemoryImportTriageRequestDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof MemoryImportTriageRequestDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDto
     */
    purpose?: MemoryImportTriageRequestDtoPurposeEnum;
    /**
     * 
     * @type {Array<MemoryImportTriageRequestDtoNotesInner>}
     * @memberof MemoryImportTriageRequestDto
     */
    notes: Array<MemoryImportTriageRequestDtoNotesInner>;
}


/**
 * @export
 */
export const MemoryImportTriageRequestDtoPurposeEnum = {
    Import: 'import',
    Cleanup: 'cleanup'
} as const;
export type MemoryImportTriageRequestDtoPurposeEnum = typeof MemoryImportTriageRequestDtoPurposeEnum[keyof typeof MemoryImportTriageRequestDtoPurposeEnum];

/**
 * 
 * @export
 * @interface MemoryImportTriageRequestDtoNotesInner
 */
export interface MemoryImportTriageRequestDtoNotesInner {
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDtoNotesInner
     */
    key: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDtoNotesInner
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDtoNotesInner
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryImportTriageRequestDtoNotesInner
     */
    folder: string | null;
}
/**
 * 
 * @export
 * @interface MemoryIndexPreviewDto
 */
export interface MemoryIndexPreviewDto {
    /**
     * 
     * @type {number}
     * @memberof MemoryIndexPreviewDto
     */
    listed: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryIndexPreviewDto
     */
    eligible: number;
    /**
     * 
     * @type {Array<string>}
     * @memberof MemoryIndexPreviewDto
     */
    ids: Array<string>;
}
/**
 * 
 * @export
 * @interface MemoryKeepResultDto
 */
export interface MemoryKeepResultDto {
    /**
     * 
     * @type {string}
     * @memberof MemoryKeepResultDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryKeepResultDto
     */
    keptAt: string | null;
}
/**
 * 
 * @export
 * @interface MemoryListDto
 */
export interface MemoryListDto {
    /**
     * 
     * @type {Array<MemoryEntry>}
     * @memberof MemoryListDto
     */
    memories: Array<MemoryEntry>;
    /**
     * 
     * @type {Array<MemoryTrackRecord>}
     * @memberof MemoryListDto
     */
    tracks: Array<MemoryTrackRecord>;
    /**
     * 
     * @type {MemoryListDtoNext}
     * @memberof MemoryListDto
     */
    next: MemoryListDtoNext | null;
}
/**
 * 
 * @export
 * @interface MemoryListDtoNext
 */
export interface MemoryListDtoNext {
    /**
     * 
     * @type {string}
     * @memberof MemoryListDtoNext
     */
    beforeUpdatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryListDtoNext
     */
    beforeId: string;
}
/**
 * 
 * @export
 * @interface MemoryMergeResultDto
 */
export interface MemoryMergeResultDto {
    /**
     * 
     * @type {MemoryEntry}
     * @memberof MemoryMergeResultDto
     */
    entry: MemoryEntry;
    /**
     * 
     * @type {string}
     * @memberof MemoryMergeResultDto
     */
    batchId: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof MemoryMergeResultDto
     */
    forgotten: Array<string>;
}
/**
 * 
 * @export
 * @interface MemoryPair
 */
export interface MemoryPair {
    /**
     * 
     * @type {string}
     * @memberof MemoryPair
     */
    aId: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryPair
     */
    bId: string;
}
/**
 * 
 * @export
 * @interface MemoryPurgeResultDto
 */
export interface MemoryPurgeResultDto {
    /**
     * 
     * @type {string}
     * @memberof MemoryPurgeResultDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryPurgeResultDto
     */
    handle: string;
}
/**
 * 
 * @export
 * @interface MemoryRestoreBatchResultDto
 */
export interface MemoryRestoreBatchResultDto {
    /**
     * 
     * @type {number}
     * @memberof MemoryRestoreBatchResultDto
     */
    restored: number;
}
/**
 * 
 * @export
 * @interface MemoryReviewCheckRequestDto
 */
export interface MemoryReviewCheckRequestDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof MemoryReviewCheckRequestDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewCheckRequestDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewCheckRequestDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewCheckRequestDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof MemoryReviewCheckRequestDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewCheckRequestDto
     */
    configDir?: string;
    /**
     * 
     * @type {Array<MemoryPair>}
     * @memberof MemoryReviewCheckRequestDto
     */
    pairs: Array<MemoryPair>;
}


/**
 * 
 * @export
 * @interface MemoryReviewCheckResultDto
 */
export interface MemoryReviewCheckResultDto {
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewCheckResultDto
     */
    checked: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewCheckResultDto
     */
    skipped: number;
    /**
     * 
     * @type {Array<MemoryFinding>}
     * @memberof MemoryReviewCheckResultDto
     */
    findings: Array<MemoryFinding>;
}
/**
 * 
 * @export
 * @interface MemoryReviewIdsDto
 */
export interface MemoryReviewIdsDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof MemoryReviewIdsDto
     */
    ids: Array<string>;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewIdsDto
     */
    warnedSkipped: number;
}
/**
 * 
 * @export
 * @interface MemoryReviewPageDto
 */
export interface MemoryReviewPageDto {
    /**
     * 
     * @type {Array<MemoryReviewRow>}
     * @memberof MemoryReviewPageDto
     */
    rows: Array<MemoryReviewRow>;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewPageDto
     */
    total: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewPageDto
     */
    younger: number | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewPageDto
     */
    next: string | null;
}
/**
 * 
 * @export
 * @interface MemoryReviewPairsDto
 */
export interface MemoryReviewPairsDto {
    /**
     * 
     * @type {Array<MemoryPair>}
     * @memberof MemoryReviewPairsDto
     */
    pairs: Array<MemoryPair>;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewPairsDto
     */
    inputTokens: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewPairsDto
     */
    requests: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewPairsDto
     */
    costUsd: number | null;
    /**
     * 
     * @type {Array<AgentKind>}
     * @memberof MemoryReviewPairsDto
     */
    checkAgents: Array<AgentKind>;
}
/**
 * 
 * @export
 * @interface MemoryReviewRow
 */
export interface MemoryReviewRow {
    /**
     * 
     * @type {MemoryEntry}
     * @memberof MemoryReviewRow
     */
    entry: MemoryEntry;
    /**
     * 
     * @type {MemoryReviewRowUsage}
     * @memberof MemoryReviewRow
     */
    usage: MemoryReviewRowUsage;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewRow
     */
    warning: MemoryReviewRowWarningEnum | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof MemoryReviewRow
     */
    referencesGone: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewRow
     */
    keptAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewRow
     */
    forgottenAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewRow
     */
    forgetBatchId: string | null;
}


/**
 * @export
 */
export const MemoryReviewRowWarningEnum = {
    Feedback: 'feedback',
    User: 'user',
    WrittenByYou: 'writtenByYou',
    StatesLimit: 'statesLimit',
    NotChecked: 'notChecked'
} as const;
export type MemoryReviewRowWarningEnum = typeof MemoryReviewRowWarningEnum[keyof typeof MemoryReviewRowWarningEnum];

/**
 * 
 * @export
 * @interface MemoryReviewRowUsage
 */
export interface MemoryReviewRowUsage {
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewRowUsage
     */
    readsLast90Days: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewRowUsage
     */
    reads: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewRowUsage
     */
    searchHits: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewRowUsage
     */
    indexShows: number;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewRowUsage
     */
    lastReadAt: string | null;
}
/**
 * 
 * @export
 * @interface MemoryReviewSummaryDto
 */
export interface MemoryReviewSummaryDto {
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    active: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    indexed: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    pending: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    read: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    neverRead: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    proposed: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    proposedWithWarning: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    younger: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    kept: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    forgotten: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDto
     */
    minAgeDays: number;
    /**
     * 
     * @type {string}
     * @memberof MemoryReviewSummaryDto
     */
    countedSince: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof MemoryReviewSummaryDto
     */
    counting: boolean;
    /**
     * 
     * @type {MemoryForgetBatch}
     * @memberof MemoryReviewSummaryDto
     */
    lastBatch: MemoryForgetBatch | null;
    /**
     * 
     * @type {Array<MemoryForgetBatch>}
     * @memberof MemoryReviewSummaryDto
     */
    lastPass: Array<MemoryForgetBatch>;
    /**
     * 
     * @type {MemoryReviewSummaryDtoAutoForget}
     * @memberof MemoryReviewSummaryDto
     */
    autoForget: MemoryReviewSummaryDtoAutoForget | null;
}
/**
 * 
 * @export
 * @interface MemoryReviewSummaryDtoAutoForget
 */
export interface MemoryReviewSummaryDtoAutoForget {
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDtoAutoForget
     */
    days: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDtoAutoForget
     */
    forget: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryReviewSummaryDtoAutoForget
     */
    warned: number;
}
/**
 * 
 * @export
 * @interface MemoryTrackRecord
 */
export interface MemoryTrackRecord {
    /**
     * 
     * @type {string}
     * @memberof MemoryTrackRecord
     */
    memoryId: string;
    /**
     * 
     * @type {number}
     * @memberof MemoryTrackRecord
     */
    indexShows: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryTrackRecord
     */
    reads: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryTrackRecord
     */
    helped: number;
    /**
     * 
     * @type {number}
     * @memberof MemoryTrackRecord
     */
    notUseful: number;
}
/**
 * 
 * @export
 * @interface MemoryTriageAgentsDto
 */
export interface MemoryTriageAgentsDto {
    /**
     * 
     * @type {Array<AgentKind>}
     * @memberof MemoryTriageAgentsDto
     */
    agents: Array<AgentKind>;
}
/**
 * 
 * @export
 * @interface MergeMemoriesDto
 */
export interface MergeMemoriesDto {
    /**
     * 
     * @type {string}
     * @memberof MergeMemoriesDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof MergeMemoriesDto
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof MergeMemoriesDto
     */
    type: MergeMemoriesDtoTypeEnum;
    /**
     * 
     * @type {string}
     * @memberof MergeMemoriesDto
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof MergeMemoriesDto
     */
    teamSlug?: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof MergeMemoriesDto
     */
    notDuplicateOf?: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof MergeMemoriesDto
     */
    sourceIds: Array<string>;
}


/**
 * @export
 */
export const MergeMemoriesDtoTypeEnum = {
    User: 'user',
    Feedback: 'feedback',
    Project: 'project',
    Reference: 'reference'
} as const;
export type MergeMemoriesDtoTypeEnum = typeof MergeMemoriesDtoTypeEnum[keyof typeof MergeMemoriesDtoTypeEnum];

/**
 * 
 * @export
 * @interface ModelPrice
 */
export interface ModelPrice {
    /**
     * Fresh prompt tokens
     * @type {number}
     * @memberof ModelPrice
     */
    input: number;
    /**
     * Completion tokens, reasoning included
     * @type {number}
     * @memberof ModelPrice
     */
    output: number;
    /**
     * 
     * @type {number}
     * @memberof ModelPrice
     */
    cacheRead: number | null;
    /**
     * 
     * @type {number}
     * @memberof ModelPrice
     */
    cacheWrite: number | null;
    /**
     * Long-context rates, ascending by threshold
     * @type {Array<ModelPriceTier>}
     * @memberof ModelPrice
     */
    tiers: Array<ModelPriceTier>;
}
/**
 * 
 * @export
 * @interface ModelPriceAnswerDto
 */
export interface ModelPriceAnswerDto {
    /**
     * 
     * @type {string}
     * @memberof ModelPriceAnswerDto
     */
    pricedAs: string | null;
    /**
     * 
     * @type {ModelPrice}
     * @memberof ModelPriceAnswerDto
     */
    price: ModelPrice | null;
}
/**
 * 
 * @export
 * @interface ModelPriceTier
 */
export interface ModelPriceTier {
    /**
     * The rates apply to a prompt larger than this
     * @type {number}
     * @memberof ModelPriceTier
     */
    aboveContextTokens: number;
    /**
     * 
     * @type {number}
     * @memberof ModelPriceTier
     */
    input: number;
    /**
     * 
     * @type {number}
     * @memberof ModelPriceTier
     */
    output: number;
    /**
     * 
     * @type {number}
     * @memberof ModelPriceTier
     */
    cacheRead: number | null;
    /**
     * 
     * @type {number}
     * @memberof ModelPriceTier
     */
    cacheWrite: number | null;
}
/**
 * 
 * @export
 * @interface MoveKnowledgeDto
 */
export interface MoveKnowledgeDto {
    /**
     * 
     * @type {string}
     * @memberof MoveKnowledgeDto
     */
    to: string;
    /**
     * 
     * @type {number}
     * @memberof MoveKnowledgeDto
     */
    rev: number;
    /**
     * 
     * @type {string}
     * @memberof MoveKnowledgeDto
     */
    consent: string;
    /**
     * 
     * @type {string}
     * @memberof MoveKnowledgeDto
     */
    handle?: string;
    /**
     * 
     * @type {string}
     * @memberof MoveKnowledgeDto
     */
    title?: string;
    /**
     * 
     * @type {string}
     * @memberof MoveKnowledgeDto
     */
    whenToRead?: string;
    /**
     * 
     * @type {string}
     * @memberof MoveKnowledgeDto
     */
    body?: string;
}
/**
 * 
 * @export
 * @interface MoveTaskStatusDto
 */
export interface MoveTaskStatusDto {
    /**
     * 
     * @type {TaskStatus}
     * @memberof MoveTaskStatusDto
     */
    from: TaskStatus;
    /**
     * 
     * @type {TaskStatus}
     * @memberof MoveTaskStatusDto
     */
    to: TaskStatus;
}


/**
 * 
 * @export
 * @interface MoveTeamRunStageDto
 */
export interface MoveTeamRunStageDto {
    /**
     * 
     * @type {MoveTeamRunStageDtoStageMoveAction}
     * @memberof MoveTeamRunStageDto
     */
    action: MoveTeamRunStageDtoStageMoveAction;
    /**
     * The id of the stage to move
     * @type {string}
     * @memberof MoveTeamRunStageDto
     */
    stage: string;
    /**
     * At a fork: the id of the stage the run takes
     * @type {string}
     * @memberof MoveTeamRunStageDto
     */
    next?: string;
    /**
     * What was done, or why
     * @type {string}
     * @memberof MoveTeamRunStageDto
     */
    text: string;
    /**
     * The stage revision the user was looking at; a different one is refused 409 STAGE_PROGRESS_CHANGED
     * @type {number}
     * @memberof MoveTeamRunStageDto
     */
    expectedRev: number;
}



/**
 * 
 * @export
 */
export const MoveTeamRunStageDtoStageMoveAction = {
    Complete: 'complete',
    Skip: 'skip',
    Reopen: 'reopen'
} as const;
export type MoveTeamRunStageDtoStageMoveAction = typeof MoveTeamRunStageDtoStageMoveAction[keyof typeof MoveTeamRunStageDtoStageMoveAction];

/**
 * 
 * @export
 * @interface NamedPathsDto
 */
export interface NamedPathsDto {
    /**
     * Candidate folders, absolute
     * @type {Array<string>}
     * @memberof NamedPathsDto
     */
    paths: Array<string>;
}
/**
 * 
 * @export
 * @interface NamedPathsResultDto
 */
export interface NamedPathsResultDto {
    /**
     * The asked-for paths a tool call of this run names
     * @type {Array<string>}
     * @memberof NamedPathsResultDto
     */
    named: Array<string>;
}
/**
 * 
 * @export
 * @interface NeededAccount
 */
export interface NeededAccount {
    /**
     * 
     * @type {AgentKind}
     * @memberof NeededAccount
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof NeededAccount
     */
    configDir: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof NeededAccount
     */
    loginUnreadable: boolean;
}


/**
 * 
 * @export
 * @interface NeededMcpSignIn
 */
export interface NeededMcpSignIn {
    /**
     * 
     * @type {AgentKind}
     * @memberof NeededMcpSignIn
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof NeededMcpSignIn
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof NeededMcpSignIn
     */
    server: string;
}


/**
 * 
 * @export
 * @interface NeededSignInsDto
 */
export interface NeededSignInsDto {
    /**
     * 
     * @type {Array<NeededAccount>}
     * @memberof NeededSignInsDto
     */
    accounts: Array<NeededAccount>;
    /**
     * The asked accounts known signed in now; one in neither list is not known
     * @type {Array<CliAccount>}
     * @memberof NeededSignInsDto
     */
    working: Array<CliAccount>;
    /**
     * 
     * @type {Array<NeededMcpSignIn>}
     * @memberof NeededSignInsDto
     */
    mcpServers: Array<NeededMcpSignIn>;
}
/**
 * 
 * @export
 * @interface NeededSignInsQueryDto
 */
export interface NeededSignInsQueryDto {
    /**
     * 
     * @type {Array<CliAccount>}
     * @memberof NeededSignInsQueryDto
     */
    accounts: Array<CliAccount>;
}
/**
 * 
 * @export
 * @interface NodeStateDto
 */
export interface NodeStateDto {
    /**
     * 
     * @type {string}
     * @memberof NodeStateDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof NodeStateDto
     */
    memberId: string;
    /**
     * 
     * @type {NodeStatus}
     * @memberof NodeStateDto
     */
    status: NodeStatus;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    contextTokens: number | null;
    /**
     * Whether contextTokens is geniro's stand-in for an occupancy the CLI did not state; false when the CLI stated it
     * @type {boolean}
     * @memberof NodeStateDto
     */
    contextEstimated: boolean;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    contextWindowTokens: number | null;
    /**
     * 
     * @type {string}
     * @memberof NodeStateDto
     */
    model: string | null;
    /**
     * 
     * @type {Array<CallContextReading>}
     * @memberof NodeStateDto
     */
    calls: Array<CallContextReading>;
    /**
     * 
     * @type {Array<CallFigures>}
     * @memberof NodeStateDto
     */
    callFigures: Array<CallFigures>;
    /**
     * 
     * @type {ChatTotals}
     * @memberof NodeStateDto
     */
    totals: ChatTotals;
    /**
     * 
     * @type {ChatTotals}
     * @memberof NodeStateDto
     */
    mainTotals: ChatTotals;
    /**
     * 
     * @type {string}
     * @memberof NodeStateDto
     */
    promptCacheExpiresAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    workedMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    toolCalls: number | null;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    startedAt: number | null;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    endedAt: number | null;
    /**
     * 
     * @type {string}
     * @memberof NodeStateDto
     */
    error: string | null;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    poolMember: number | null;
    /**
     * The user pinned that pool member, so the conversation never moves back on its own
     * @type {boolean}
     * @memberof NodeStateDto
     */
    poolMemberPinned: boolean;
    /**
     * 
     * @type {number}
     * @memberof NodeStateDto
     */
    poolMemberNext: number | null;
}



/**
 * 
 * @export
 */
export const NodeStatus = {
    Pending: 'pending',
    Running: 'running',
    Completed: 'completed',
    Failed: 'failed',
    Cancelled: 'cancelled',
    Skipped: 'skipped'
} as const;
export type NodeStatus = typeof NodeStatus[keyof typeof NodeStatus];

/**
 * 
 * @export
 * @interface OpenMonitor
 */
export interface OpenMonitor {
    /**
     * the id the agent knows it by, e.g. `m1`
     * @type {string}
     * @memberof OpenMonitor
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof OpenMonitor
     */
    description: string;
    /**
     * 
     * @type {string}
     * @memberof OpenMonitor
     */
    command: string;
    /**
     * 
     * @type {string}
     * @memberof OpenMonitor
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof OpenMonitor
     */
    callId: string | null;
    /**
     * 
     * @type {string}
     * @memberof OpenMonitor
     */
    startedAt: string;
    /**
     * when its timeout stops it, ISO-8601
     * @type {string}
     * @memberof OpenMonitor
     */
    endsAt: string;
}
/**
 * 
 * @export
 * @interface OpenShell
 */
export interface OpenShell {
    /**
     * the tool call that detached it — the id a kill is addressed to
     * @type {string}
     * @memberof OpenShell
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof OpenShell
     */
    command: string;
    /**
     * 
     * @type {string}
     * @memberof OpenShell
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof OpenShell
     */
    callId: string | null;
    /**
     * 
     * @type {number}
     * @memberof OpenShell
     */
    startedAt: number;
}
/**
 * 
 * @export
 * @interface OwedMonitorStop
 */
export interface OwedMonitorStop {
    /**
     * the monitor, e.g. `m1`
     * @type {string}
     * @memberof OwedMonitorStop
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof OwedMonitorStop
     */
    memberId: string | null;
    /**
     * the user asked to tell the agent now, and its turn has not started yet
     * @type {boolean}
     * @memberof OwedMonitorStop
     */
    telling: boolean;
}
/**
 * 
 * @export
 * @interface OwnChatsDto
 */
export interface OwnChatsDto {
    /**
     * Chats begun in the window of this Geniro itself
     * @type {Array<string>}
     * @memberof OwnChatsDto
     */
    runIds: Array<string>;
}
/**
 * 
 * @export
 * @interface OwnerClockDto
 */
export interface OwnerClockDto {
    /**
     * 
     * @type {string}
     * @memberof OwnerClockDto
     */
    timeZone: string;
    /**
     * 
     * @type {string}
     * @memberof OwnerClockDto
     */
    locale: string | null;
}
/**
 * 
 * @export
 * @interface PausedSpan
 */
export interface PausedSpan {
    /**
     * 
     * @type {number}
     * @memberof PausedSpan
     */
    startMs: number;
    /**
     * 
     * @type {number}
     * @memberof PausedSpan
     */
    endMs: number | null;
}
/**
 * 
 * @export
 * @interface PlaceTeamDto
 */
export interface PlaceTeamDto {
    /**
     * Human-readable team name
     * @type {string}
     * @memberof PlaceTeamDto
     */
    name?: string;
    /**
     * 
     * @type {string}
     * @memberof PlaceTeamDto
     */
    projectId?: string | null;
    /**
     * The hash the team was read at; a newer one refuses TEAM_CHANGED
     * @type {string}
     * @memberof PlaceTeamDto
     */
    baseHash?: string;
}
/**
 * 
 * @export
 * @interface PlanAccount
 */
export interface PlanAccount {
    /**
     * 
     * @type {AgentKind}
     * @memberof PlanAccount
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof PlanAccount
     */
    configDir: string | null;
}


/**
 * 
 * @export
 * @interface PlanLimits
 */
export interface PlanLimits {
    /**
     * 
     * @type {string}
     * @memberof PlanLimits
     */
    plan: string | null;
    /**
     * 
     * @type {Array<PlanWindow>}
     * @memberof PlanLimits
     */
    windows: Array<PlanWindow>;
    /**
     * true when the CLI could not reach its plan's usage service and filled the figures in from its own last request — they can lag the account by a lot
     * @type {boolean}
     * @memberof PlanLimits
     */
    estimated: boolean;
}
/**
 * 
 * @export
 * @interface PlanWindow
 */
export interface PlanWindow {
    /**
     * the CLI's own key for the window — opaque, for keying rows
     * @type {string}
     * @memberof PlanWindow
     */
    key: string;
    /**
     * what to call it on screen
     * @type {string}
     * @memberof PlanWindow
     */
    label: string;
    /**
     * how much of the window is used, 0-100
     * @type {number}
     * @memberof PlanWindow
     */
    percent: number;
    /**
     * 
     * @type {string}
     * @memberof PlanWindow
     */
    resetsAt: string | null;
}
/**
 * 
 * @export
 * @interface PluginAdmitsDto
 */
export interface PluginAdmitsDto {
    /**
     * 
     * @type {boolean}
     * @memberof PluginAdmitsDto
     */
    admitted: boolean;
}
/**
 * 
 * @export
 * @interface PluginAgent
 */
export interface PluginAgent {
    /**
     * 
     * @type {Array<PluginStep>}
     * @memberof PluginAgent
     */
    steps: Array<PluginStep>;
    /**
     * 
     * @type {string}
     * @memberof PluginAgent
     */
    readAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginAgent
     */
    problem: string | null;
}
/**
 * 
 * @export
 * @interface PluginApproveRequestDto
 */
export interface PluginApproveRequestDto {
    /**
     * 
     * @type {string}
     * @memberof PluginApproveRequestDto
     */
    hash: string;
    /**
     * The keys of the unmarked tools the user said only read, as `toolKey` of the step lists them
     * @type {Array<string>}
     * @memberof PluginApproveRequestDto
     */
    checkedTools?: Array<string>;
}
/**
 * 
 * @export
 * @interface PluginBlock
 */
export interface PluginBlock {
    /**
     * 
     * @type {string}
     * @memberof PluginBlock
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof PluginBlock
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof PluginBlock
     */
    state: PluginBlockStateEnum;
    /**
     * 
     * @type {string}
     * @memberof PluginBlock
     */
    error: string | null;
    /**
     * The folder's version: it moves with every edit
     * @type {string}
     * @memberof PluginBlock
     */
    hash: string;
    /**
     * 
     * @type {string}
     * @memberof PluginBlock
     */
    contentHash: string | null;
    /**
     * The folder the command runs in here
     * @type {string}
     * @memberof PluginBlock
     */
    folder: string;
    /**
     * The folder's name to show: the repository's for a worktree cut from one
     * @type {string}
     * @memberof PluginBlock
     */
    folderName: string;
    /**
     * 
     * @type {Array<{ [key: string]: any; }>}
     * @memberof PluginBlock
     */
    view: Array<{ [key: string]: any; }> | null;
    /**
     * 
     * @type {PluginPage}
     * @memberof PluginBlock
     */
    page: PluginPage | null;
    /**
     * 
     * @type {string}
     * @memberof PluginBlock
     */
    pageError: string | null;
    /**
     * 
     * @type {number}
     * @memberof PluginBlock
     */
    refreshMinutes: number;
    /**
     * 
     * @type {Array<PluginButton>}
     * @memberof PluginBlock
     */
    buttons: Array<PluginButton>;
    /**
     * 
     * @type {PluginSummaryReading}
     * @memberof PluginBlock
     */
    summary: PluginSummaryReading | null;
    /**
     * Set to every folder, so it stands by no project
     * @type {boolean}
     * @memberof PluginBlock
     */
    everyFolder: boolean;
    /**
     * Where it stands: what the approved and the current plugin.yaml both name
     * @type {Array<string>}
     * @memberof PluginBlock
     */
    places: Array<PluginBlockPlacesEnum>;
    /**
     * What the current plugin.yaml names: how the switches stand
     * @type {Array<string>}
     * @memberof PluginBlock
     */
    placesOn: Array<PluginBlockPlacesOnEnum>;
    /**
     * 
     * @type {PluginScheduleStanding}
     * @memberof PluginBlock
     */
    schedule: PluginScheduleStanding | null;
    /**
     * 
     * @type {string}
     * @memberof PluginBlock
     */
    check: string | null;
    /**
     * 
     * @type {PluginLastRun}
     * @memberof PluginBlock
     */
    lastRun: PluginLastRun | null;
    /**
     * 
     * @type {PluginRunResult}
     * @memberof PluginBlock
     */
    result: PluginRunResult | null;
    /**
     * The latest press of each button in this folder, running or ended, since the daemon started
     * @type {Array<PluginPress>}
     * @memberof PluginBlock
     */
    presses: Array<PluginPress>;
}


/**
 * @export
 */
export const PluginBlockStateEnum = {
    Approved: 'approved',
    Unapproved: 'unapproved',
    Changed: 'changed',
    Invalid: 'invalid'
} as const;
export type PluginBlockStateEnum = typeof PluginBlockStateEnum[keyof typeof PluginBlockStateEnum];

/**
 * @export
 */
export const PluginBlockPlacesEnum = {
    Strip: 'strip',
    Project: 'project'
} as const;
export type PluginBlockPlacesEnum = typeof PluginBlockPlacesEnum[keyof typeof PluginBlockPlacesEnum];

/**
 * @export
 */
export const PluginBlockPlacesOnEnum = {
    Strip: 'strip',
    Project: 'project'
} as const;
export type PluginBlockPlacesOnEnum = typeof PluginBlockPlacesOnEnum[keyof typeof PluginBlockPlacesOnEnum];

/**
 * 
 * @export
 * @interface PluginBlockListDto
 */
export interface PluginBlockListDto {
    /**
     * 
     * @type {Array<PluginBlock>}
     * @memberof PluginBlockListDto
     */
    blocks: Array<PluginBlock>;
    /**
     * 
     * @type {PluginBlockListDtoNoFolder}
     * @memberof PluginBlockListDto
     */
    noFolder?: PluginBlockListDtoNoFolder;
}
/**
 * For a chat of a server whose folder of this Mac is gone, or that never had one, and which plugins would stand by: none of them runs. Absent otherwise
 * @export
 * @interface PluginBlockListDtoNoFolder
 */
export interface PluginBlockListDtoNoFolder {
    /**
     * 
     * @type {string}
     * @memberof PluginBlockListDtoNoFolder
     */
    folder: string | null;
}
/**
 * 
 * @export
 * @interface PluginButton
 */
export interface PluginButton {
    /**
     * 
     * @type {string}
     * @memberof PluginButton
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginButton
     */
    command: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof PluginButton
     */
    confirm: boolean;
    /**
     * Each variable the command reads, and where its value comes from: a JSON pointer into the data, where * is the row pressed, or input:<id>, a field of the page
     * @type {{ [key: string]: string; }}
     * @memberof PluginButton
     */
    env: { [key: string]: string; };
}
/**
 * 
 * @export
 * @interface PluginCheckRequestDto
 */
export interface PluginCheckRequestDto {
    /**
     * A thread: its folder
     * @type {string}
     * @memberof PluginCheckRequestDto
     */
    runId?: string;
    /**
     * A project: its own folder, with no thread
     * @type {string}
     * @memberof PluginCheckRequestDto
     */
    projectId?: string;
    /**
     * With projectId: the folder the user was shown
     * @type {string}
     * @memberof PluginCheckRequestDto
     */
    folder?: string;
}
/**
 * 
 * @export
 * @interface PluginDetailDto
 */
export interface PluginDetailDto {
    /**
     * 
     * @type {string}
     * @memberof PluginDetailDto
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof PluginDetailDto
     */
    name: string | null;
    /**
     * The text of plugin.yaml
     * @type {string}
     * @memberof PluginDetailDto
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof PluginDetailDto
     */
    approvedText: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginDetailDto
     */
    hash: string;
    /**
     * 
     * @type {string}
     * @memberof PluginDetailDto
     */
    state: PluginDetailDtoStateEnum;
    /**
     * 
     * @type {string}
     * @memberof PluginDetailDto
     */
    error: string | null;
    /**
     * plugin.yaml's absolute path
     * @type {string}
     * @memberof PluginDetailDto
     */
    path: string;
    /**
     * 
     * @type {Array<PluginFileEntry>}
     * @memberof PluginDetailDto
     */
    files: Array<PluginFileEntry>;
    /**
     * 
     * @type {Array<PluginSiteEntry>}
     * @memberof PluginDetailDto
     */
    sites: Array<PluginSiteEntry>;
    /**
     * 
     * @type {boolean}
     * @memberof PluginDetailDto
     */
    hasPage: boolean;
    /**
     * Whether a preview has data to draw
     * @type {boolean}
     * @memberof PluginDetailDto
     */
    hasSample: boolean;
    /**
     * 
     * @type {PluginAgent}
     * @memberof PluginDetailDto
     */
    agent: PluginAgent | null;
    /**
     * 
     * @type {PluginScheduleTimes}
     * @memberof PluginDetailDto
     */
    schedule: PluginScheduleTimes | null;
    /**
     * 
     * @type {string}
     * @memberof PluginDetailDto
     */
    message: string | null;
    /**
     * How many values it keeps
     * @type {number}
     * @memberof PluginDetailDto
     */
    records: number;
}


/**
 * @export
 */
export const PluginDetailDtoStateEnum = {
    Approved: 'approved',
    Unapproved: 'unapproved',
    Changed: 'changed',
    Invalid: 'invalid'
} as const;
export type PluginDetailDtoStateEnum = typeof PluginDetailDtoStateEnum[keyof typeof PluginDetailDtoStateEnum];

/**
 * 
 * @export
 * @interface PluginFileContentDto
 */
export interface PluginFileContentDto {
    /**
     * 
     * @type {string}
     * @memberof PluginFileContentDto
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof PluginFileContentDto
     */
    text: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginFileContentDto
     */
    approvedText: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginFileContentDto
     */
    picture: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginFileContentDto
     */
    approvedPicture: string | null;
}
/**
 * 
 * @export
 * @interface PluginFileEntry
 */
export interface PluginFileEntry {
    /**
     * 
     * @type {string}
     * @memberof PluginFileEntry
     */
    path: string;
    /**
     * 
     * @type {number}
     * @memberof PluginFileEntry
     */
    size: number;
    /**
     * Against the copy the user approved
     * @type {string}
     * @memberof PluginFileEntry
     */
    change: PluginFileEntryChangeEnum;
    /**
     * 
     * @type {string}
     * @memberof PluginFileEntry
     */
    kind: PluginFileEntryKindEnum;
    /**
     * The invisible or bidirectional characters the file holds, as U+202E
     * @type {Array<string>}
     * @memberof PluginFileEntry
     */
    hidden: Array<string>;
}


/**
 * @export
 */
export const PluginFileEntryChangeEnum = {
    New: 'new',
    Changed: 'changed',
    Removed: 'removed',
    Unchanged: 'unchanged'
} as const;
export type PluginFileEntryChangeEnum = typeof PluginFileEntryChangeEnum[keyof typeof PluginFileEntryChangeEnum];

/**
 * @export
 */
export const PluginFileEntryKindEnum = {
    Text: 'text',
    Picture: 'picture',
    Other: 'other'
} as const;
export type PluginFileEntryKindEnum = typeof PluginFileEntryKindEnum[keyof typeof PluginFileEntryKindEnum];

/**
 * 
 * @export
 * @interface PluginFileSaveRequestDto
 */
export interface PluginFileSaveRequestDto {
    /**
     * 
     * @type {string}
     * @memberof PluginFileSaveRequestDto
     */
    text: string;
    /**
     * The version of the folder the user opened in the editor
     * @type {string}
     * @memberof PluginFileSaveRequestDto
     */
    baseHash: string;
}
/**
 * 
 * @export
 * @interface PluginItemPressDto
 */
export interface PluginItemPressDto {
    /**
     * 
     * @type {string}
     * @memberof PluginItemPressDto
     */
    button: string;
}
/**
 * 
 * @export
 * @interface PluginItemStartDto
 */
export interface PluginItemStartDto {
    /**
     * The project the user chose
     * @type {string}
     * @memberof PluginItemStartDto
     */
    projectId: string;
}
/**
 * 
 * @export
 * @interface PluginKeptData
 */
export interface PluginKeptData {
    /**
     * What names it, a removed plugin’s too
     * @type {string}
     * @memberof PluginKeptData
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginKeptData
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof PluginKeptData
     */
    name: string;
    /**
     * Its plugin is gone; only its data is left
     * @type {boolean}
     * @memberof PluginKeptData
     */
    removed: boolean;
    /**
     * 
     * @type {number}
     * @memberof PluginKeptData
     */
    records: number;
    /**
     * 
     * @type {number}
     * @memberof PluginKeptData
     */
    bytes: number;
}
/**
 * 
 * @export
 * @interface PluginKeptDataListDto
 */
export interface PluginKeptDataListDto {
    /**
     * 
     * @type {Array<PluginKeptData>}
     * @memberof PluginKeptDataListDto
     */
    plugins: Array<PluginKeptData>;
}
/**
 * 
 * @export
 * @interface PluginLastRun
 */
export interface PluginLastRun {
    /**
     * ISO 8601
     * @type {string}
     * @memberof PluginLastRun
     */
    startedAt: string;
    /**
     * 
     * @type {string}
     * @memberof PluginLastRun
     */
    finishedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginLastRun
     */
    by: PluginLastRunByEnum;
    /**
     * `sent` wrote a message, `nothing` found nothing to say, `done` has no message to write
     * @type {string}
     * @memberof PluginLastRun
     */
    state: PluginLastRunStateEnum;
    /**
     * 
     * @type {string}
     * @memberof PluginLastRun
     */
    reason: string | null;
}


/**
 * @export
 */
export const PluginLastRunByEnum = {
    Schedule: 'schedule',
    User: 'user'
} as const;
export type PluginLastRunByEnum = typeof PluginLastRunByEnum[keyof typeof PluginLastRunByEnum];

/**
 * @export
 */
export const PluginLastRunStateEnum = {
    Running: 'running',
    Sent: 'sent',
    Nothing: 'nothing',
    Done: 'done',
    Failed: 'failed',
    Skipped: 'skipped'
} as const;
export type PluginLastRunStateEnum = typeof PluginLastRunStateEnum[keyof typeof PluginLastRunStateEnum];

/**
 * 
 * @export
 * @interface PluginListDto
 */
export interface PluginListDto {
    /**
     * 
     * @type {Array<PluginSummary>}
     * @memberof PluginListDto
     */
    plugins: Array<PluginSummary>;
}
/**
 * 
 * @export
 * @interface PluginMessageButton
 */
export interface PluginMessageButton {
    /**
     * 
     * @type {string}
     * @memberof PluginMessageButton
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageButton
     */
    label: string;
    /**
     * 
     * @type {boolean}
     * @memberof PluginMessageButton
     */
    confirm: boolean;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageButton
     */
    command: string | null;
}
/**
 * 
 * @export
 * @interface PluginMessageItem
 */
export interface PluginMessageItem {
    /**
     * Counted from 1
     * @type {number}
     * @memberof PluginMessageItem
     */
    number: number;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItem
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItem
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItem
     */
    note: string | null;
    /**
     * 
     * @type {PluginMessageItemProject}
     * @memberof PluginMessageItem
     */
    project: PluginMessageItemProject | null;
    /**
     * 
     * @type {PluginMessageItemLink}
     * @memberof PluginMessageItem
     */
    link: PluginMessageItemLink | null;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItem
     */
    at: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItem
     */
    task: string | null;
    /**
     * 
     * @type {PluginMessageItemAnswer}
     * @memberof PluginMessageItem
     */
    answer: PluginMessageItemAnswer | null;
}
/**
 * 
 * @export
 * @interface PluginMessageItemAnswer
 */
export interface PluginMessageItemAnswer {
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemAnswer
     */
    label: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemAnswer
     */
    at: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemAnswer
     */
    kind: PluginMessageItemAnswerKindEnum;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemAnswer
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemAnswer
     */
    failure: string | null;
}


/**
 * @export
 */
export const PluginMessageItemAnswerKindEnum = {
    Button: 'button',
    Start: 'start'
} as const;
export type PluginMessageItemAnswerKindEnum = typeof PluginMessageItemAnswerKindEnum[keyof typeof PluginMessageItemAnswerKindEnum];

/**
 * 
 * @export
 * @interface PluginMessageItemLink
 */
export interface PluginMessageItemLink {
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemLink
     */
    url: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemLink
     */
    site: string;
}
/**
 * 
 * @export
 * @interface PluginMessageItemProject
 */
export interface PluginMessageItemProject {
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemProject
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemProject
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageItemProject
     */
    folder: string;
}
/**
 * 
 * @export
 * @interface PluginMessageViewDto
 */
export interface PluginMessageViewDto {
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    slug: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    kind: PluginMessageViewDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    intro: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    at: string;
    /**
     * 
     * @type {PluginMessageItemProject}
     * @memberof PluginMessageViewDto
     */
    project: PluginMessageItemProject | null;
    /**
     * 
     * @type {Array<PluginMessageItem>}
     * @memberof PluginMessageViewDto
     */
    items: Array<PluginMessageItem>;
    /**
     * 
     * @type {Array<PluginNotice>}
     * @memberof PluginMessageViewDto
     */
    notices: Array<PluginNotice>;
    /**
     * 
     * @type {Array<PluginMessageButton>}
     * @memberof PluginMessageViewDto
     */
    buttons: Array<PluginMessageButton>;
    /**
     * 
     * @type {string}
     * @memberof PluginMessageViewDto
     */
    closed: PluginMessageViewDtoClosedEnum | null;
}


/**
 * @export
 */
export const PluginMessageViewDtoKindEnum = {
    Items: 'items',
    Notice: 'notice'
} as const;
export type PluginMessageViewDtoKindEnum = typeof PluginMessageViewDtoKindEnum[keyof typeof PluginMessageViewDtoKindEnum];

/**
 * @export
 */
export const PluginMessageViewDtoClosedEnum = {
    Replaced: 'replaced',
    Plugin: 'plugin'
} as const;
export type PluginMessageViewDtoClosedEnum = typeof PluginMessageViewDtoClosedEnum[keyof typeof PluginMessageViewDtoClosedEnum];

/**
 * 
 * @export
 * @interface PluginNotice
 */
export interface PluginNotice {
    /**
     * 
     * @type {string}
     * @memberof PluginNotice
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof PluginNotice
     */
    action: PluginNoticeActionEnum | null;
}


/**
 * @export
 */
export const PluginNoticeActionEnum = {
    Mcp: 'mcp',
    Accounts: 'accounts',
    Plugin: 'plugin'
} as const;
export type PluginNoticeActionEnum = typeof PluginNoticeActionEnum[keyof typeof PluginNoticeActionEnum];

/**
 * 
 * @export
 * @interface PluginPage
 */
export interface PluginPage {
    /**
     * 
     * @type {string}
     * @memberof PluginPage
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginPage
     */
    key: string;
    /**
     * Whether this page may reach the sites the plugin names
     * @type {boolean}
     * @memberof PluginPage
     */
    open: boolean;
}
/**
 * 
 * @export
 * @interface PluginPatchRequestDto
 */
export interface PluginPatchRequestDto {
    /**
     * 
     * @type {boolean}
     * @memberof PluginPatchRequestDto
     */
    enabled?: boolean;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginPatchRequestDto
     */
    folders?: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginPatchRequestDto
     */
    places?: Array<PluginPatchRequestDtoPlacesEnum>;
    /**
     * 
     * @type {PluginPatchRequestDtoSchedule}
     * @memberof PluginPatchRequestDto
     */
    schedule?: PluginPatchRequestDtoSchedule;
    /**
     * 
     * @type {string}
     * @memberof PluginPatchRequestDto
     */
    baseHash: string;
}


/**
 * @export
 */
export const PluginPatchRequestDtoPlacesEnum = {
    Strip: 'strip',
    Project: 'project'
} as const;
export type PluginPatchRequestDtoPlacesEnum = typeof PluginPatchRequestDtoPlacesEnum[keyof typeof PluginPatchRequestDtoPlacesEnum];

/**
 * 
 * @export
 * @interface PluginPatchRequestDtoSchedule
 */
export interface PluginPatchRequestDtoSchedule {
    /**
     * 
     * @type {boolean}
     * @memberof PluginPatchRequestDtoSchedule
     */
    on?: boolean;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginPatchRequestDtoSchedule
     */
    days?: Array<PluginPatchRequestDtoScheduleDaysEnum>;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginPatchRequestDtoSchedule
     */
    times?: Array<string>;
}


/**
 * @export
 */
export const PluginPatchRequestDtoScheduleDaysEnum = {
    Mon: 'mon',
    Tue: 'tue',
    Wed: 'wed',
    Thu: 'thu',
    Fri: 'fri',
    Sat: 'sat',
    Sun: 'sun'
} as const;
export type PluginPatchRequestDtoScheduleDaysEnum = typeof PluginPatchRequestDtoScheduleDaysEnum[keyof typeof PluginPatchRequestDtoScheduleDaysEnum];

/**
 * 
 * @export
 * @interface PluginPictureDto
 */
export interface PluginPictureDto {
    /**
     * Base64
     * @type {string}
     * @memberof PluginPictureDto
     */
    png: string;
    /**
     * The page's height, CSS pixels
     * @type {number}
     * @memberof PluginPictureDto
     */
    height: number;
}
/**
 * 
 * @export
 * @interface PluginPictureRequestDto
 */
export interface PluginPictureRequestDto {
    /**
     * 
     * @type {number}
     * @memberof PluginPictureRequestDto
     */
    width: number;
    /**
     * 
     * @type {string}
     * @memberof PluginPictureRequestDto
     */
    theme: string;
}
/**
 * 
 * @export
 * @interface PluginPress
 */
export interface PluginPress {
    /**
     * 
     * @type {string}
     * @memberof PluginPress
     */
    buttonId: string;
    /**
     * 
     * @type {number}
     * @memberof PluginPress
     */
    item: number | null;
    /**
     * Pressed on an item of a message, which shows how it went itself
     * @type {boolean}
     * @memberof PluginPress
     */
    onMessage: boolean;
    /**
     * When the command started (ISO 8601)
     * @type {string}
     * @memberof PluginPress
     */
    startedAt: string;
    /**
     * 
     * @type {string}
     * @memberof PluginPress
     */
    finishedAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof PluginPress
     */
    exitCode: number | null;
    /**
     * 
     * @type {string}
     * @memberof PluginPress
     */
    outputTail: string;
    /**
     * 
     * @type {string}
     * @memberof PluginPress
     */
    error: string | null;
}
/**
 * 
 * @export
 * @interface PluginPressRequestDto
 */
export interface PluginPressRequestDto {
    /**
     * A thread: its folder
     * @type {string}
     * @memberof PluginPressRequestDto
     */
    runId?: string;
    /**
     * A project: its own folder, with no thread
     * @type {string}
     * @memberof PluginPressRequestDto
     */
    projectId?: string;
    /**
     * With projectId: the folder the user was shown
     * @type {string}
     * @memberof PluginPressRequestDto
     */
    folder?: string;
    /**
     * The `at` of the result the user saw when pressing
     * @type {string}
     * @memberof PluginPressRequestDto
     */
    dataAt: string;
    /**
     * The row pressed, counted from 0
     * @type {number}
     * @memberof PluginPressRequestDto
     */
    item?: number;
    /**
     * The text of each field of the page the button names
     * @type {{ [key: string]: string; }}
     * @memberof PluginPressRequestDto
     */
    inputs?: { [key: string]: string; };
}
/**
 * 
 * @export
 * @interface PluginPreviewDto
 */
export interface PluginPreviewDto {
    /**
     * 
     * @type {string}
     * @memberof PluginPreviewDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginPreviewDto
     */
    key: string | null;
    /**
     * 
     * @type {any}
     * @memberof PluginPreviewDto
     */
    sample: any | null;
}
/**
 * 
 * @export
 * @interface PluginProjectBlocksDto
 */
export interface PluginProjectBlocksDto {
    /**
     * 
     * @type {Array<PluginBlock>}
     * @memberof PluginProjectBlocksDto
     */
    blocks: Array<PluginBlock>;
    /**
     * The project's own folder, where commands run
     * @type {string}
     * @memberof PluginProjectBlocksDto
     */
    folder: string;
    /**
     * False when the folder is gone: nothing runs
     * @type {boolean}
     * @memberof PluginProjectBlocksDto
     */
    folderFound: boolean;
}
/**
 * 
 * @export
 * @interface PluginProposalToolsRequestDto
 */
export interface PluginProposalToolsRequestDto {
    /**
     * The keys of the unmarked tools the user said only read, as `toolKey` of the step lists them
     * @type {Array<string>}
     * @memberof PluginProposalToolsRequestDto
     */
    checkedTools: Array<string>;
}
/**
 * 
 * @export
 * @interface PluginRemovedDto
 */
export interface PluginRemovedDto {
    /**
     * 
     * @type {boolean}
     * @memberof PluginRemovedDto
     */
    removed: boolean;
}
/**
 * 
 * @export
 * @interface PluginRunRequestDto
 */
export interface PluginRunRequestDto {
    /**
     * A thread: its folder
     * @type {string}
     * @memberof PluginRunRequestDto
     */
    runId?: string;
    /**
     * A project: its own folder, with no thread
     * @type {string}
     * @memberof PluginRunRequestDto
     */
    projectId?: string;
    /**
     * With projectId: the folder the user was shown
     * @type {string}
     * @memberof PluginRunRequestDto
     */
    folder?: string;
    /**
     * 
     * @type {boolean}
     * @memberof PluginRunRequestDto
     */
    force?: boolean;
    /**
     * Answer without the data
     * @type {boolean}
     * @memberof PluginRunRequestDto
     */
    summaryOnly?: boolean;
}
/**
 * 
 * @export
 * @interface PluginRunResult
 */
export interface PluginRunResult {
    /**
     * When the command finished (ISO 8601)
     * @type {string}
     * @memberof PluginRunResult
     */
    at: string;
    /**
     * 
     * @type {any}
     * @memberof PluginRunResult
     */
    data: any | null;
    /**
     * 
     * @type {string}
     * @memberof PluginRunResult
     */
    error: string | null;
    /**
     * 
     * @type {number}
     * @memberof PluginRunResult
     */
    exitCode: number | null;
    /**
     * 
     * @type {string}
     * @memberof PluginRunResult
     */
    stderrTail: string;
    /**
     * 
     * @type {PluginSummaryReading}
     * @memberof PluginRunResult
     */
    summary: PluginSummaryReading | null;
}
/**
 * 
 * @export
 * @interface PluginScheduleStanding
 */
export interface PluginScheduleStanding {
    /**
     * 
     * @type {boolean}
     * @memberof PluginScheduleStanding
     */
    on: boolean;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginScheduleStanding
     */
    days: Array<PluginScheduleStandingDaysEnum>;
    /**
     * HH:MM, the Mac's local time
     * @type {Array<string>}
     * @memberof PluginScheduleStanding
     */
    times: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof PluginScheduleStanding
     */
    nextRunAt: string | null;
    /**
     * Stopped here by three failures in a row, until a run works
     * @type {boolean}
     * @memberof PluginScheduleStanding
     */
    paused: boolean;
    /**
     * False when no project of Geniro lies in its folders here
     * @type {boolean}
     * @memberof PluginScheduleStanding
     */
    runsHere: boolean;
}


/**
 * @export
 */
export const PluginScheduleStandingDaysEnum = {
    Mon: 'mon',
    Tue: 'tue',
    Wed: 'wed',
    Thu: 'thu',
    Fri: 'fri',
    Sat: 'sat',
    Sun: 'sun'
} as const;
export type PluginScheduleStandingDaysEnum = typeof PluginScheduleStandingDaysEnum[keyof typeof PluginScheduleStandingDaysEnum];

/**
 * 
 * @export
 * @interface PluginScheduleTimes
 */
export interface PluginScheduleTimes {
    /**
     * 
     * @type {boolean}
     * @memberof PluginScheduleTimes
     */
    on: boolean;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginScheduleTimes
     */
    days: Array<PluginScheduleTimesDaysEnum>;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginScheduleTimes
     */
    times: Array<string>;
}


/**
 * @export
 */
export const PluginScheduleTimesDaysEnum = {
    Mon: 'mon',
    Tue: 'tue',
    Wed: 'wed',
    Thu: 'thu',
    Fri: 'fri',
    Sat: 'sat',
    Sun: 'sun'
} as const;
export type PluginScheduleTimesDaysEnum = typeof PluginScheduleTimesDaysEnum[keyof typeof PluginScheduleTimesDaysEnum];

/**
 * 
 * @export
 * @interface PluginSchedulesWaitingDto
 */
export interface PluginSchedulesWaitingDto {
    /**
     * A switched-on schedule has a run ahead, so the daemon stays up
     * @type {boolean}
     * @memberof PluginSchedulesWaitingDto
     */
    waiting: boolean;
}
/**
 * 
 * @export
 * @interface PluginSiteEntry
 */
export interface PluginSiteEntry {
    /**
     * 
     * @type {string}
     * @memberof PluginSiteEntry
     */
    site: string;
    /**
     * Not in the copy the user approved
     * @type {boolean}
     * @memberof PluginSiteEntry
     */
    isNew: boolean;
    /**
     * Not encrypted
     * @type {boolean}
     * @memberof PluginSiteEntry
     */
    plain: boolean;
}
/**
 * 
 * @export
 * @interface PluginStep
 */
export interface PluginStep {
    /**
     * 
     * @type {string}
     * @memberof PluginStep
     */
    buttonId: string;
    /**
     * 
     * @type {string}
     * @memberof PluginStep
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof PluginStep
     */
    account: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginStep
     */
    project: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginStep
     */
    model: string | null;
    /**
     * 
     * @type {Array<PluginStepServer>}
     * @memberof PluginStep
     */
    servers: Array<PluginStepServer>;
}
/**
 * 
 * @export
 * @interface PluginStepServer
 */
export interface PluginStepServer {
    /**
     * As the plugin names it
     * @type {string}
     * @memberof PluginStepServer
     */
    server: string;
    /**
     * 
     * @type {string}
     * @memberof PluginStepServer
     */
    state: PluginStepServerStateEnum | null;
    /**
     * 
     * @type {Array<PluginStepTool>}
     * @memberof PluginStepServer
     */
    tools: Array<PluginStepTool>;
}


/**
 * @export
 */
export const PluginStepServerStateEnum = {
    Connected: 'connected',
    NeedsSignIn: 'needs_sign_in',
    Unavailable: 'unavailable',
    Missing: 'missing'
} as const;
export type PluginStepServerStateEnum = typeof PluginStepServerStateEnum[keyof typeof PluginStepServerStateEnum];

/**
 * 
 * @export
 * @interface PluginStepTool
 */
export interface PluginStepTool {
    /**
     * 
     * @type {string}
     * @memberof PluginStepTool
     */
    name: string;
    /**
     * What the server itself says the tool does
     * @type {string}
     * @memberof PluginStepTool
     */
    mark: PluginStepToolMarkEnum;
    /**
     * What names it when the user ticks it
     * @type {string}
     * @memberof PluginStepTool
     */
    key: string;
    /**
     * The user said that this unmarked tool only reads
     * @type {boolean}
     * @memberof PluginStepTool
     */
    checked: boolean;
}


/**
 * @export
 */
export const PluginStepToolMarkEnum = {
    Reads: 'reads',
    Unmarked: 'unmarked',
    Changes: 'changes',
    Missing: 'missing'
} as const;
export type PluginStepToolMarkEnum = typeof PluginStepToolMarkEnum[keyof typeof PluginStepToolMarkEnum];

/**
 * 
 * @export
 * @interface PluginSummary
 */
export interface PluginSummary {
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    name: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof PluginSummary
     */
    enabled: boolean;
    /**
     * 
     * @type {Array<string>}
     * @memberof PluginSummary
     */
    folders: Array<string>;
    /**
     * 
     * @type {number}
     * @memberof PluginSummary
     */
    refreshMinutes: number;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    command: string | null;
    /**
     * The sites its page may load data from
     * @type {Array<string>}
     * @memberof PluginSummary
     */
    sites: Array<string>;
    /**
     * 
     * @type {Array<PluginButton>}
     * @memberof PluginSummary
     */
    buttons: Array<PluginButton>;
    /**
     * 
     * @type {boolean}
     * @memberof PluginSummary
     */
    hasSummary: boolean;
    /**
     * The places it is switched on for, besides the Plugins tab
     * @type {Array<string>}
     * @memberof PluginSummary
     */
    places: Array<PluginSummaryPlacesEnum>;
    /**
     * Whether one of its buttons asks an agent to read MCP servers
     * @type {boolean}
     * @memberof PluginSummary
     */
    hasSteps: boolean;
    /**
     * 
     * @type {PluginScheduleTimes}
     * @memberof PluginSummary
     */
    schedule: PluginScheduleTimes | null;
    /**
     * How many values it keeps
     * @type {number}
     * @memberof PluginSummary
     */
    records: number;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    dataId: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    state: PluginSummaryStateEnum;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    error: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    hash: string;
    /**
     * The plugin folder's absolute path
     * @type {string}
     * @memberof PluginSummary
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    lastRunAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginSummary
     */
    lastRunError: string | null;
}


/**
 * @export
 */
export const PluginSummaryPlacesEnum = {
    Strip: 'strip',
    Project: 'project'
} as const;
export type PluginSummaryPlacesEnum = typeof PluginSummaryPlacesEnum[keyof typeof PluginSummaryPlacesEnum];

/**
 * @export
 */
export const PluginSummaryStateEnum = {
    Approved: 'approved',
    Unapproved: 'unapproved',
    Changed: 'changed',
    Invalid: 'invalid'
} as const;
export type PluginSummaryStateEnum = typeof PluginSummaryStateEnum[keyof typeof PluginSummaryStateEnum];

/**
 * 
 * @export
 * @interface PluginSummaryReading
 */
export interface PluginSummaryReading {
    /**
     * 
     * @type {string}
     * @memberof PluginSummaryReading
     */
    label: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginSummaryReading
     */
    value: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginSummaryReading
     */
    state: PluginSummaryReadingStateEnum | null;
    /**
     * 
     * @type {Array<PluginSummaryReadingBarsInner>}
     * @memberof PluginSummaryReading
     */
    bars: Array<PluginSummaryReadingBarsInner> | null;
    /**
     * 
     * @type {string}
     * @memberof PluginSummaryReading
     */
    text: string | null;
    /**
     * 
     * @type {string}
     * @memberof PluginSummaryReading
     */
    problem: string | null;
}


/**
 * @export
 */
export const PluginSummaryReadingStateEnum = {
    Ok: 'ok',
    Warning: 'warning',
    Failed: 'failed',
    None: 'none'
} as const;
export type PluginSummaryReadingStateEnum = typeof PluginSummaryReadingStateEnum[keyof typeof PluginSummaryReadingStateEnum];

/**
 * 
 * @export
 * @interface PluginSummaryReadingBarsInner
 */
export interface PluginSummaryReadingBarsInner {
    /**
     * 
     * @type {number}
     * @memberof PluginSummaryReadingBarsInner
     */
    good: number;
    /**
     * 
     * @type {number}
     * @memberof PluginSummaryReadingBarsInner
     */
    bad: number;
}
/**
 * 
 * @export
 * @interface PluginToolsRequestDto
 */
export interface PluginToolsRequestDto {
    /**
     * The version of the folder on screen
     * @type {string}
     * @memberof PluginToolsRequestDto
     */
    hash: string;
}
/**
 * 
 * @export
 * @interface PressActionDto
 */
export interface PressActionDto {
    /**
     * ID generated once per press and reused when the press is retried after RUN_BUSY
     * @type {string}
     * @memberof PressActionDto
     */
    clientMessageId: string;
}
/**
 * 
 * @export
 * @interface PressSurfaceDto
 */
export interface PressSurfaceDto {
    /**
     * 
     * @type {string}
     * @memberof PressSurfaceDto
     */
    sourceComponentId: string;
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof PressSurfaceDto
     */
    changes: { [key: string]: any; };
    /**
     * 
     * @type {string}
     * @memberof PressSurfaceDto
     */
    userMessage: string | null;
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof PressSurfaceDto
     */
    context: { [key: string]: any; };
    /**
     * 
     * @type {Array<string>}
     * @memberof PressSurfaceDto
     */
    hidden?: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof PressSurfaceDto
     */
    clientMessageId: string;
}
/**
 * 
 * @export
 * @interface PreviewLibraryImportDto
 */
export interface PreviewLibraryImportDto {
    /**
     * 
     * @type {string}
     * @memberof PreviewLibraryImportDto
     */
    path: string;
    /**
     * Keys of the items to replace with yours of the same name
     * @type {Array<string>}
     * @memberof PreviewLibraryImportDto
     */
    use?: Array<string>;
}

/**
 * 
 * @export
 */
export const ProbeStatus = {
    Pass: 'pass',
    Fail: 'fail',
    Unknown: 'unknown'
} as const;
export type ProbeStatus = typeof ProbeStatus[keyof typeof ProbeStatus];

/**
 * 
 * @export
 * @interface ProcessFigures
 */
export interface ProcessFigures {
    /**
     * 
     * @type {number}
     * @memberof ProcessFigures
     */
    processes: number;
    /**
     * 
     * @type {number}
     * @memberof ProcessFigures
     */
    cpuPercent: number;
    /**
     * 
     * @type {number}
     * @memberof ProcessFigures
     */
    rssBytes: number;
}
/**
 * 
 * @export
 * @interface ProfileIdentityDto
 */
export interface ProfileIdentityDto {
    /**
     * The permanent id of this Geniro, kept with its database
     * @type {string}
     * @memberof ProfileIdentityDto
     */
    id: string;
}
/**
 * 
 * @export
 * @interface ProjectCliProfiles
 */
export interface ProjectCliProfiles {
    /**
     * 
     * @type {string}
     * @memberof ProjectCliProfiles
     */
    folder: string;
    /**
     * 
     * @type {Array<ProjectCliProfilesProfilesInner>}
     * @memberof ProjectCliProfiles
     */
    profiles: Array<ProjectCliProfilesProfilesInner>;
}
/**
 * 
 * @export
 * @interface ProjectCliProfilesProfilesInner
 */
export interface ProjectCliProfilesProfilesInner {
    /**
     * 
     * @type {AgentKind}
     * @memberof ProjectCliProfilesProfilesInner
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof ProjectCliProfilesProfilesInner
     */
    dir: string | null;
}


/**
 * 
 * @export
 * @interface ProjectDeletedDto
 */
export interface ProjectDeletedDto {
    /**
     * True when the project row was removed
     * @type {boolean}
     * @memberof ProjectDeletedDto
     */
    deleted: boolean;
    /**
     * How many of its tasks were removed with it
     * @type {number}
     * @memberof ProjectDeletedDto
     */
    tasksRemoved: number;
    /**
     * How many of its knowledge documents moved to Global
     * @type {number}
     * @memberof ProjectDeletedDto
     */
    knowledgeMoved: number;
    /**
     * How many of its knowledge documents were deleted
     * @type {number}
     * @memberof ProjectDeletedDto
     */
    knowledgeDeleted: number;
    /**
     * Handles a move to Global changed, because Global held them
     * @type {Array<TeamRemovedDtoKnowledgeRenamedInner>}
     * @memberof ProjectDeletedDto
     */
    knowledgeRenamed: Array<TeamRemovedDtoKnowledgeRenamedInner>;
}
/**
 * 
 * @export
 * @interface ProjectDto
 */
export interface ProjectDto {
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    name: string;
    /**
     * The absolute project folder every task in it is worked in
     * @type {string}
     * @memberof ProjectDto
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    groupId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    taskKey: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    description: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    instructions: string | null;
    /**
     * The instructions as the user wrote them, block by block
     * @type {Array<ProjectInstructionBlock>}
     * @memberof ProjectDto
     */
    instructionBlocks: Array<ProjectInstructionBlock>;
    /**
     * Counts every change to the description or instructions; quote it back as expectedInstructionsRevision so a stale write is refused instead of overwriting a newer one
     * @type {number}
     * @memberof ProjectDto
     */
    instructionsRevision: number;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    location: string | null;
    /**
     * Whether each card's run gets a git worktree and branch of its own; false works in the folder's current checkout
     * @type {boolean}
     * @memberof ProjectDto
     */
    createWorktree: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof ProjectDto
     */
    autopilotEnabled: boolean;
    /**
     * The column the autopilot picks work up from
     * @type {TaskStatus}
     * @memberof ProjectDto
     */
    autopilotIntakeStatus: TaskStatus;
    /**
     * 
     * @type {number}
     * @memberof ProjectDto
     */
    autopilotMaxConcurrent: number;
    /**
     * Consecutive failed autopilot runs — the breaker reads it, and a success resets it to 0
     * @type {number}
     * @memberof ProjectDto
     */
    autopilotFailureStreak: number;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    autopilotLimitUntil: string | null;
    /**
     * Where this project's tasks come from — the value its tasks carry as their own source
     * @type {TaskSource}
     * @memberof ProjectDto
     */
    provider: TaskSource;
    /**
     * 
     * @type {LessonOverride}
     * @memberof ProjectDto
     */
    lessons: LessonOverride | null;
    /**
     * 
     * @type {CommitAttributionMode}
     * @memberof ProjectDto
     */
    commitAttribution: CommitAttributionMode | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    githubAccount: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ProjectDto
     */
    updatedAt: string;
}


/**
 * 
 * @export
 * @interface ProjectForFolderDto
 */
export interface ProjectForFolderDto {
    /**
     * 
     * @type {ProjectForFolderDtoProject}
     * @memberof ProjectForFolderDto
     */
    project: ProjectForFolderDtoProject | null;
}
/**
 * 
 * @export
 * @interface ProjectForFolderDtoProject
 */
export interface ProjectForFolderDtoProject {
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    name: string;
    /**
     * The absolute project folder every task in it is worked in
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    groupId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    taskKey: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    description: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    instructions: string | null;
    /**
     * The instructions as the user wrote them, block by block
     * @type {Array<ProjectInstructionBlock>}
     * @memberof ProjectForFolderDtoProject
     */
    instructionBlocks: Array<ProjectInstructionBlock>;
    /**
     * Counts every change to the description or instructions; quote it back as expectedInstructionsRevision so a stale write is refused instead of overwriting a newer one
     * @type {number}
     * @memberof ProjectForFolderDtoProject
     */
    instructionsRevision: number;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    location: string | null;
    /**
     * Whether each card's run gets a git worktree and branch of its own; false works in the folder's current checkout
     * @type {boolean}
     * @memberof ProjectForFolderDtoProject
     */
    createWorktree: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof ProjectForFolderDtoProject
     */
    autopilotEnabled: boolean;
    /**
     * The column the autopilot picks work up from
     * @type {TaskStatus}
     * @memberof ProjectForFolderDtoProject
     */
    autopilotIntakeStatus: TaskStatus;
    /**
     * 
     * @type {number}
     * @memberof ProjectForFolderDtoProject
     */
    autopilotMaxConcurrent: number;
    /**
     * Consecutive failed autopilot runs — the breaker reads it, and a success resets it to 0
     * @type {number}
     * @memberof ProjectForFolderDtoProject
     */
    autopilotFailureStreak: number;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    autopilotLimitUntil: string | null;
    /**
     * Where this project's tasks come from — the value its tasks carry as their own source
     * @type {TaskSource}
     * @memberof ProjectForFolderDtoProject
     */
    provider: TaskSource;
    /**
     * 
     * @type {LessonOverride}
     * @memberof ProjectForFolderDtoProject
     */
    lessons: LessonOverride | null;
    /**
     * 
     * @type {CommitAttributionMode}
     * @memberof ProjectForFolderDtoProject
     */
    commitAttribution: CommitAttributionMode | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    githubAccount: string | null;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ProjectForFolderDtoProject
     */
    updatedAt: string;
}


/**
 * 
 * @export
 * @interface ProjectInstructionBlock
 */
export interface ProjectInstructionBlock {
    /**
     * Unique block id within the project
     * @type {string}
     * @memberof ProjectInstructionBlock
     */
    id: string;
    /**
     * Short name shown in the editor
     * @type {string}
     * @memberof ProjectInstructionBlock
     */
    title: string;
    /**
     * Instruction text every run in the project receives
     * @type {string}
     * @memberof ProjectInstructionBlock
     */
    text: string;
}
/**
 * 
 * @export
 * @interface ProjectInstructionSizesDto
 */
export interface ProjectInstructionSizesDto {
    /**
     * 
     * @type {Array<AgentInstructionSize>}
     * @memberof ProjectInstructionSizesDto
     */
    agents: Array<AgentInstructionSize>;
    /**
     * Each instruction block’s own text; every run carries it, so `reaches` is 1
     * @type {Array<InstructionBlockSize>}
     * @memberof ProjectInstructionSizesDto
     */
    blocks: Array<InstructionBlockSize>;
}
/**
 * 
 * @export
 * @interface ProjectQueueDto
 */
export interface ProjectQueueDto {
    /**
     * 
     * @type {string}
     * @memberof ProjectQueueDto
     */
    projectId: string;
    /**
     * Whether this project is armed
     * @type {boolean}
     * @memberof ProjectQueueDto
     */
    enabled: boolean;
    /**
     * The column work is picked up from
     * @type {TaskStatus}
     * @memberof ProjectQueueDto
     */
    intakeStatus: TaskStatus;
    /**
     * How many tasks may run at once
     * @type {number}
     * @memberof ProjectQueueDto
     */
    cap: number;
    /**
     * How many of this project’s slots are taken: the cards with a live run, and those whose chat on a server is being made
     * @type {number}
     * @memberof ProjectQueueDto
     */
    running: number;
    /**
     * How many cards the autopilot would start: the length of `queued`. Cards that cannot start are in `blocked`
     * @type {number}
     * @memberof ProjectQueueDto
     */
    waiting: number;
    /**
     * True once consecutive failures reached the threshold
     * @type {boolean}
     * @memberof ProjectQueueDto
     */
    breakerOpen: boolean;
    /**
     * 
     * @type {number}
     * @memberof ProjectQueueDto
     */
    failureStreak: number;
    /**
     * The tasks that may be started now, oldest first
     * @type {Array<QueuedTask>}
     * @memberof ProjectQueueDto
     */
    eligible: Array<QueuedTask>;
    /**
     * Every card the autopilot would start, in the order it hands them out, whatever its state and free slots — `eligible` is the head of this list it may start now
     * @type {Array<QueuedTask>}
     * @memberof ProjectQueueDto
     */
    queued: Array<QueuedTask>;
    /**
     * Cards in the intake column that cannot start as they stand, with the reason — never handed out as eligible
     * @type {Array<BlockedTask>}
     * @memberof ProjectQueueDto
     */
    blocked: Array<BlockedTask>;
    /**
     * The cards that take one of the autopilot’s slots, in no particular order. `running` counts them, and the cards still on their way to a server
     * @type {Array<ActiveTask>}
     * @memberof ProjectQueueDto
     */
    active: Array<ActiveTask>;
    /**
     * Every card an agent is working, whatever its column: `active`, and the cards in review, done or failed whose agent still works though they take no slot
     * @type {Array<ActiveTask>}
     * @memberof ProjectQueueDto
     */
    working: Array<ActiveTask>;
    /**
     * How many of the project’s live cards stand in each column, every column named
     * @type {{ [key: string]: number; }}
     * @memberof ProjectQueueDto
     */
    statusCounts: { [key: string]: number; };
}



/**
 * 
 * @export
 */
export const PromptCacheTtlReason = {
    ExtraUsage: 'extra-usage'
} as const;
export type PromptCacheTtlReason = typeof PromptCacheTtlReason[keyof typeof PromptCacheTtlReason];


/**
 * 
 * @export
 */
export const PullRequestEnding = {
    Merged: 'merged',
    Closed: 'closed'
} as const;
export type PullRequestEnding = typeof PullRequestEnding[keyof typeof PullRequestEnding];

/**
 * 
 * @export
 * @interface PullRequestFixConfigDto
 */
export interface PullRequestFixConfigDto {
    /**
     * 
     * @type {boolean}
     * @memberof PullRequestFixConfigDto
     */
    autoFix: boolean;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFixConfigDto
     */
    offSince: string | null;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFixConfigDto
     */
    followSince: string;
}
/**
 * 
 * @export
 * @interface PullRequestFixState
 */
export interface PullRequestFixState {
    /**
     * 
     * @type {boolean}
     * @memberof PullRequestFixState
     */
    on: boolean;
    /**
     * the narrowest choice that decided it
     * @type {string}
     * @memberof PullRequestFixState
     */
    from: PullRequestFixStateFromEnum;
}


/**
 * @export
 */
export const PullRequestFixStateFromEnum = {
    PullRequest: 'pull_request',
    Chat: 'chat',
    App: 'app',
    OpenedBefore: 'opened_before'
} as const;
export type PullRequestFixStateFromEnum = typeof PullRequestFixStateFromEnum[keyof typeof PullRequestFixStateFromEnum];

/**
 * 
 * @export
 * @interface PullRequestFollowView
 */
export interface PullRequestFollowView {
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    id: string | null;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    url: string;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    headSha: string | null;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    toldSha: string | null;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    phase: PullRequestFollowViewPhaseEnum;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    waitsFor: PullRequestFollowViewWaitsForEnum | null;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    needsUser: PullRequestFollowViewNeedsUserEnum | null;
    /**
     * 
     * @type {string}
     * @memberof PullRequestFollowView
     */
    problem: PullRequestFollowViewProblemEnum | null;
    /**
     * 
     * @type {number}
     * @memberof PullRequestFollowView
     */
    tries: number;
    /**
     * 
     * @type {number}
     * @memberof PullRequestFollowView
     */
    maxTries: number;
    /**
     * 
     * @type {PullRequestFixState}
     * @memberof PullRequestFollowView
     */
    fix: PullRequestFixState;
    /**
     * another thread receives this pull request's news
     * @type {boolean}
     * @memberof PullRequestFollowView
     */
    elsewhere: boolean;
}


/**
 * @export
 */
export const PullRequestFollowViewPhaseEnum = {
    Watching: 'watching',
    Waiting: 'waiting',
    Owed: 'owed',
    Told: 'told',
    NeedsUser: 'needs_user',
    Ended: 'ended'
} as const;
export type PullRequestFollowViewPhaseEnum = typeof PullRequestFollowViewPhaseEnum[keyof typeof PullRequestFollowViewPhaseEnum];

/**
 * @export
 */
export const PullRequestFollowViewWaitsForEnum = {
    RunningTurn: 'running_turn',
    Question: 'question',
    Stopped: 'stopped',
    Failed: 'failed',
    UsageLimit: 'usage_limit',
    Held: 'held',
    AgentWatches: 'agent_watches',
    Off: 'off'
} as const;
export type PullRequestFollowViewWaitsForEnum = typeof PullRequestFollowViewWaitsForEnum[keyof typeof PullRequestFollowViewWaitsForEnum];

/**
 * @export
 */
export const PullRequestFollowViewNeedsUserEnum = {
    Tries: 'tries',
    NoPush: 'no_push',
    Unattended: 'unattended',
    Folder: 'folder',
    StartFailed: 'start_failed'
} as const;
export type PullRequestFollowViewNeedsUserEnum = typeof PullRequestFollowViewNeedsUserEnum[keyof typeof PullRequestFollowViewNeedsUserEnum];

/**
 * @export
 */
export const PullRequestFollowViewProblemEnum = {
    Checks: 'checks',
    Conflict: 'conflict'
} as const;
export type PullRequestFollowViewProblemEnum = typeof PullRequestFollowViewProblemEnum[keyof typeof PullRequestFollowViewProblemEnum];

/**
 * 
 * @export
 * @interface PullRequestOutcome
 */
export interface PullRequestOutcome {
    /**
     * the `run_outcome` row it was read from
     * @type {number}
     * @memberof PullRequestOutcome
     */
    seq: number;
    /**
     * 
     * @type {boolean}
     * @memberof PullRequestOutcome
     */
    draft: boolean;
    /**
     * 
     * @type {number}
     * @memberof PullRequestOutcome
     */
    reviewRounds: number | null;
    /**
     * 
     * @type {RunOutcomeAcceptance}
     * @memberof PullRequestOutcome
     */
    acceptance: RunOutcomeAcceptance;
    /**
     * 
     * @type {number}
     * @memberof PullRequestOutcome
     */
    questionsAsked: number;
}


/**
 * 
 * @export
 * @interface QueuedTask
 */
export interface QueuedTask {
    /**
     * 
     * @type {string}
     * @memberof QueuedTask
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof QueuedTask
     */
    title: string;
    /**
     * 
     * @type {TaskStatus}
     * @memberof QueuedTask
     */
    status: TaskStatus;
    /**
     * 
     * @type {number}
     * @memberof QueuedTask
     */
    position: number;
    /**
     * 
     * @type {string}
     * @memberof QueuedTask
     */
    identifier: string | null;
    /**
     * The folder to cut this card's worktree from — the card's own if it names one, else the project's. RESOLVED here rather than sent as two fields, because the conductor is a timer in another process and the inheritance rule belongs to whoever owns the two rows
     * @type {string}
     * @memberof QueuedTask
     */
    folder: string;
    /**
     * Whether the card is linked to a thread attach_task attached and that is not archived: the start continues that thread in its own folder, so no worktree is made for it
     * @type {boolean}
     * @memberof QueuedTask
     */
    runAttached: boolean;
    /**
     * Whether the run works in the folder's current checkout, with no worktree cut for it
     * @type {boolean}
     * @memberof QueuedTask
     */
    checkout: boolean;
    /**
     * Whether its agent works on another machine, so no worktree is cut here
     * @type {boolean}
     * @memberof QueuedTask
     */
    elsewhere: boolean;
}


/**
 * 
 * @export
 * @interface ReadAccountPlanDto
 */
export interface ReadAccountPlanDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof ReadAccountPlanDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof ReadAccountPlanDto
     */
    configDir: string | null;
    /**
     * whether the CLI may be started to ask, where no process of it runs on that account
     * @type {boolean}
     * @memberof ReadAccountPlanDto
     */
    mayStart: boolean;
}


/**
 * 
 * @export
 * @interface ReadLocalImageSizesDto
 */
export interface ReadLocalImageSizesDto {
    /**
     * image references as the agent wrote them
     * @type {Array<string>}
     * @memberof ReadLocalImageSizesDto
     */
    paths: Array<string>;
}
/**
 * 
 * @export
 * @interface RecheckMcpServerDto
 */
export interface RecheckMcpServerDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof RecheckMcpServerDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof RecheckMcpServerDto
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof RecheckMcpServerDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof RecheckMcpServerDto
     */
    server: string;
}


/**
 * 
 * @export
 * @interface RecommendationsTextChangeDto
 */
export interface RecommendationsTextChangeDto {
    /**
     * 
     * @type {RecommendationsTextChangeDtoTextChange}
     * @memberof RecommendationsTextChangeDto
     */
    textChange: RecommendationsTextChangeDtoTextChange | null;
    /**
     * 
     * @type {string}
     * @memberof RecommendationsTextChangeDto
     */
    unavailable: string | null;
}
/**
 * 
 * @export
 * @interface RecommendationsTextChangeDtoTextChange
 */
export interface RecommendationsTextChangeDtoTextChange {
    /**
     * 
     * @type {RecommendationsTextChangeDtoTextChangeTeam}
     * @memberof RecommendationsTextChangeDtoTextChange
     */
    team: RecommendationsTextChangeDtoTextChangeTeam;
    /**
     * 
     * @type {Array<RecommendationsTextChangeDtoTextChangeMembersInner>}
     * @memberof RecommendationsTextChangeDtoTextChange
     */
    members: Array<RecommendationsTextChangeDtoTextChangeMembersInner>;
}
/**
 * 
 * @export
 * @interface RecommendationsTextChangeDtoTextChangeMembersInner
 */
export interface RecommendationsTextChangeDtoTextChangeMembersInner {
    /**
     * 
     * @type {string}
     * @memberof RecommendationsTextChangeDtoTextChangeMembersInner
     */
    memberId: string;
    /**
     * 
     * @type {RecommendationsTextChangeDtoTextChangeTeamBefore}
     * @memberof RecommendationsTextChangeDtoTextChangeMembersInner
     */
    before: RecommendationsTextChangeDtoTextChangeTeamBefore;
    /**
     * 
     * @type {RecommendationsTextChangeDtoTextChangeTeamBefore}
     * @memberof RecommendationsTextChangeDtoTextChangeMembersInner
     */
    after: RecommendationsTextChangeDtoTextChangeTeamBefore;
}
/**
 * 
 * @export
 * @interface RecommendationsTextChangeDtoTextChangeTeam
 */
export interface RecommendationsTextChangeDtoTextChangeTeam {
    /**
     * 
     * @type {RecommendationsTextChangeDtoTextChangeTeamBefore}
     * @memberof RecommendationsTextChangeDtoTextChangeTeam
     */
    before: RecommendationsTextChangeDtoTextChangeTeamBefore;
    /**
     * 
     * @type {RecommendationsTextChangeDtoTextChangeTeamBefore}
     * @memberof RecommendationsTextChangeDtoTextChangeTeam
     */
    after: RecommendationsTextChangeDtoTextChangeTeamBefore;
}
/**
 * 
 * @export
 * @interface RecommendationsTextChangeDtoTextChangeTeamBefore
 */
export interface RecommendationsTextChangeDtoTextChangeTeamBefore {
    /**
     * 
     * @type {number}
     * @memberof RecommendationsTextChangeDtoTextChangeTeamBefore
     */
    chars: number;
    /**
     * 
     * @type {number}
     * @memberof RecommendationsTextChangeDtoTextChangeTeamBefore
     */
    approxTokens: number;
}
/**
 * 
 * @export
 * @interface ReconcileTasksDto
 */
export interface ReconcileTasksDto {
    /**
     * 
     * @type {string}
     * @memberof ReconcileTasksDto
     */
    projectId?: string;
}
/**
 * 
 * @export
 * @interface ReflectLessonsDto
 */
export interface ReflectLessonsDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof ReflectLessonsDto
     */
    agentKind?: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof ReflectLessonsDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof ReflectLessonsDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof ReflectLessonsDto
     */
    configDir?: string;
}


/**
 * 
 * @export
 * @interface RefreshCardsRequestDto
 */
export interface RefreshCardsRequestDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof RefreshCardsRequestDto
     */
    taskIds: Array<string>;
}
/**
 * 
 * @export
 * @interface RefreshedCardsDto
 */
export interface RefreshedCardsDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof RefreshedCardsDto
     */
    updated: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof RefreshedCardsDto
     */
    unchanged: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof RefreshedCardsDto
     */
    missing: Array<string>;
    /**
     * 
     * @type {Array<RefreshedCardsDtoFailedInner>}
     * @memberof RefreshedCardsDto
     */
    failed: Array<RefreshedCardsDtoFailedInner>;
}
/**
 * 
 * @export
 * @interface RefreshedCardsDtoFailedInner
 */
export interface RefreshedCardsDtoFailedInner {
    /**
     * 
     * @type {string}
     * @memberof RefreshedCardsDtoFailedInner
     */
    taskId: string;
    /**
     * 
     * @type {TrackerFailureCode}
     * @memberof RefreshedCardsDtoFailedInner
     */
    code: TrackerFailureCode;
}


/**
 * 
 * @export
 * @interface RejectLessonDto
 */
export interface RejectLessonDto {
    /**
     * 
     * @type {string}
     * @memberof RejectLessonDto
     */
    reason?: string;
}
/**
 * 
 * @export
 * @interface RenameRunDto
 */
export interface RenameRunDto {
    /**
     * 
     * @type {string}
     * @memberof RenameRunDto
     */
    title: string;
}
/**
 * 
 * @export
 * @interface RenameTaskViewDto
 */
export interface RenameTaskViewDto {
    /**
     * 
     * @type {string}
     * @memberof RenameTaskViewDto
     */
    name: string;
}
/**
 * 
 * @export
 * @interface ReorderPinnedDto
 */
export interface ReorderPinnedDto {
    /**
     * 
     * @type {string}
     * @memberof ReorderPinnedDto
     */
    groupId: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof ReorderPinnedDto
     */
    ids: Array<string>;
}
/**
 * 
 * @export
 * @interface ReorderRunGroupsDto
 */
export interface ReorderRunGroupsDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof ReorderRunGroupsDto
     */
    ids: Array<string>;
}
/**
 * 
 * @export
 * @interface ReorderTasksDto
 */
export interface ReorderTasksDto {
    /**
     * 
     * @type {TaskStatus}
     * @memberof ReorderTasksDto
     */
    status: TaskStatus;
    /**
     * 
     * @type {Array<string>}
     * @memberof ReorderTasksDto
     */
    ids: Array<string>;
}


/**
 * 
 * @export
 * @interface ReportMergeFromGeniroDto
 */
export interface ReportMergeFromGeniroDto {
    /**
     * 
     * @type {string}
     * @memberof ReportMergeFromGeniroDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof ReportMergeFromGeniroDto
     */
    url: string;
    /**
     * 
     * @type {string}
     * @memberof ReportMergeFromGeniroDto
     */
    how: ReportMergeFromGeniroDtoHowEnum;
    /**
     * 
     * @type {string}
     * @memberof ReportMergeFromGeniroDto
     */
    base: string;
    /**
     * 
     * @type {boolean}
     * @memberof ReportMergeFromGeniroDto
     */
    skippedReview: boolean;
}


/**
 * @export
 */
export const ReportMergeFromGeniroDtoHowEnum = {
    Squashed: 'squashed',
    Merged: 'merged',
    Rebased: 'rebased'
} as const;
export type ReportMergeFromGeniroDtoHowEnum = typeof ReportMergeFromGeniroDtoHowEnum[keyof typeof ReportMergeFromGeniroDtoHowEnum];

/**
 * 
 * @export
 * @interface ReportPrepareFailureDto
 */
export interface ReportPrepareFailureDto {
    /**
     * git's own line for why the worktree could not be made, what is uncommitted in the checkout, or the refusal of the start, shown on the board as the reason the card is held
     * @type {string}
     * @memberof ReportPrepareFailureDto
     */
    reason: string;
    /**
     * What was not ready; absent is the worktree
     * @type {ReportPrepareFailureDtoTaskPrepareCause}
     * @memberof ReportPrepareFailureDto
     */
    cause?: ReportPrepareFailureDtoTaskPrepareCause;
}



/**
 * 
 * @export
 */
export const ReportPrepareFailureDtoTaskPrepareCause = {
    Worktree: 'worktree',
    Checkout: 'checkout',
    Start: 'start'
} as const;
export type ReportPrepareFailureDtoTaskPrepareCause = typeof ReportPrepareFailureDtoTaskPrepareCause[keyof typeof ReportPrepareFailureDtoTaskPrepareCause];

/**
 * 
 * @export
 * @interface ReportPullRequestFollowsDto
 */
export interface ReportPullRequestFollowsDto {
    /**
     * 
     * @type {Array<ReportPullRequestFollowsDtoReadingsInner>}
     * @memberof ReportPullRequestFollowsDto
     */
    readings: Array<ReportPullRequestFollowsDtoReadingsInner>;
}
/**
 * 
 * @export
 * @interface ReportPullRequestFollowsDtoReadingsInner
 */
export interface ReportPullRequestFollowsDtoReadingsInner {
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInner
     */
    followId: string;
    /**
     * 
     * @type {ReportPullRequestFollowsDtoReadingsInnerReading}
     * @memberof ReportPullRequestFollowsDtoReadingsInner
     */
    reading: ReportPullRequestFollowsDtoReadingsInnerReading | null;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInner
     */
    why?: string;
}
/**
 * 
 * @export
 * @interface ReportPullRequestFollowsDtoReadingsInnerReading
 */
export interface ReportPullRequestFollowsDtoReadingsInnerReading {
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    host: ReportPullRequestFollowsDtoReadingsInnerReadingHostEnum;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    state: ReportPullRequestFollowsDtoReadingsInnerReadingStateEnum;
    /**
     * 
     * @type {boolean}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    draft: boolean;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    author: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    viewer: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    headSha: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    base: string;
    /**
     * 
     * @type {ReportPullRequestFollowsDtoReadingsInnerReadingChecks}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    checks: ReportPullRequestFollowsDtoReadingsInnerReadingChecks;
    /**
     * 
     * @type {boolean}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReading
     */
    conflict: boolean | null;
}


/**
 * @export
 */
export const ReportPullRequestFollowsDtoReadingsInnerReadingHostEnum = {
    Github: 'github',
    Gitlab: 'gitlab'
} as const;
export type ReportPullRequestFollowsDtoReadingsInnerReadingHostEnum = typeof ReportPullRequestFollowsDtoReadingsInnerReadingHostEnum[keyof typeof ReportPullRequestFollowsDtoReadingsInnerReadingHostEnum];

/**
 * @export
 */
export const ReportPullRequestFollowsDtoReadingsInnerReadingStateEnum = {
    Open: 'open',
    Merged: 'merged',
    Closed: 'closed'
} as const;
export type ReportPullRequestFollowsDtoReadingsInnerReadingStateEnum = typeof ReportPullRequestFollowsDtoReadingsInnerReadingStateEnum[keyof typeof ReportPullRequestFollowsDtoReadingsInnerReadingStateEnum];

/**
 * 
 * @export
 * @interface ReportPullRequestFollowsDtoReadingsInnerReadingChecks
 */
export interface ReportPullRequestFollowsDtoReadingsInnerReadingChecks {
    /**
     * nothing runs on this commit, by the host's own status
     * @type {boolean}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecks
     */
    finished: boolean;
    /**
     * false when the list was cut short: failures count, health does not
     * @type {boolean}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecks
     */
    complete: boolean;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecks
     */
    run: string | null;
    /**
     * 
     * @type {Array<ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner>}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecks
     */
    list: Array<ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner>;
    /**
     * 
     * @type {boolean}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecks
     */
    waitsForPress: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecks
     */
    cancelled: boolean;
}
/**
 * 
 * @export
 * @interface ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner
 */
export interface ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner {
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner
     */
    url: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner
     */
    required: boolean;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInner
     */
    state: ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInnerStateEnum;
}


/**
 * @export
 */
export const ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInnerStateEnum = {
    Passed: 'passed',
    Failed: 'failed',
    OptionalFailed: 'optional-failed',
    Running: 'running',
    Cancelled: 'cancelled',
    Skipped: 'skipped',
    Waits: 'waits'
} as const;
export type ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInnerStateEnum = typeof ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInnerStateEnum[keyof typeof ReportPullRequestFollowsDtoReadingsInnerReadingChecksListInnerStateEnum];

/**
 * 
 * @export
 * @interface ReportPullRequestMergedDto
 */
export interface ReportPullRequestMergedDto {
    /**
     * The pull request, exactly as the awaiting-merge list gave it
     * @type {string}
     * @memberof ReportPullRequestMergedDto
     */
    url: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestMergedDto
     */
    mergedAt: string | null;
}
/**
 * 
 * @export
 * @interface ReportPullRequestStandingsDto
 */
export interface ReportPullRequestStandingsDto {
    /**
     * 
     * @type {Array<ReportPullRequestStandingsDtoReadingsInner>}
     * @memberof ReportPullRequestStandingsDto
     */
    readings: Array<ReportPullRequestStandingsDtoReadingsInner>;
}
/**
 * 
 * @export
 * @interface ReportPullRequestStandingsDtoPullRequestStanding
 */
export interface ReportPullRequestStandingsDtoPullRequestStanding {
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoPullRequestStanding
     */
    state: ReportPullRequestStandingsDtoPullRequestStandingStateEnum;
    /**
     * 
     * @type {boolean}
     * @memberof ReportPullRequestStandingsDtoPullRequestStanding
     */
    draft: boolean;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoPullRequestStanding
     */
    checks: ReportPullRequestStandingsDtoPullRequestStandingChecksEnum | null;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoPullRequestStanding
     */
    endedAt: string | null;
}


/**
 * @export
 */
export const ReportPullRequestStandingsDtoPullRequestStandingStateEnum = {
    Open: 'open',
    Merged: 'merged',
    Closed: 'closed'
} as const;
export type ReportPullRequestStandingsDtoPullRequestStandingStateEnum = typeof ReportPullRequestStandingsDtoPullRequestStandingStateEnum[keyof typeof ReportPullRequestStandingsDtoPullRequestStandingStateEnum];

/**
 * @export
 */
export const ReportPullRequestStandingsDtoPullRequestStandingChecksEnum = {
    Passing: 'passing',
    Running: 'running',
    Failing: 'failing'
} as const;
export type ReportPullRequestStandingsDtoPullRequestStandingChecksEnum = typeof ReportPullRequestStandingsDtoPullRequestStandingChecksEnum[keyof typeof ReportPullRequestStandingsDtoPullRequestStandingChecksEnum];

/**
 * 
 * @export
 * @interface ReportPullRequestStandingsDtoReadingsInner
 */
export interface ReportPullRequestStandingsDtoReadingsInner {
    /**
     * 
     * @type {ReportPullRequestStandingsDtoReadingsInnerPullRequest}
     * @memberof ReportPullRequestStandingsDtoReadingsInner
     */
    pullRequest: ReportPullRequestStandingsDtoReadingsInnerPullRequest;
    /**
     * 
     * @type {ReportPullRequestStandingsDtoPullRequestStanding}
     * @memberof ReportPullRequestStandingsDtoReadingsInner
     */
    standing: ReportPullRequestStandingsDtoPullRequestStanding | null;
}
/**
 * 
 * @export
 * @interface ReportPullRequestStandingsDtoReadingsInnerPullRequest
 */
export interface ReportPullRequestStandingsDtoReadingsInnerPullRequest {
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoReadingsInnerPullRequest
     */
    owner: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoReadingsInnerPullRequest
     */
    repo: string;
    /**
     * 
     * @type {number}
     * @memberof ReportPullRequestStandingsDtoReadingsInnerPullRequest
     */
    number: number;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoReadingsInnerPullRequest
     */
    url: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoReadingsInnerPullRequest
     */
    kind?: ReportPullRequestStandingsDtoReadingsInnerPullRequestKindEnum;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoReadingsInnerPullRequest
     */
    host?: string;
    /**
     * 
     * @type {string}
     * @memberof ReportPullRequestStandingsDtoReadingsInnerPullRequest
     */
    path?: string;
}


/**
 * @export
 */
export const ReportPullRequestStandingsDtoReadingsInnerPullRequestKindEnum = {
    Github: 'github',
    Gitlab: 'gitlab'
} as const;
export type ReportPullRequestStandingsDtoReadingsInnerPullRequestKindEnum = typeof ReportPullRequestStandingsDtoReadingsInnerPullRequestKindEnum[keyof typeof ReportPullRequestStandingsDtoReadingsInnerPullRequestKindEnum];

/**
 * 
 * @export
 * @interface ReportSuggestedReplyDto
 */
export interface ReportSuggestedReplyDto {
    /**
     * 
     * @type {string}
     * @memberof ReportSuggestedReplyDto
     */
    outcome: ReportSuggestedReplyDtoOutcomeEnum;
}


/**
 * @export
 */
export const ReportSuggestedReplyDtoOutcomeEnum = {
    Shown: 'shown',
    Used: 'used',
    SentAsIs: 'sent_as_is',
    SentEdited: 'sent_edited',
    Dismissed: 'dismissed'
} as const;
export type ReportSuggestedReplyDtoOutcomeEnum = typeof ReportSuggestedReplyDtoOutcomeEnum[keyof typeof ReportSuggestedReplyDtoOutcomeEnum];

/**
 * 
 * @export
 * @interface ResetWakesCancelledDto
 */
export interface ResetWakesCancelledDto {
    /**
     * The calls that will NOT be continued at the usage-limit reset now
     * @type {Array<string>}
     * @memberof ResetWakesCancelledDto
     */
    cancelledCallIds: Array<string>;
}
/**
 * 
 * @export
 * @interface ResolveCodeAccountsDto
 */
export interface ResolveCodeAccountsDto {
    /**
     * 
     * @type {ResolveCodeAccountsDtoTarget}
     * @memberof ResolveCodeAccountsDto
     */
    target: ResolveCodeAccountsDtoTarget;
}
/**
 * @type ResolveCodeAccountsDtoTarget
 * 
 * @export
 */
export type ResolveCodeAccountsDtoTarget = ResolveCodeAccountsDtoTargetOneOf | ResolveCodeAccountsDtoTargetOneOf1;
/**
 * 
 * @export
 * @interface ResolveCodeAccountsDtoTargetOneOf
 */
export interface ResolveCodeAccountsDtoTargetOneOf {
    /**
     * 
     * @type {string}
     * @memberof ResolveCodeAccountsDtoTargetOneOf
     */
    kind: ResolveCodeAccountsDtoTargetOneOfKindEnum;
    /**
     * 
     * @type {string}
     * @memberof ResolveCodeAccountsDtoTargetOneOf
     */
    as: ResolveCodeAccountsDtoTargetOneOfAsEnum;
    /**
     * 
     * @type {Array<string>}
     * @memberof ResolveCodeAccountsDtoTargetOneOf
     */
    urls: Array<string>;
}


/**
 * @export
 */
export const ResolveCodeAccountsDtoTargetOneOfKindEnum = {
    PullRequests: 'pull-requests'
} as const;
export type ResolveCodeAccountsDtoTargetOneOfKindEnum = typeof ResolveCodeAccountsDtoTargetOneOfKindEnum[keyof typeof ResolveCodeAccountsDtoTargetOneOfKindEnum];

/**
 * @export
 */
export const ResolveCodeAccountsDtoTargetOneOfAsEnum = {
    Project: 'project',
    Merge: 'merge',
    Author: 'author'
} as const;
export type ResolveCodeAccountsDtoTargetOneOfAsEnum = typeof ResolveCodeAccountsDtoTargetOneOfAsEnum[keyof typeof ResolveCodeAccountsDtoTargetOneOfAsEnum];

/**
 * 
 * @export
 * @interface ResolveCodeAccountsDtoTargetOneOf1
 */
export interface ResolveCodeAccountsDtoTargetOneOf1 {
    /**
     * 
     * @type {string}
     * @memberof ResolveCodeAccountsDtoTargetOneOf1
     */
    kind: ResolveCodeAccountsDtoTargetOneOf1KindEnum;
    /**
     * 
     * @type {string}
     * @memberof ResolveCodeAccountsDtoTargetOneOf1
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof ResolveCodeAccountsDtoTargetOneOf1
     */
    taskId?: string;
    /**
     * 
     * @type {string}
     * @memberof ResolveCodeAccountsDtoTargetOneOf1
     */
    projectId?: string;
}


/**
 * @export
 */
export const ResolveCodeAccountsDtoTargetOneOf1KindEnum = {
    Folder: 'folder'
} as const;
export type ResolveCodeAccountsDtoTargetOneOf1KindEnum = typeof ResolveCodeAccountsDtoTargetOneOf1KindEnum[keyof typeof ResolveCodeAccountsDtoTargetOneOf1KindEnum];

/**
 * 
 * @export
 * @interface ResolvedCodeAccountsDto
 */
export interface ResolvedCodeAccountsDto {
    /**
     * 
     * @type {Array<ResolvedCodeAccountsDtoAccountsInner>}
     * @memberof ResolvedCodeAccountsDto
     */
    accounts: Array<ResolvedCodeAccountsDtoAccountsInner>;
}
/**
 * 
 * @export
 * @interface ResolvedCodeAccountsDtoAccountsInner
 */
export interface ResolvedCodeAccountsDtoAccountsInner {
    /**
     * 
     * @type {string}
     * @memberof ResolvedCodeAccountsDtoAccountsInner
     */
    login: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof ResolvedCodeAccountsDtoAccountsInner
     */
    env: { [key: string]: string; } | null;
}
/**
 * 
 * @export
 * @interface ResourceAlert
 */
export interface ResourceAlert {
    /**
     * 
     * @type {string}
     * @memberof ResourceAlert
     */
    id: string;
    /**
     * 
     * @type {ResourceAlertKind}
     * @memberof ResourceAlert
     */
    kind: ResourceAlertKind;
    /**
     * 
     * @type {string}
     * @memberof ResourceAlert
     */
    raisedAt: string;
    /**
     * 
     * @type {string}
     * @memberof ResourceAlert
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ResourceAlert
     */
    title: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof ResourceAlert
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ResourceAlert
     */
    memberId: string | null;
    /**
     * 
     * @type {ResourceAlertCommand}
     * @memberof ResourceAlert
     */
    command: ResourceAlertCommand | null;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlert
     */
    threadRssBytes: number | null;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlert
     */
    growthBytesPerMinute: number | null;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlert
     */
    freeDiskBytes: number | null;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlert
     */
    minFreeDiskBytes: number | null;
    /**
     * whether the command was one this thread may stop when the alert was raised
     * @type {boolean}
     * @memberof ResourceAlert
     */
    stoppable: boolean;
    /**
     * the server it is of, by name; absent for this Mac
     * @type {string}
     * @memberof ResourceAlert
     */
    machine?: string;
}


/**
 * 
 * @export
 * @interface ResourceAlertCommand
 */
export interface ResourceAlertCommand {
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertCommand
     */
    pid: number;
    /**
     * 
     * @type {string}
     * @memberof ResourceAlertCommand
     */
    name: string;
    /**
     * its command line on one line, secrets and env values masked
     * @type {string}
     * @memberof ResourceAlertCommand
     */
    label: string;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertCommand
     */
    rssBytes: number;
}
/**
 * 
 * @export
 * @interface ResourceAlertConfigAckDto
 */
export interface ResourceAlertConfigAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof ResourceAlertConfigAckDto
     */
    enabled: boolean;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertConfigAckDto
     */
    threadMemoryBytes: number;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertConfigAckDto
     */
    growthBytesPerMinute: number;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertConfigAckDto
     */
    minFreeDiskBytes: number;
}
/**
 * 
 * @export
 * @interface ResourceAlertConfigDto
 */
export interface ResourceAlertConfigDto {
    /**
     * 
     * @type {boolean}
     * @memberof ResourceAlertConfigDto
     */
    enabled: boolean;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertConfigDto
     */
    threadMemoryBytes: number;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertConfigDto
     */
    growthBytesPerMinute: number;
    /**
     * 
     * @type {number}
     * @memberof ResourceAlertConfigDto
     */
    minFreeDiskBytes: number;
}

/**
 * 
 * @export
 */
export const ResourceAlertKind = {
    ThreadMemory: 'thread-memory',
    ThreadGrowth: 'thread-growth',
    MemoryPressure: 'memory-pressure',
    LowDisk: 'low-disk'
} as const;
export type ResourceAlertKind = typeof ResourceAlertKind[keyof typeof ResourceAlertKind];

/**
 * 
 * @export
 * @interface ResourceAlertsDto
 */
export interface ResourceAlertsDto {
    /**
     * oldest first
     * @type {Array<ResourceAlert>}
     * @memberof ResourceAlertsDto
     */
    alerts: Array<ResourceAlert>;
}
/**
 * 
 * @export
 * @interface RestoreKnowledgeRevisionDto
 */
export interface RestoreKnowledgeRevisionDto {
    /**
     * 
     * @type {number}
     * @memberof RestoreKnowledgeRevisionDto
     */
    rev: number;
}
/**
 * 
 * @export
 * @interface RestoreTeamVersionDto
 */
export interface RestoreTeamVersionDto {
    /**
     * 
     * @type {string}
     * @memberof RestoreTeamVersionDto
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof RestoreTeamVersionDto
     */
    version: string;
    /**
     * 
     * @type {string}
     * @memberof RestoreTeamVersionDto
     */
    baseHash?: string;
}
/**
 * 
 * @export
 * @interface RetriedDto
 */
export interface RetriedDto {
    /**
     * True when the conversation was reopened without re-prompting
     * @type {boolean}
     * @memberof RetriedDto
     */
    retried: boolean;
}
/**
 * 
 * @export
 * @interface RetryChatDto
 */
export interface RetryChatDto {
    /**
     * the seq of the error row pressed; absent takes the newest failed turn
     * @type {number}
     * @memberof RetryChatDto
     */
    seq?: number;
}

/**
 * 
 * @export
 */
export const ReviewAgentStatus = {
    Fixed: 'fixed',
    NotFixed: 'not_fixed'
} as const;
export type ReviewAgentStatus = typeof ReviewAgentStatus[keyof typeof ReviewAgentStatus];

/**
 * 
 * @export
 * @interface ReviewComment
 */
export interface ReviewComment {
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    id: string;
    /**
     * The comment within its run, as the agent names it
     * @type {number}
     * @memberof ReviewComment
     */
    number: number;
    /**
     * The folder the comment was made in: the chat folder or one of its agent worktrees
     * @type {string}
     * @memberof ReviewComment
     */
    folder: string;
    /**
     * The file, relative to its repository root
     * @type {string}
     * @memberof ReviewComment
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    pullRequest: string | null;
    /**
     * new: lines of the file as it is now; old: removed lines; file: the whole file
     * @type {ReviewCommentSide}
     * @memberof ReviewComment
     */
    side: ReviewCommentSide;
    /**
     * 
     * @type {number}
     * @memberof ReviewComment
     */
    startLine: number | null;
    /**
     * 
     * @type {number}
     * @memberof ReviewComment
     */
    endLine: number | null;
    /**
     * The lines the comment was written on
     * @type {string}
     * @memberof ReviewComment
     */
    quote: string;
    /**
     * 
     * @type {ReviewCommentContext}
     * @memberof ReviewComment
     */
    context: ReviewCommentContext | null;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    body: string;
    /**
     * 
     * @type {ReviewCommentStatus}
     * @memberof ReviewComment
     */
    status: ReviewCommentStatus;
    /**
     * 
     * @type {number}
     * @memberof ReviewComment
     */
    sentSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    sentAt: string | null;
    /**
     * 
     * @type {ReviewAgentStatus}
     * @memberof ReviewComment
     */
    agentStatus: ReviewAgentStatus | null;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    agentReply: string | null;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    agentRepliedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    agentMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof ReviewComment
     */
    updatedAt: string;
}


/**
 * 
 * @export
 * @interface ReviewCommentContext
 */
export interface ReviewCommentContext {
    /**
     * A hash of the file’s diff the lines were picked in
     * @type {number}
     * @memberof ReviewCommentContext
     */
    diff: number;
    /**
     * 
     * @type {string}
     * @memberof ReviewCommentContext
     */
    blob: string | null;
    /**
     * Hashes of the lines over the quote, nearest first
     * @type {Array<number>}
     * @memberof ReviewCommentContext
     */
    above: Array<number>;
    /**
     * Hashes of the lines under the quote, nearest first
     * @type {Array<number>}
     * @memberof ReviewCommentContext
     */
    below: Array<number>;
    /**
     * 
     * @type {ReviewCommentContextBase}
     * @memberof ReviewCommentContext
     */
    base: ReviewCommentContextBase;
    /**
     * How many removed lines read as the first one
     * @type {number}
     * @memberof ReviewCommentContext
     */
    removed: number;
    /**
     * 
     * @type {number}
     * @memberof ReviewCommentContext
     */
    copies: number | null;
}
/**
 * The base line the quote starts on, as both; for an added line, the two kept base lines it was added between
 * @export
 * @interface ReviewCommentContextBase
 */
export interface ReviewCommentContextBase {
    /**
     * 
     * @type {number}
     * @memberof ReviewCommentContextBase
     */
    from: number;
    /**
     * 
     * @type {number}
     * @memberof ReviewCommentContextBase
     */
    to: number;
}
/**
 * 
 * @export
 * @interface ReviewCommentContextsDto
 */
export interface ReviewCommentContextsDto {
    /**
     * 
     * @type {Array<ReviewCommentContextsDtoContextsInner>}
     * @memberof ReviewCommentContextsDto
     */
    contexts: Array<ReviewCommentContextsDtoContextsInner>;
}
/**
 * 
 * @export
 * @interface ReviewCommentContextsDtoContextsInner
 */
export interface ReviewCommentContextsDtoContextsInner {
    /**
     * 
     * @type {string}
     * @memberof ReviewCommentContextsDtoContextsInner
     */
    id: string;
    /**
     * 
     * @type {ReviewCommentContext}
     * @memberof ReviewCommentContextsDtoContextsInner
     */
    context: ReviewCommentContext;
}

/**
 * 
 * @export
 */
export const ReviewCommentSide = {
    New: 'new',
    Old: 'old',
    File: 'file'
} as const;
export type ReviewCommentSide = typeof ReviewCommentSide[keyof typeof ReviewCommentSide];


/**
 * 
 * @export
 */
export const ReviewCommentStatus = {
    Draft: 'draft',
    Sent: 'sent',
    Resolved: 'resolved'
} as const;
export type ReviewCommentStatus = typeof ReviewCommentStatus[keyof typeof ReviewCommentStatus];

/**
 * 
 * @export
 * @interface ReviewCommentsDto
 */
export interface ReviewCommentsDto {
    /**
     * 
     * @type {Array<ReviewComment>}
     * @memberof ReviewCommentsDto
     */
    comments: Array<ReviewComment>;
}
/**
 * 
 * @export
 * @interface ReviewSendDto
 */
export interface ReviewSendDto {
    /**
     * The transcript row the review was sent as
     * @type {number}
     * @memberof ReviewSendDto
     */
    seq: number;
    /**
     * How many comments it carried
     * @type {number}
     * @memberof ReviewSendDto
     */
    sent: number;
}
/**
 * 
 * @export
 * @interface RevokeAllSharesDto
 */
export interface RevokeAllSharesDto {
    /**
     * 
     * @type {number}
     * @memberof RevokeAllSharesDto
     */
    revoked: number;
    /**
     * 
     * @type {number}
     * @memberof RevokeAllSharesDto
     */
    failed: number;
    /**
     * 
     * @type {string}
     * @memberof RevokeAllSharesDto
     */
    detail: string | null;
}
/**
 * 
 * @export
 * @interface RevokeShareDto
 */
export interface RevokeShareDto {
    /**
     * 
     * @type {string}
     * @memberof RevokeShareDto
     */
    status: RevokeShareDtoStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof RevokeShareDto
     */
    detail?: string;
}


/**
 * @export
 */
export const RevokeShareDtoStatusEnum = {
    Revoked: 'revoked',
    RevokeFailed: 'revoke-failed'
} as const;
export type RevokeShareDtoStatusEnum = typeof RevokeShareDtoStatusEnum[keyof typeof RevokeShareDtoStatusEnum];

/**
 * 
 * @export
 * @interface RevokeSharesDto
 */
export interface RevokeSharesDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof RevokeSharesDto
     */
    shareIds: Array<string>;
}
/**
 * 
 * @export
 * @interface RunAgentRow
 */
export interface RunAgentRow {
    /**
     * the start that opened the conversation, or its first call: the same before and after the agent begins
     * @type {string}
     * @memberof RunAgentRow
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    launchId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    callId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    status: RunAgentRowStatusEnum;
    /**
     * 
     * @type {RunAgentRowActivity}
     * @memberof RunAgentRow
     */
    activity: RunAgentRowActivity | null;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    awaiting: RunAgentRowAwaitingEnum | null;
    /**
     * 
     * @type {AgentStartHold}
     * @memberof RunAgentRow
     */
    hold: AgentStartHold | null;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    line: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunAgentRow
     */
    startedAt: string | null;
}


/**
 * @export
 */
export const RunAgentRowStatusEnum = {
    Pending: 'pending',
    Running: 'running',
    Completed: 'completed',
    Failed: 'failed',
    Cancelled: 'cancelled'
} as const;
export type RunAgentRowStatusEnum = typeof RunAgentRowStatusEnum[keyof typeof RunAgentRowStatusEnum];

/**
 * @export
 */
export const RunAgentRowAwaitingEnum = {
    Answer: 'answer',
    Approval: 'approval'
} as const;
export type RunAgentRowAwaitingEnum = typeof RunAgentRowAwaitingEnum[keyof typeof RunAgentRowAwaitingEnum];

/**
 * 
 * @export
 * @interface RunAgentRowActivity
 */
export interface RunAgentRowActivity {
    /**
     * queued: no turn has started; working: a turn runs; waiting: nothing of it runs until what waitsFor names arrives; stalled: its turn is open and has produced nothing for too long
     * @type {string}
     * @memberof RunAgentRowActivity
     */
    state: RunAgentRowActivityStateEnum;
    /**
     * 
     * @type {Array<CallWait>}
     * @memberof RunAgentRowActivity
     */
    waitsFor: Array<CallWait>;
}


/**
 * @export
 */
export const RunAgentRowActivityStateEnum = {
    Queued: 'queued',
    Working: 'working',
    Waiting: 'waiting',
    Stalled: 'stalled'
} as const;
export type RunAgentRowActivityStateEnum = typeof RunAgentRowActivityStateEnum[keyof typeof RunAgentRowActivityStateEnum];

/**
 * 
 * @export
 * @interface RunAgentsChangedDto
 */
export interface RunAgentsChangedDto {
    /**
     * 
     * @type {boolean}
     * @memberof RunAgentsChangedDto
     */
    changed: boolean;
}
/**
 * 
 * @export
 * @interface RunArtifact
 */
export interface RunArtifact {
    /**
     * the agent's own name for the page, and its identity
     * @type {string}
     * @memberof RunArtifact
     */
    artifactId: string;
    /**
     * the revision this listing names
     * @type {number}
     * @memberof RunArtifact
     */
    version: number;
    /**
     * 
     * @type {string}
     * @memberof RunArtifact
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof RunArtifact
     */
    summary: string | null;
    /**
     * the per-artifact capability the serving route authenticates on — an `<iframe src>` cannot send a header, so it rides the URL
     * @type {string}
     * @memberof RunArtifact
     */
    key: string;
    /**
     * when this version was published, ISO-8601
     * @type {string}
     * @memberof RunArtifact
     */
    at: string;
    /**
     * the row that announced it
     * @type {number}
     * @memberof RunArtifact
     */
    seq: number;
    /**
     * 
     * @type {ArtifactKind}
     * @memberof RunArtifact
     */
    kind: ArtifactKind | null;
}


/**
 * 
 * @export
 * @interface RunArtifactsDto
 */
export interface RunArtifactsDto {
    /**
     * 
     * @type {Array<RunArtifact>}
     * @memberof RunArtifactsDto
     */
    artifacts: Array<RunArtifact>;
}

/**
 * 
 * @export
 */
export const RunAwaiting = {
    Question: 'question',
    Approval: 'approval'
} as const;
export type RunAwaiting = typeof RunAwaiting[keyof typeof RunAwaiting];

/**
 * 
 * @export
 * @interface RunBackgroundJobsDto
 */
export interface RunBackgroundJobsDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof RunBackgroundJobsDto
     */
    jobIds: Array<string>;
    /**
     * 
     * @type {BackgroundModelChoice}
     * @memberof RunBackgroundJobsDto
     */
    choice: BackgroundModelChoice;
    /**
     * 
     * @type {RunBackgroundJobsDtoLater}
     * @memberof RunBackgroundJobsDto
     */
    later: RunBackgroundJobsDtoLater | null;
}
/**
 * 
 * @export
 * @interface RunBackgroundJobsDtoLater
 */
export interface RunBackgroundJobsDtoLater {
    /**
     * 
     * @type {BackgroundAccount}
     * @memberof RunBackgroundJobsDtoLater
     */
    account: BackgroundAccount;
    /**
     * 
     * @type {boolean}
     * @memberof RunBackgroundJobsDtoLater
     */
    on: boolean;
}
/**
 * 
 * @export
 * @interface RunCallState
 */
export interface RunCallState {
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    callId: string;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    callerMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    calleeMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    brief: string | null;
    /**
     * true when `brief` is not the whole of it
     * @type {boolean}
     * @memberof RunCallState
     */
    briefCut?: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    mode: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    thread: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    callerConversationId: string | null;
    /**
     * 
     * @type {number}
     * @memberof RunCallState
     */
    startSeq: number;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    startedAt: string;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    endedAt: string | null;
    /**
     * 
     * @type {RunWorkStatus}
     * @memberof RunCallState
     */
    status: RunWorkStatus;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    launchId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunCallState
     */
    line: string | null;
    /**
     * still waiting for room under the run’s active-turn cap: out, and no turn of its own has started
     * @type {boolean}
     * @memberof RunCallState
     */
    queued: boolean;
    /**
     * 
     * @type {number}
     * @memberof RunCallState
     */
    member: number | null;
    /**
     * 
     * @type {CallActivity}
     * @memberof RunCallState
     */
    activity: CallActivity | null;
}



/**
 * 
 * @export
 */
export const RunCallsWait = {
    SubAgents: 'sub-agents',
    Monitor: 'monitor',
    Commands: 'commands',
    Agents: 'agents'
} as const;
export type RunCallsWait = typeof RunCallsWait[keyof typeof RunCallsWait];

/**
 * 
 * @export
 * @interface RunCommandProcesses
 */
export interface RunCommandProcesses {
    /**
     * the tool call that started the command
     * @type {string}
     * @memberof RunCommandProcesses
     */
    callId: string;
    /**
     * every process a Stop of the command ends, depth-first; one listed under several commands is matched to each of them
     * @type {Array<RunProcess>}
     * @memberof RunCommandProcesses
     */
    processes: Array<RunProcess>;
    /**
     * of `processes`, those known to be this command’s and no other’s, by which it is named
     * @type {Array<number>}
     * @memberof RunCommandProcesses
     */
    ownPids: Array<number>;
}
/**
 * 
 * @export
 * @interface RunDelegateState
 */
export interface RunDelegateState {
    /**
     * the launching tool call — the block id
     * @type {string}
     * @memberof RunDelegateState
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunDelegateState
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDelegateState
     */
    callId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDelegateState
     */
    label: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDelegateState
     */
    kind: string | null;
    /**
     * 
     * @type {RunDelegateStatus}
     * @memberof RunDelegateState
     */
    status: RunDelegateStatus;
    /**
     * an untracked delegate whose hosting process is gone: its work is over, only its outcome is unknown
     * @type {boolean}
     * @memberof RunDelegateState
     */
    processEnded: boolean;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    launchSeq: number;
    /**
     * 
     * @type {string}
     * @memberof RunDelegateState
     */
    startedAt: string;
    /**
     * the tool calls this delegate made (rows carrying its id as parentToolUseId), over every row of the run up to the read's throughSeq
     * @type {number}
     * @memberof RunDelegateState
     */
    toolCalls: number;
    /**
     * the delegate's own assistant text messages, over every row of the run up to the read's throughSeq
     * @type {number}
     * @memberof RunDelegateState
     */
    messages: number;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    requests: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    inputTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    outputTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    cacheReadTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    cacheCreationTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    contextTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDelegateState
     */
    estimatedCostUsd: number | null;
    /**
     * true when the token figures above sum every request (counted by the daemon); false when nothing was counted for this delegate
     * @type {boolean}
     * @memberof RunDelegateState
     */
    cumulative: boolean;
}



/**
 * 
 * @export
 */
export const RunDelegateStatus = {
    Running: 'running',
    Completed: 'completed',
    Failed: 'failed',
    Cancelled: 'cancelled',
    Untracked: 'untracked'
} as const;
export type RunDelegateStatus = typeof RunDelegateStatus[keyof typeof RunDelegateStatus];

/**
 * 
 * @export
 * @interface RunDto
 */
export interface RunDto {
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    id: string;
    /**
     * 
     * @type {RunStatus}
     * @memberof RunDto
     */
    status: RunStatus;
    /**
     * 
     * @type {RunAwaiting}
     * @memberof RunDto
     */
    awaiting: RunAwaiting | null;
    /**
     * Units of background work this run is being held for; 0 when the agent itself is working
     * @type {number}
     * @memberof RunDto
     */
    holdingFor: number;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    holdingUnit: RunDtoHoldingUnitEnum | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    activity: string | null;
    /**
     * Agents of this run waiting on their own calls; 0 when none is waiting
     * @type {number}
     * @memberof RunDto
     */
    awaitingCalls: number;
    /**
     * Trigger members of this team run inside a turn (calls excluded); 0 when a message would be taken now
     * @type {number}
     * @memberof RunDto
     */
    rootsWorking: number;
    /**
     * Detached commands this run still has running; 0 when none are out
     * @type {number}
     * @memberof RunDto
     */
    shellsOpen: number;
    /**
     * Background sub-agents this run still has out; 0 when none are out
     * @type {number}
     * @memberof RunDto
     */
    subagentsOut: number;
    /**
     * Monitors this run has running; 0 when none are
     * @type {number}
     * @memberof RunDto
     */
    monitorsOpen: number;
    /**
     * Monitors the user stopped that their agents have not been told about yet; 0 when there are none
     * @type {number}
     * @memberof RunDto
     */
    monitorsStopped: number;
    /**
     * The geniro tools of the calls an execute script stopped waiting on that still run, oldest first; their results reach the agent later, so the thread waits on them. Empty when none run
     * @type {Array<string>}
     * @memberof RunDto
     */
    scriptWaits: Array<string>;
    /**
     * 
     * @type {RunCallsWait}
     * @memberof RunDto
     */
    callsWaiting: RunCallsWait | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    newestShellOpenedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    title: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof RunDto
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    teamId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    teamOrigin: RunDtoTeamOriginEnum | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    teamChild: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    workerName: string | null;
    /**
     * Agents that joined this run while it ran, by the chat starting them or by the user; agentId is null for one described in the chat, which no library holds
     * @type {Array<RunDtoJoinedAgentsInner>}
     * @memberof RunDto
     */
    joinedAgents: Array<RunDtoJoinedAgentsInner>;
    /**
     * Calls accepted in this chat that have not begun; waitsFor and hold name what was last found in the way
     * @type {Array<RunDtoPendingAgentCallsInner>}
     * @memberof RunDto
     */
    pendingAgentCalls: Array<RunDtoPendingAgentCallsInner>;
    /**
     * The agents this ordinary chat started since the user last wrote, and those still at work, in start order; empty for a saved team's run and a system chat
     * @type {Array<RunAgentRow>}
     * @memberof RunDto
     */
    agentRows: Array<RunAgentRow>;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    chatTeamSize: number | null;
    /**
     * Member ids removed from a team run's team while it ran — each finishes its running call, then leaves; empty for a chat
     * @type {Array<string>}
     * @memberof RunDto
     */
    departedMembers: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    teamHash: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    leadMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    cwd: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    startSha: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof RunDto
     */
    startDirty: boolean | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    commitAddressTemplate: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    model: string | null;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof RunDto
     */
    approval: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    contextWindow: string | null;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    autoCompactPercent: number | null;
    /**
     * Every OTHER model setting this run's next turn asks for, keyed by the CLI's own parameter id; {} when none are set. Sent back verbatim — geniro holds no vocabulary for these
     * @type {{ [key: string]: string; }}
     * @memberof RunDto
     */
    modelParameters: { [key: string]: string; };
    /**
     * Whether this chat already holds a CLI session its next turn resumes, which freezes every model setting marked fixedPerSession; false for a team run
     * @type {boolean}
     * @memberof RunDto
     */
    sessionStarted: boolean;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    contextTokens: number | null;
    /**
     * Whether contextTokens is geniro's stand-in for an occupancy the CLI did not state; false when the CLI stated it
     * @type {boolean}
     * @memberof RunDto
     */
    contextEstimated: boolean;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    contextWindowTokens: number | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    configDir: string | null;
    /**
     * 
     * @type {ConfigDirPin}
     * @memberof RunDto
     */
    configDirPin: ConfigDirPin | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    groupId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    taskId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    taskIdentifier: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    location: string | null;
    /**
     * 
     * @type {RunMachine}
     * @memberof RunDto
     */
    machine: RunMachine | null;
    /**
     * A Mac of the user’s started it here, and approves what its cards change there
     * @type {boolean}
     * @memberof RunDto
     */
    fromMac?: RunDtoFromMacEnum;
    /**
     * 
     * @type {TaskRunPlace}
     * @memberof RunDto
     */
    workplace: TaskRunPlace | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    scheduleId: string | null;
    /**
     * The name of the access key this chat was started with; absent for a chat started in Geniro
     * @type {string}
     * @memberof RunDto
     */
    startedWith?: string;
    /**
     * 
     * @type {TriggerSource}
     * @memberof RunDto
     */
    startedFrom: TriggerSource | null;
    /**
     * 
     * @type {RunProjectRef}
     * @memberof RunDto
     */
    project: RunProjectRef | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    analysisSourceRunId: string | null;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    analysisSourceSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    analysisTeamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    analysisPurpose: RunDtoAnalysisPurposeEnum | null;
    /**
     * 
     * @type {SystemChatKind}
     * @memberof RunDto
     */
    systemKind: SystemChatKind | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    editsTeamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    editsProjectId: string | null;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    pinnedPosition: number | null;
    /**
     * 
     * @type {RunGroupColor}
     * @memberof RunDto
     */
    color: RunGroupColor | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    createdAt: string;
    /**
     * The run's last-activity time
     * @type {string}
     * @memberof RunDto
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    lastMessage: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    lastActivityAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    bumpedAt: string | null;
    /**
     * Pull requests this run opened, as captured from the agent output, and those its CLI recorded it touching; oldest first
     * @type {Array<DisplayedPullRequest>}
     * @memberof RunDto
     */
    pullRequests: Array<DisplayedPullRequest>;
    /**
     * Calls a usage limit stopped that geniro continues when the window reopens
     * @type {Array<RunResetWake>}
     * @memberof RunDto
     */
    resetWakes: Array<RunResetWake>;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    archivedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    attentionAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    seenAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    lastReadRootSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    notes: string | null;
    /**
     * Each agent's own task list as it stands now, folded from the whole transcript
     * @type {Array<RunTaskGroup>}
     * @memberof RunDto
     */
    taskList: Array<RunTaskGroup>;
    /**
     * 
     * @type {StageProgress}
     * @memberof RunDto
     */
    stages: StageProgress | null;
    /**
     * The run's goals as the goals tool and the user left them, open and closed
     * @type {Array<RunGoal>}
     * @memberof RunDto
     */
    goals: Array<RunGoal>;
    /**
     * 
     * @type {ThreadOutcome}
     * @memberof RunDto
     */
    outcome: ThreadOutcome | null;
    /**
     * 
     * @type {UserFlag}
     * @memberof RunDto
     */
    flag: UserFlag | null;
    /**
     * Whether geniro sends this thread its pull requests' failed checks and conflicts
     * @type {RunPullRequestFix}
     * @memberof RunDto
     */
    pullRequestFix: RunPullRequestFix;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    workedMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    toolCalls: number | null;
    /**
     * 
     * @type {string}
     * @memberof RunDto
     */
    promptCacheExpiresAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof RunDto
     */
    promptCacheTtlMs: number | null;
    /**
     * 
     * @type {PromptCacheTtlReason}
     * @memberof RunDto
     */
    promptCacheTtlReason: PromptCacheTtlReason | null;
}


/**
 * @export
 */
export const RunDtoHoldingUnitEnum = {
    Subagent: 'subagent',
    Command: 'command'
} as const;
export type RunDtoHoldingUnitEnum = typeof RunDtoHoldingUnitEnum[keyof typeof RunDtoHoldingUnitEnum];

/**
 * @export
 */
export const RunDtoTeamOriginEnum = {
    Chat: 'chat',
    Agent: 'agent'
} as const;
export type RunDtoTeamOriginEnum = typeof RunDtoTeamOriginEnum[keyof typeof RunDtoTeamOriginEnum];

/**
 * @export
 */
export const RunDtoFromMacEnum = {
    True: true
} as const;
export type RunDtoFromMacEnum = typeof RunDtoFromMacEnum[keyof typeof RunDtoFromMacEnum];

/**
 * @export
 */
export const RunDtoAnalysisPurposeEnum = {
    Review: 'review',
    Lessons: 'lessons',
    LessonsCheck: 'lessons_check',
    System: 'system'
} as const;
export type RunDtoAnalysisPurposeEnum = typeof RunDtoAnalysisPurposeEnum[keyof typeof RunDtoAnalysisPurposeEnum];

/**
 * 
 * @export
 * @interface RunDtoJoinedAgentsInner
 */
export interface RunDtoJoinedAgentsInner {
    /**
     * 
     * @type {string}
     * @memberof RunDtoJoinedAgentsInner
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof RunDtoJoinedAgentsInner
     */
    agentId: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof RunDtoJoinedAgentsInner
     */
    callable: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunDtoJoinedAgentsInner
     */
    by: RunDtoJoinedAgentsInnerByEnum;
}


/**
 * @export
 */
export const RunDtoJoinedAgentsInnerByEnum = {
    Agent: 'agent',
    User: 'user'
} as const;
export type RunDtoJoinedAgentsInnerByEnum = typeof RunDtoJoinedAgentsInnerByEnum[keyof typeof RunDtoJoinedAgentsInnerByEnum];

/**
 * 
 * @export
 * @interface RunDtoPendingAgentCallsInner
 */
export interface RunDtoPendingAgentCallsInner {
    /**
     * 
     * @type {string}
     * @memberof RunDtoPendingAgentCallsInner
     */
    callId: string;
    /**
     * 
     * @type {string}
     * @memberof RunDtoPendingAgentCallsInner
     */
    launchId: string;
    /**
     * 
     * @type {string}
     * @memberof RunDtoPendingAgentCallsInner
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunDtoPendingAgentCallsInner
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof RunDtoPendingAgentCallsInner
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof RunDtoPendingAgentCallsInner
     */
    waitsFor: string | null;
    /**
     * 
     * @type {AgentStartHold}
     * @memberof RunDtoPendingAgentCallsInner
     */
    hold: AgentStartHold | null;
}
/**
 * 
 * @export
 * @interface RunGoal
 */
export interface RunGoal {
    /**
     * The goal within its run: g1, g2, …
     * @type {string}
     * @memberof RunGoal
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunGoal
     */
    text: string;
    /**
     * Who the goal came from: the user, or the agent working the task
     * @type {GoalSource}
     * @memberof RunGoal
     */
    source: GoalSource;
    /**
     * 
     * @type {GoalStatus}
     * @memberof RunGoal
     */
    status: GoalStatus;
    /**
     * 
     * @type {string}
     * @memberof RunGoal
     */
    evidence: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunGoal
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunGoal
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof RunGoal
     */
    closedAt: string | null;
    /**
     * The user added or reworded it in the app
     * @type {boolean}
     * @memberof RunGoal
     */
    byUser?: RunGoalByUserEnum;
    /**
     * Absent while it is open and on a goal closed before this was kept
     * @type {GoalClosedBy}
     * @memberof RunGoal
     */
    closedBy?: GoalClosedBy;
    /**
     * 
     * @type {GoalPendingChange}
     * @memberof RunGoal
     */
    pendingChange?: GoalPendingChange;
    /**
     * 
     * @type {RunGoalCheck}
     * @memberof RunGoal
     */
    check?: RunGoalCheck;
    /**
     * Its check did not hold at the end of the chat's last turn, so the goals say no outcome
     * @type {boolean}
     * @memberof RunGoal
     */
    unprovenAtTurnEnd?: RunGoalUnprovenAtTurnEndEnum;
}


/**
 * @export
 */
export const RunGoalByUserEnum = {
    True: true
} as const;
export type RunGoalByUserEnum = typeof RunGoalByUserEnum[keyof typeof RunGoalByUserEnum];

/**
 * @export
 */
export const RunGoalUnprovenAtTurnEndEnum = {
    True: true
} as const;
export type RunGoalUnprovenAtTurnEndEnum = typeof RunGoalUnprovenAtTurnEndEnum[keyof typeof RunGoalUnprovenAtTurnEndEnum];

/**
 * 
 * @export
 * @interface RunGoalCheck
 */
export interface RunGoalCheck {
    /**
     * Absent is a command. Of any other kind only the user proves the goal, and command is empty
     * @type {GoalCheckKind}
     * @memberof RunGoalCheck
     */
    kind?: GoalCheckKind;
    /**
     * What the agent put before the user; absent on a command and until it did
     * @type {GoalShown}
     * @memberof RunGoalCheck
     */
    shown?: GoalShown;
    /**
     * 
     * @type {string}
     * @memberof RunGoalCheck
     */
    command: string;
    /**
     * The absolute folder the command runs in
     * @type {string}
     * @memberof RunGoalCheck
     */
    folder: string;
    /**
     * 
     * @type {number}
     * @memberof RunGoalCheck
     */
    timeoutMinutes: number;
    /**
     * 
     * @type {string}
     * @memberof RunGoalCheck
     */
    setBy: RunGoalCheckSetByEnum;
    /**
     * 
     * @type {string}
     * @memberof RunGoalCheck
     */
    setByMember: string | null;
    /**
     * This exact command may run in this exact folder
     * @type {boolean}
     * @memberof RunGoalCheck
     */
    approved: boolean;
    /**
     * 
     * @type {GoalCheckActivity}
     * @memberof RunGoalCheck
     */
    activity: GoalCheckActivity;
    /**
     * 
     * @type {string}
     * @memberof RunGoalCheck
     */
    approvalRequestId: string | null;
    /**
     * The last run that finished
     * @type {GoalCheckResult}
     * @memberof RunGoalCheck
     */
    result: GoalCheckResult;
    /**
     * 
     * @type {GoalCheckAttempt}
     * @memberof RunGoalCheck
     */
    lastAttempt: GoalCheckAttempt | null;
    /**
     * 
     * @type {number}
     * @memberof RunGoalCheck
     */
    exitCode: number | null;
    /**
     * 
     * @type {string}
     * @memberof RunGoalCheck
     */
    startedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunGoalCheck
     */
    finishedAt: string | null;
    /**
     * Files written while the last run went on, five at most
     * @type {Array<string>}
     * @memberof RunGoalCheck
     */
    touched: Array<string>;
    /**
     * 
     * @type {GoalCheckStamp}
     * @memberof RunGoalCheck
     */
    stamp: GoalCheckStamp | null;
    /**
     * 
     * @type {CodeStampNote}
     * @memberof RunGoalCheck
     */
    stampNote: CodeStampNote | null;
    /**
     * 
     * @type {GoalCheckProof}
     * @memberof RunGoalCheck
     */
    proof: GoalCheckProof;
    /**
     * 
     * @type {boolean}
     * @memberof RunGoalCheck
     */
    neverStale: boolean;
    /**
     * The goal counts as proven by this check, or by the user
     * @type {boolean}
     * @memberof RunGoalCheck
     */
    proven: boolean;
}


/**
 * @export
 */
export const RunGoalCheckSetByEnum = {
    User: 'user',
    Agent: 'agent'
} as const;
export type RunGoalCheckSetByEnum = typeof RunGoalCheckSetByEnum[keyof typeof RunGoalCheckSetByEnum];

/**
 * 
 * @export
 * @interface RunGoalCheckOutputDto
 */
export interface RunGoalCheckOutputDto {
    /**
     * The end of what the last run printed
     * @type {string}
     * @memberof RunGoalCheckOutputDto
     */
    output: string;
    /**
     * 
     * @type {boolean}
     * @memberof RunGoalCheckOutputDto
     */
    truncated: boolean;
}
/**
 * 
 * @export
 * @interface RunGoalCheckRunDto
 */
export interface RunGoalCheckRunDto {
    /**
     * As the screen showed it; another one now is refused
     * @type {string}
     * @memberof RunGoalCheckRunDto
     */
    command: string;
    /**
     * As the screen showed it
     * @type {string}
     * @memberof RunGoalCheckRunDto
     */
    folder: string;
}
/**
 * 
 * @export
 * @interface RunGoalsDto
 */
export interface RunGoalsDto {
    /**
     * 
     * @type {Array<RunGoal>}
     * @memberof RunGoalsDto
     */
    goals: Array<RunGoal>;
}

/**
 * 
 * @export
 */
export const RunGroupColor = {
    Blue: 'blue',
    Purple: 'purple',
    Green: 'green',
    Orange: 'orange',
    Pink: 'pink',
    Indigo: 'indigo',
    Teal: 'teal',
    Red: 'red'
} as const;
export type RunGroupColor = typeof RunGroupColor[keyof typeof RunGroupColor];

/**
 * 
 * @export
 * @interface RunGroupDeletedDto
 */
export interface RunGroupDeletedDto {
    /**
     * True when the group row was removed
     * @type {boolean}
     * @memberof RunGroupDeletedDto
     */
    deleted: boolean;
    /**
     * How many runs moved out of the group — they are kept, never deleted with it
     * @type {number}
     * @memberof RunGroupDeletedDto
     */
    released: number;
}
/**
 * 
 * @export
 * @interface RunGroupDto
 */
export interface RunGroupDto {
    /**
     * 
     * @type {string}
     * @memberof RunGroupDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunGroupDto
     */
    name: string;
    /**
     * 
     * @type {RunGroupColor}
     * @memberof RunGroupDto
     */
    color: RunGroupColor;
    /**
     * Sidebar order, ascending and contiguous from 0
     * @type {number}
     * @memberof RunGroupDto
     */
    position: number;
    /**
     * 
     * @type {boolean}
     * @memberof RunGroupDto
     */
    collapsed: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunGroupDto
     */
    autoCwd: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunGroupDto
     */
    autoTeamId: string | null;
}


/**
 * 
 * @export
 * @interface RunGroupReleaseDto
 */
export interface RunGroupReleaseDto {
    /**
     * Chats and team runs filed under the group
     * @type {number}
     * @memberof RunGroupReleaseDto
     */
    runs: number;
}
/**
 * 
 * @export
 * @interface RunMachine
 */
export interface RunMachine {
    /**
     * 
     * @type {string}
     * @memberof RunMachine
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunMachine
     */
    name: string;
    /**
     * When the machine last said how this chat stands
     * @type {string}
     * @memberof RunMachine
     */
    heardAt: string;
    /**
     * The chat was deleted there; this copy can only be read
     * @type {boolean}
     * @memberof RunMachine
     */
    gone: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunMachine
     */
    folder: string | null;
    /**
     * 
     * @type {BroughtCode}
     * @memberof RunMachine
     */
    brought: BroughtCode | null;
    /**
     * A stop there cut it off, and it waits for the user’s choice
     * @type {boolean}
     * @memberof RunMachine
     */
    held?: boolean;
}
/**
 * 
 * @export
 * @interface RunMonitor
 */
export interface RunMonitor {
    /**
     * the id the agent knows it by, e.g. `m1`
     * @type {string}
     * @memberof RunMonitor
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunMonitor
     */
    description: string;
    /**
     * 
     * @type {string}
     * @memberof RunMonitor
     */
    startedAt: string;
    /**
     * when its timeout stops it, ISO-8601
     * @type {string}
     * @memberof RunMonitor
     */
    endsAt: string;
    /**
     * 
     * @type {number}
     * @memberof RunMonitor
     */
    pid: number | null;
    /**
     * the shell first, then its group depth-first
     * @type {Array<RunProcess>}
     * @memberof RunMonitor
     */
    processes: Array<RunProcess>;
    /**
     * 
     * @type {number}
     * @memberof RunMonitor
     */
    cpuPercent: number;
    /**
     * 
     * @type {number}
     * @memberof RunMonitor
     */
    rssBytes: number;
    /**
     * `description` again, never the command: a page left open since before an update still reads this field
     * @type {string}
     * @memberof RunMonitor
     */
    command?: string;
}
/**
 * 
 * @export
 * @interface RunNotesDto
 */
export interface RunNotesDto {
    /**
     * 
     * @type {boolean}
     * @memberof RunNotesDto
     */
    saved: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunNotesDto
     */
    notes: string | null;
}

/**
 * 
 * @export
 */
export const RunOutcomeAcceptance = {
    Accepted: 'accepted',
    ChangesRequested: 'changes_requested',
    NotYet: 'not_yet',
    NotNeeded: 'not_needed'
} as const;
export type RunOutcomeAcceptance = typeof RunOutcomeAcceptance[keyof typeof RunOutcomeAcceptance];

/**
 * 
 * @export
 * @interface RunOutcomeEntry
 */
export interface RunOutcomeEntry {
    /**
     * 
     * @type {number}
     * @memberof RunOutcomeEntry
     */
    seq: number;
    /**
     * when the row was written (ISO)
     * @type {string}
     * @memberof RunOutcomeEntry
     */
    at: string;
    /**
     * 
     * @type {boolean}
     * @memberof RunOutcomeEntry
     */
    draft: boolean;
    /**
     * 
     * @type {number}
     * @memberof RunOutcomeEntry
     */
    reviewRounds: number | null;
    /**
     * 
     * @type {RunOutcomeAcceptance}
     * @memberof RunOutcomeEntry
     */
    acceptance: RunOutcomeAcceptance;
    /**
     * questions put to the user on the run before this outcome
     * @type {number}
     * @memberof RunOutcomeEntry
     */
    questionsAsked: number;
    /**
     * 
     * @type {string}
     * @memberof RunOutcomeEntry
     */
    summary: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunOutcomeEntry
     */
    nodeId: string;
}


/**
 * 
 * @export
 * @interface RunOutcomesDto
 */
export interface RunOutcomesDto {
    /**
     * 
     * @type {Array<RunPullRequestOutcomes>}
     * @memberof RunOutcomesDto
     */
    pullRequests: Array<RunPullRequestOutcomes>;
}
/**
 * 
 * @export
 * @interface RunProcess
 */
export interface RunProcess {
    /**
     * 
     * @type {number}
     * @memberof RunProcess
     */
    pid: number;
    /**
     * 
     * @type {number}
     * @memberof RunProcess
     */
    ppid: number;
    /**
     * levels below the CLI — 0 is the CLI itself
     * @type {number}
     * @memberof RunProcess
     */
    depth: number;
    /**
     * 
     * @type {string}
     * @memberof RunProcess
     */
    link: RunProcessLinkEnum;
    /**
     * what the process IS: the executable's basename, or the script an interpreter runs (`claude`, not `node`)
     * @type {string}
     * @memberof RunProcess
     */
    name: string;
    /**
     * the OS's own decayed CPU figure for this process, as `ps` reports it — percent of ONE core, so it can exceed 100
     * @type {number}
     * @memberof RunProcess
     */
    cpuPercent: number;
    /**
     * resident memory
     * @type {number}
     * @memberof RunProcess
     */
    rssBytes: number;
    /**
     * 
     * @type {number}
     * @memberof RunProcess
     */
    elapsedSeconds: number | null;
    /**
     * `name` again, never the command line: a page left open since before an update still reads this field
     * @type {string}
     * @memberof RunProcess
     */
    args?: string;
}


/**
 * @export
 */
export const RunProcessLinkEnum = {
    Root: 'root',
    Child: 'child',
    Group: 'group'
} as const;
export type RunProcessLinkEnum = typeof RunProcessLinkEnum[keyof typeof RunProcessLinkEnum];

/**
 * 
 * @export
 * @interface RunProcessPlace
 */
export interface RunProcessPlace {
    /**
     * 
     * @type {number}
     * @memberof RunProcessPlace
     */
    pid: number;
    /**
     * 
     * @type {string}
     * @memberof RunProcessPlace
     */
    folder: string | null;
    /**
     * the TCP ports it listens on
     * @type {Array<number>}
     * @memberof RunProcessPlace
     */
    ports: Array<number>;
}
/**
 * 
 * @export
 * @interface RunProcessTree
 */
export interface RunProcessTree {
    /**
     * 
     * @type {string}
     * @memberof RunProcessTree
     */
    sessionKey: string;
    /**
     * 
     * @type {string}
     * @memberof RunProcessTree
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunProcessTree
     */
    conversationId: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof RunProcessTree
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof RunProcessTree
     */
    cwd: string;
    /**
     * 
     * @type {number}
     * @memberof RunProcessTree
     */
    rootPid: number;
    /**
     * the CLI first, then its tree depth-first
     * @type {Array<RunProcess>}
     * @memberof RunProcessTree
     */
    processes: Array<RunProcess>;
    /**
     * 
     * @type {number}
     * @memberof RunProcessTree
     */
    cpuPercent: number;
    /**
     * 
     * @type {number}
     * @memberof RunProcessTree
     */
    rssBytes: number;
}


/**
 * 
 * @export
 * @interface RunProcessesDto
 */
export interface RunProcessesDto {
    /**
     * when the process table was read, ISO-8601
     * @type {string}
     * @memberof RunProcessesDto
     */
    sampledAt: string;
    /**
     * 
     * @type {Array<RunProcessTree>}
     * @memberof RunProcessesDto
     */
    trees: Array<RunProcessTree>;
    /**
     * what the run's agents left running with no CLI of theirs above it — a `nohup` dev server, a watcher, a browser — found by the run's tag; each top process is `root`, depth-first under it. The same set archiving or deleting the run stops
     * @type {Array<RunProcess>}
     * @memberof RunProcessesDto
     */
    detached: Array<RunProcess>;
    /**
     * the run's agents' `monitor` commands, each with its process group — never listed again under `detached`
     * @type {Array<RunMonitor>}
     * @memberof RunProcessesDto
     */
    monitors: Array<RunMonitor>;
    /**
     * what archiving the run does to `detached`: `ended` stops them all; `kept` leaves them running, since more matched than one run can own; `unread` means they could not be read, so `detached` may miss some
     * @type {string}
     * @memberof RunProcessesDto
     */
    onArchive: RunProcessesDtoOnArchiveEnum;
    /**
     * where each process listed runs; a process that could not be read is left out
     * @type {Array<RunProcessPlace>}
     * @memberof RunProcessesDto
     */
    places: Array<RunProcessPlace>;
    /**
     * 
     * @type {Array<RunCommandProcesses>}
     * @memberof RunProcessesDto
     */
    commands: Array<RunCommandProcesses> | null;
    /**
     * every process listed, the trees, `detached` and `monitors` together
     * @type {number}
     * @memberof RunProcessesDto
     */
    processes: number;
    /**
     * 
     * @type {number}
     * @memberof RunProcessesDto
     */
    cpuPercent: number;
    /**
     * 
     * @type {number}
     * @memberof RunProcessesDto
     */
    rssBytes: number;
    /**
     * 
     * @type {string}
     * @memberof RunProcessesDto
     */
    unavailableReason: string | null;
}


/**
 * @export
 */
export const RunProcessesDtoOnArchiveEnum = {
    Ended: 'ended',
    Kept: 'kept',
    Unread: 'unread'
} as const;
export type RunProcessesDtoOnArchiveEnum = typeof RunProcessesDtoOnArchiveEnum[keyof typeof RunProcessesDtoOnArchiveEnum];

/**
 * 
 * @export
 * @interface RunProjectRef
 */
export interface RunProjectRef {
    /**
     * 
     * @type {string}
     * @memberof RunProjectRef
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunProjectRef
     */
    name: string;
}
/**
 * 
 * @export
 * @interface RunPullRequest
 */
export interface RunPullRequest {
    /**
     * GitLab: the namespace, the path minus its last segment
     * @type {string}
     * @memberof RunPullRequest
     */
    owner: string;
    /**
     * GitLab: the project, the last segment of the path
     * @type {string}
     * @memberof RunPullRequest
     */
    repo: string;
    /**
     * 
     * @type {number}
     * @memberof RunPullRequest
     */
    number: number;
    /**
     * 
     * @type {string}
     * @memberof RunPullRequest
     */
    url: string;
    /**
     * 
     * @type {number}
     * @memberof RunPullRequest
     */
    seq: number;
    /**
     * Set on a GitLab merge request; absent means GitHub
     * @type {string}
     * @memberof RunPullRequest
     */
    kind?: RunPullRequestKindEnum;
    /**
     * The GitLab host, with its port
     * @type {string}
     * @memberof RunPullRequest
     */
    host?: string;
    /**
     * The GitLab project path, every group included
     * @type {string}
     * @memberof RunPullRequest
     */
    path?: string;
}


/**
 * @export
 */
export const RunPullRequestKindEnum = {
    Github: 'github',
    Gitlab: 'gitlab'
} as const;
export type RunPullRequestKindEnum = typeof RunPullRequestKindEnum[keyof typeof RunPullRequestKindEnum];

/**
 * 
 * @export
 * @interface RunPullRequestFix
 */
export interface RunPullRequestFix {
    /**
     * 
     * @type {boolean}
     * @memberof RunPullRequestFix
     */
    on: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunPullRequestFix
     */
    from: RunPullRequestFixFromEnum;
}


/**
 * @export
 */
export const RunPullRequestFixFromEnum = {
    Chat: 'chat',
    App: 'app'
} as const;
export type RunPullRequestFixFromEnum = typeof RunPullRequestFixFromEnum[keyof typeof RunPullRequestFixFromEnum];

/**
 * 
 * @export
 * @interface RunPullRequestFixAnswerDto
 */
export interface RunPullRequestFixAnswerDto {
    /**
     * 
     * @type {Array<PullRequestFollowView>}
     * @memberof RunPullRequestFixAnswerDto
     */
    follows: Array<PullRequestFollowView>;
    /**
     * 
     * @type {RunPullRequestFix}
     * @memberof RunPullRequestFixAnswerDto
     */
    fix: RunPullRequestFix;
}
/**
 * 
 * @export
 * @interface RunPullRequestFollowsDto
 */
export interface RunPullRequestFollowsDto {
    /**
     * 
     * @type {Array<PullRequestFollowView>}
     * @memberof RunPullRequestFollowsDto
     */
    follows: Array<PullRequestFollowView>;
}
/**
 * 
 * @export
 * @interface RunPullRequestOutcomes
 */
export interface RunPullRequestOutcomes {
    /**
     * 
     * @type {string}
     * @memberof RunPullRequestOutcomes
     */
    owner: string;
    /**
     * 
     * @type {string}
     * @memberof RunPullRequestOutcomes
     */
    repo: string;
    /**
     * 
     * @type {number}
     * @memberof RunPullRequestOutcomes
     */
    number: number;
    /**
     * as the newest outcome names it
     * @type {string}
     * @memberof RunPullRequestOutcomes
     */
    url: string;
    /**
     * times it went to changes_requested
     * @type {number}
     * @memberof RunPullRequestOutcomes
     */
    changesRequestedRounds: number;
    /**
     * 
     * @type {number}
     * @memberof RunPullRequestOutcomes
     */
    msToAccepted: number | null;
    /**
     * newest first
     * @type {Array<RunOutcomeEntry>}
     * @memberof RunPullRequestOutcomes
     */
    outcomes: Array<RunOutcomeEntry>;
}
/**
 * 
 * @export
 * @interface RunReadDto
 */
export interface RunReadDto {
    /**
     * 
     * @type {string}
     * @memberof RunReadDto
     */
    runId: string;
    /**
     * 
     * @type {number}
     * @memberof RunReadDto
     */
    lastReadRootSeq: number | null;
}
/**
 * 
 * @export
 * @interface RunResetWake
 */
export interface RunResetWake {
    /**
     * 
     * @type {number}
     * @memberof RunResetWake
     */
    instant: number;
    /**
     * 
     * @type {number}
     * @memberof RunResetWake
     */
    continuesAt: number;
    /**
     * 
     * @type {string}
     * @memberof RunResetWake
     */
    resetsAt: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof RunResetWake
     */
    callIds: Array<string>;
    /**
     * 
     * @type {Array<RunResetWakeMembersInner>}
     * @memberof RunResetWake
     */
    members: Array<RunResetWakeMembersInner>;
}
/**
 * 
 * @export
 * @interface RunResetWakeMembersInner
 */
export interface RunResetWakeMembersInner {
    /**
     * 
     * @type {string}
     * @memberof RunResetWakeMembersInner
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof RunResetWakeMembersInner
     */
    name: string;
}
/**
 * 
 * @export
 * @interface RunSeenDto
 */
export interface RunSeenDto {
    /**
     * 
     * @type {string}
     * @memberof RunSeenDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof RunSeenDto
     */
    attentionAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunSeenDto
     */
    seenAt: string;
}
/**
 * 
 * @export
 * @interface RunStateDto
 */
export interface RunStateDto {
    /**
     * the approval and question cards still waiting for an answer, oldest first
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof RunStateDto
     */
    openRequests: Array<ChatHistoryDtoItemsInner>;
    /**
     * every call, in start order
     * @type {Array<RunCallState>}
     * @memberof RunStateDto
     */
    calls: Array<RunCallState>;
    /**
     * every delegate, in launch order
     * @type {Array<RunDelegateState>}
     * @memberof RunStateDto
     */
    delegates: Array<RunDelegateState>;
    /**
     * each dynamic workflow's launching call and reply, and its first and newest announcement
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof RunStateDto
     */
    workflowRows: Array<ChatHistoryDtoItemsInner>;
    /**
     * every artifact-tool call and its reply
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof RunStateDto
     */
    artifactRows: Array<ChatHistoryDtoItemsInner>;
    /**
     * every DETACHED command still running
     * @type {Array<OpenShell>}
     * @memberof RunStateDto
     */
    shells: Array<OpenShell>;
    /**
     * every conversation's monitors still running, in start order
     * @type {Array<OpenMonitor>}
     * @memberof RunStateDto
     */
    monitors: Array<OpenMonitor>;
    /**
     * the monitors the user stopped that their agents have not been told about yet
     * @type {Array<OwedMonitorStop>}
     * @memberof RunStateDto
     */
    stoppedMonitors: Array<OwedMonitorStop>;
    /**
     * the buttons agents published that can still be pressed, newest first
     * @type {Array<LiveAction>}
     * @memberof RunStateDto
     */
    actions: Array<LiveAction>;
    /**
     * every card agents drew with show_ui, in the order they were placed, with each one's newest version
     * @type {Array<SurfaceIndexEntry>}
     * @memberof RunStateDto
     */
    surfaces: Array<SurfaceIndexEntry>;
    /**
     * the unanswered tool calls of every conversation's open turn — the commands running in the foreground, whatever page a client holds
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof RunStateDto
     */
    openToolCalls: Array<ChatHistoryDtoItemsInner>;
    /**
     * the cards still waiting on the user, in seq order: the run's newest recommendations card when no Apply names it, each lessons card with a lesson no outcome names yet, and the outcome rows already written for those lessons cards
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof RunStateDto
     */
    waitingCards: Array<ChatHistoryDtoItemsInner>;
    /**
     * the run's newest seq when this was read: what it says ended, ended — for anything that started at or before it
     * @type {number}
     * @memberof RunStateDto
     */
    throughSeq: number;
    /**
     * 
     * @type {string}
     * @memberof RunStateDto
     */
    turnStartedAt: string | null;
    /**
     * a 1:1 chat's open turn: how long the holds that have ended kept it waiting on background work it launched
     * @type {number}
     * @memberof RunStateDto
     */
    turnHeldMs: number;
    /**
     * 
     * @type {string}
     * @memberof RunStateDto
     */
    turnHeldSince: string | null;
    /**
     * a 1:1 chat's open turn: how long the approval and question cards it raised kept it waiting on the user until they were answered
     * @type {number}
     * @memberof RunStateDto
     */
    turnCardHeldMs: number;
}

/**
 * 
 * @export
 */
export const RunStatus = {
    Pending: 'pending',
    Running: 'running',
    Completed: 'completed',
    Failed: 'failed',
    Cancelled: 'cancelled'
} as const;
export type RunStatus = typeof RunStatus[keyof typeof RunStatus];

/**
 * 
 * @export
 * @interface RunTaskGroup
 */
export interface RunTaskGroup {
    /**
     * 
     * @type {string}
     * @memberof RunTaskGroup
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunTaskGroup
     */
    callId: string | null;
    /**
     * 
     * @type {Array<RunTaskRow>}
     * @memberof RunTaskGroup
     */
    tasks: Array<RunTaskRow>;
    /**
     * 
     * @type {boolean}
     * @memberof RunTaskGroup
     */
    snapshot: boolean;
}
/**
 * 
 * @export
 * @interface RunTaskRow
 */
export interface RunTaskRow {
    /**
     * 
     * @type {string}
     * @memberof RunTaskRow
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof RunTaskRow
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunTaskRow
     */
    status: RunTaskRowStatusEnum | null;
    /**
     * 
     * @type {string}
     * @memberof RunTaskRow
     */
    activeForm: string | null;
}


/**
 * @export
 */
export const RunTaskRowStatusEnum = {
    Pending: 'pending',
    InProgress: 'in_progress',
    Completed: 'completed'
} as const;
export type RunTaskRowStatusEnum = typeof RunTaskRowStatusEnum[keyof typeof RunTaskRowStatusEnum];

/**
 * 
 * @export
 * @interface RunTeamDto
 */
export interface RunTeamDto {
    /**
     * 
     * @type {string}
     * @memberof RunTeamDto
     */
    runId?: string;
    /**
     * 
     * @type {string}
     * @memberof RunTeamDto
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof RunTeamDto
     */
    prompt: string;
    /**
     * 
     * @type {Array<SendMessageDtoImagesInner>}
     * @memberof RunTeamDto
     */
    images?: Array<SendMessageDtoImagesInner>;
    /**
     * 
     * @type {string}
     * @memberof RunTeamDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof RunTeamDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof RunTeamDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * 
     * @type {string}
     * @memberof RunTeamDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof RunTeamDto
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunTeamDto
     */
    projectId?: string | null;
    /**
     * `machine:<id>`: a machine of Settings → Machines. Absent: this Mac
     * @type {string}
     * @memberof RunTeamDto
     */
    location?: string | null;
}
/**
 * 
 * @export
 * @interface RunTeamNotesDto
 */
export interface RunTeamNotesDto {
    /**
     * 
     * @type {Array<TeamNote>}
     * @memberof RunTeamNotesDto
     */
    notes: Array<TeamNote>;
    /**
     * where things are now, the newest pointer first
     * @type {Array<TeamNotesSheetLine>}
     * @memberof RunTeamNotesDto
     */
    sheet: Array<TeamNotesSheetLine>;
}
/**
 * 
 * @export
 * @interface RunTeamSnapshotDto
 */
export interface RunTeamSnapshotDto {
    /**
     * 
     * @type {Team}
     * @memberof RunTeamSnapshotDto
     */
    team: Team;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof RunTeamSnapshotDto
     */
    profileNames: { [key: string]: string; };
    /**
     * Whether the approval mode of the agent leading it can be changed: a chat’s can, unless a board card started it, whose agent always works in auto
     * @type {boolean}
     * @memberof RunTeamSnapshotDto
     */
    leadTakesApproval: boolean;
}
/**
 * 
 * @export
 * @interface RunWaterfallCall
 */
export interface RunWaterfallCall {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCall
     */
    callId: string;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCall
     */
    parentCallId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCall
     */
    callerMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCall
     */
    calleeMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCall
     */
    mode: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCall
     */
    status: string | null;
    /**
     * dispatched and not yet answered while the run is still working — drawn up to the run's last row
     * @type {boolean}
     * @memberof RunWaterfallCall
     */
    running: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCall
     */
    startedAt: string;
    /**
     * the `call_started` row that opened the call
     * @type {number}
     * @memberof RunWaterfallCall
     */
    seq: number;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallCall
     */
    durationMs: number;
}
/**
 * 
 * @export
 * @interface RunWaterfallCriticalSegment
 */
export interface RunWaterfallCriticalSegment {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCriticalSegment
     */
    kind: RunWaterfallCriticalSegmentKindEnum;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCriticalSegment
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallCriticalSegment
     */
    startedAt: string;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallCriticalSegment
     */
    durationMs: number;
}


/**
 * @export
 */
export const RunWaterfallCriticalSegmentKindEnum = {
    Work: 'work',
    WaitingOnUser: 'waiting_on_user',
    Idle: 'idle'
} as const;
export type RunWaterfallCriticalSegmentKindEnum = typeof RunWaterfallCriticalSegmentKindEnum[keyof typeof RunWaterfallCriticalSegmentKindEnum];

/**
 * 
 * @export
 * @interface RunWaterfallDelegate
 */
export interface RunWaterfallDelegate {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallDelegate
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallDelegate
     */
    startedAt: string;
    /**
     * the `subagent_info` row that launched the sub-agent
     * @type {number}
     * @memberof RunWaterfallDelegate
     */
    seq: number;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallDelegate
     */
    durationMs: number;
}
/**
 * 
 * @export
 * @interface RunWaterfallDto
 */
export interface RunWaterfallDto {
    /**
     * first event of the run, ISO-8601
     * @type {string}
     * @memberof RunWaterfallDto
     */
    from: string;
    /**
     * last event of the run, ISO-8601
     * @type {string}
     * @memberof RunWaterfallDto
     */
    to: string;
    /**
     * 
     * @type {Array<RunWaterfallLane>}
     * @memberof RunWaterfallDto
     */
    lanes: Array<RunWaterfallLane>;
    /**
     * which tools each lane called, and how often; busiest first
     * @type {Array<RunWaterfallToolUse>}
     * @memberof RunWaterfallDto
     */
    toolUse: Array<RunWaterfallToolUse>;
    /**
     * 
     * @type {Array<RunWaterfallTurn>}
     * @memberof RunWaterfallDto
     */
    turns: Array<RunWaterfallTurn>;
    /**
     * 
     * @type {Array<RunWaterfallCall>}
     * @memberof RunWaterfallDto
     */
    calls: Array<RunWaterfallCall>;
    /**
     * 
     * @type {Array<RunWaterfallWait>}
     * @memberof RunWaterfallDto
     */
    waits: Array<RunWaterfallWait>;
    /**
     * 
     * @type {Array<RunWaterfallDelegate>}
     * @memberof RunWaterfallDto
     */
    delegates: Array<RunWaterfallDelegate>;
    /**
     * the stretches that set the wall clock, in order — folded over every span, before any list here is capped
     * @type {Array<RunWaterfallCriticalSegment>}
     * @memberof RunWaterfallDto
     */
    criticalPath: Array<RunWaterfallCriticalSegment>;
    /**
     * 
     * @type {ChatTotals}
     * @memberof RunWaterfallDto
     */
    totals: ChatTotals;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallDto
     */
    waitedOnUserMs: number | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallDto
     */
    partialReason: string | null;
}
/**
 * 
 * @export
 * @interface RunWaterfallHold
 */
export interface RunWaterfallHold {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallHold
     */
    startedAt: string;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallHold
     */
    durationMs: number;
}
/**
 * 
 * @export
 * @interface RunWaterfallLane
 */
export interface RunWaterfallLane {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallLane
     */
    memberId: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof RunWaterfallLane
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallLane
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallLane
     */
    estimatedCostUsd: number | null;
    /**
     * how many turns this lane TOOK — the larger of its `turn_complete` rows and the status rows recording a turn opening, never the spans the card can draw. Each of the three is short in a different case: a CLI reporting no timing draws no span, a cancelled turn writes no completion, and a chat writes no status row at all
     * @type {number}
     * @memberof RunWaterfallLane
     */
    turns: number;
    /**
     * the lane agent's OWN tool calls
     * @type {number}
     * @memberof RunWaterfallLane
     */
    toolCalls: number;
    /**
     * tool calls the lane agent's CLI sub-agents made (rows carrying `parentToolUseId`), filed under the agent that launched them
     * @type {number}
     * @memberof RunWaterfallLane
     */
    delegateToolCalls: number;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallLane
     */
    workedMs: number | null;
}


/**
 * 
 * @export
 * @interface RunWaterfallModelCost
 */
export interface RunWaterfallModelCost {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallModelCost
     */
    model: string;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallModelCost
     */
    costUsd: number;
}
/**
 * 
 * @export
 * @interface RunWaterfallToolUse
 */
export interface RunWaterfallToolUse {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallToolUse
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallToolUse
     */
    name: string;
    /**
     * the lane agent's OWN calls of this tool
     * @type {number}
     * @memberof RunWaterfallToolUse
     */
    calls: number;
    /**
     * its CLI sub-agents' calls of this tool
     * @type {number}
     * @memberof RunWaterfallToolUse
     */
    delegateCalls: number;
}
/**
 * 
 * @export
 * @interface RunWaterfallTurn
 */
export interface RunWaterfallTurn {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallTurn
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallTurn
     */
    callId: string | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallTurn
     */
    startedAt: string;
    /**
     * the transcript row a reader is taken to for this turn — its first row on the lane, or the row that closed it when it wrote none
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    seq: number;
    /**
     * 'cli' is the agent's own reported duration; 'derived' is measured from the rows this lane wrote, for a CLI that reports no timing
     * @type {string}
     * @memberof RunWaterfallTurn
     */
    timingSource: RunWaterfallTurnTimingSourceEnum;
    /**
     * how the turn ended — 'running' is one still in progress at the run's last row, drawn up to it
     * @type {string}
     * @memberof RunWaterfallTurn
     */
    outcome: RunWaterfallTurnOutcomeEnum;
    /**
     * the lane agent's OWN tool calls inside the turn's span — its CLI sub-agents' are `delegateToolCalls`
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    toolCalls: number;
    /**
     * tool calls the lane agent's CLI sub-agents made inside the turn's span (rows carrying `parentToolUseId`)
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    delegateToolCalls: number;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    durationMs: number;
    /**
     * of durationMs, the time the agent worked: its span less the stretches in `holds`
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    workedMs: number;
    /**
     * the stretches of the turn's span an approval card of its own conversation was open — the turn held, waiting on the user
     * @type {Array<RunWaterfallHold>}
     * @memberof RunWaterfallTurn
     */
    holds: Array<RunWaterfallHold>;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    apiMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    ttftMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    timeToRequestMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    numTurns: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    estimatedCostUsd: number | null;
    /**
     * 
     * @type {Array<RunWaterfallModelCost>}
     * @memberof RunWaterfallTurn
     */
    modelCosts: Array<RunWaterfallModelCost> | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallTurn
     */
    model: string | null;
    /**
     * 
     * @type {RunWaterfallTurnMember}
     * @memberof RunWaterfallTurn
     */
    member: RunWaterfallTurnMember | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    inputTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    outputTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    cacheReadTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    cacheCreationTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    contextTokens: number | null;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallTurn
     */
    contextWindowTokens: number | null;
}


/**
 * @export
 */
export const RunWaterfallTurnTimingSourceEnum = {
    Cli: 'cli',
    Derived: 'derived'
} as const;
export type RunWaterfallTurnTimingSourceEnum = typeof RunWaterfallTurnTimingSourceEnum[keyof typeof RunWaterfallTurnTimingSourceEnum];

/**
 * @export
 */
export const RunWaterfallTurnOutcomeEnum = {
    Completed: 'completed',
    Running: 'running',
    Failed: 'failed',
    Cancelled: 'cancelled'
} as const;
export type RunWaterfallTurnOutcomeEnum = typeof RunWaterfallTurnOutcomeEnum[keyof typeof RunWaterfallTurnOutcomeEnum];

/**
 * 
 * @export
 * @interface RunWaterfallTurnMember
 */
export interface RunWaterfallTurnMember {
    /**
     * 
     * @type {AgentKind}
     * @memberof RunWaterfallTurnMember
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallTurnMember
     */
    model: string | null;
}


/**
 * 
 * @export
 * @interface RunWaterfallWait
 */
export interface RunWaterfallWait {
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallWait
     */
    memberId: string | null;
    /**
     * a question put to the user, as against a permission the CLI asked for
     * @type {boolean}
     * @memberof RunWaterfallWait
     */
    question: boolean;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallWait
     */
    toolName: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof RunWaterfallWait
     */
    allowed: boolean | null;
    /**
     * 
     * @type {string}
     * @memberof RunWaterfallWait
     */
    startedAt: string;
    /**
     * the `approval_request` row that raised the card
     * @type {number}
     * @memberof RunWaterfallWait
     */
    seq: number;
    /**
     * 
     * @type {number}
     * @memberof RunWaterfallWait
     */
    durationMs: number;
}

/**
 * 
 * @export
 */
export const RunWorkStatus = {
    Running: 'running',
    Completed: 'completed',
    Failed: 'failed',
    Cancelled: 'cancelled'
} as const;
export type RunWorkStatus = typeof RunWorkStatus[keyof typeof RunWorkStatus];

/**
 * 
 * @export
 * @interface SaidOfChatDto
 */
export interface SaidOfChatDto {
    /**
     * 
     * @type {any}
     * @memberof SaidOfChatDto
     */
    said: any | null;
}
/**
 * 
 * @export
 * @interface SaveArtifactAnswersDto
 */
export interface SaveArtifactAnswersDto {
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof SaveArtifactAnswersDto
     */
    changes: { [key: string]: any; };
}
/**
 * 
 * @export
 * @interface SaveLessonDto
 */
export interface SaveLessonDto {
    /**
     * 
     * @type {string}
     * @memberof SaveLessonDto
     */
    title?: string;
    /**
     * 
     * @type {string}
     * @memberof SaveLessonDto
     */
    rule?: string;
    /**
     * 
     * @type {LessonTarget}
     * @memberof SaveLessonDto
     */
    target?: LessonTarget;
    /**
     * 
     * @type {Array<string>}
     * @memberof SaveLessonDto
     */
    notDuplicateOf?: Array<string>;
}
/**
 * 
 * @export
 * @interface SaveSavedAgentDto
 */
export interface SaveSavedAgentDto {
    /**
     * Display name, and how other members address it
     * @type {string}
     * @memberof SaveSavedAgentDto
     */
    name?: string;
    /**
     * 
     * @type {string}
     * @memberof SaveSavedAgentDto
     */
    projectId?: string | null;
    /**
     * The whole agent, for one of its own
     * @type {SavedAgent}
     * @memberof SaveSavedAgentDto
     */
    agent?: SavedAgent;
    /**
     * 
     * @type {boolean}
     * @memberof SaveSavedAgentDto
     */
    callable?: boolean;
    /**
     * 
     * @type {string}
     * @memberof SaveSavedAgentDto
     */
    location?: string | null;
    /**
     * All of its own differences, for one based on another
     * @type {SavedAgentChanges}
     * @memberof SaveSavedAgentDto
     */
    changes?: SavedAgentChanges;
    /**
     * The hash it was read at; a newer file refuses AGENT_CHANGED
     * @type {string}
     * @memberof SaveSavedAgentDto
     */
    baseHash?: string;
}
/**
 * 
 * @export
 * @interface SaveSlackTokensDto
 */
export interface SaveSlackTokensDto {
    /**
     * 
     * @type {string}
     * @memberof SaveSlackTokensDto
     */
    appToken: string;
    /**
     * 
     * @type {string}
     * @memberof SaveSlackTokensDto
     */
    botToken: string;
}
/**
 * 
 * @export
 * @interface SaveSurfaceDraftsDto
 */
export interface SaveSurfaceDraftsDto {
    /**
     * 
     * @type {number}
     * @memberof SaveSurfaceDraftsDto
     */
    version: number;
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof SaveSurfaceDraftsDto
     */
    changes: { [key: string]: any; };
}
/**
 * 
 * @export
 * @interface SaveTeamChangesDto
 */
export interface SaveTeamChangesDto {
    /**
     * Everything the team keeps of its own over its base
     * @type {TeamChanges}
     * @memberof SaveTeamChangesDto
     */
    changes: TeamChanges;
    /**
     * The hash the team was read at; a newer one refuses TEAM_CHANGED
     * @type {string}
     * @memberof SaveTeamChangesDto
     */
    baseHash?: string;
}
/**
 * 
 * @export
 * @interface SaveTeamDefinitionDto
 */
export interface SaveTeamDefinitionDto {
    /**
     * 
     * @type {SaveTeamDefinitionDtoOwnTeamDefinition}
     * @memberof SaveTeamDefinitionDto
     */
    definition: SaveTeamDefinitionDtoOwnTeamDefinition;
    /**
     * The hash the team was read at; a newer one refuses TEAM_CHANGED
     * @type {string}
     * @memberof SaveTeamDefinitionDto
     */
    baseHash?: string;
}
/**
 * 
 * @export
 * @interface SaveTeamDefinitionDtoOwnTeamDefinition
 */
export interface SaveTeamDefinitionDtoOwnTeamDefinition {
    /**
     * Human-readable team name
     * @type {string}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    description?: string;
    /**
     * 
     * @type {Array<InstructionBlock>}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    instructionBlocks: Array<InstructionBlock>;
    /**
     * The team's stage graph: the steps every run walks, in order, e.g. investigation → implementation | fix → review. Every member of a run sees it and moves it with move_stage. Omitted = the team has no stages
     * @type {Array<TeamStage>}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    stages?: Array<TeamStage>;
    /**
     * Whether this team's runs are offered lessons reflections; omitted = inherit the project's and the app's setting. The app's Off always wins
     * @type {LessonOverride}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    lessons?: LessonOverride;
    /**
     * How this team's members mark the commits their agents make; omitted = the app's setting. A project's own choice wins over it
     * @type {CommitAttributionMode}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    commitAttribution?: CommitAttributionMode;
    /**
     * The one project it lives in; omitted = every project
     * @type {string}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    project?: string;
    /**
     * The team it was based on before it was made independent: in its project it still stands instead of it
     * @type {string}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    insteadOf?: string;
    /**
     * Member that takes the first message
     * @type {string}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    lead: string;
    /**
     * 
     * @type {Array<SaveTeamDefinitionDtoTeamMemberRef>}
     * @memberof SaveTeamDefinitionDtoOwnTeamDefinition
     */
    members: Array<SaveTeamDefinitionDtoTeamMemberRef>;
}


/**
 * 
 * @export
 * @interface SaveTeamDefinitionDtoTeamMemberRef
 */
export interface SaveTeamDefinitionDtoTeamMemberRef {
    /**
     * Unique member id within the team
     * @type {string}
     * @memberof SaveTeamDefinitionDtoTeamMemberRef
     */
    id: string;
    /**
     * Id of the saved agent it is
     * @type {string}
     * @memberof SaveTeamDefinitionDtoTeamMemberRef
     */
    uses: string;
    /**
     * What differs about it in this team; omitted = the agent as it is
     * @type {TeamOverlayMember}
     * @memberof SaveTeamDefinitionDtoTeamMemberRef
     */
    changes?: TeamOverlayMember;
}
/**
 * 
 * @export
 * @interface SaveTeamDto
 */
export interface SaveTeamDto {
    /**
     * 
     * @type {Team}
     * @memberof SaveTeamDto
     */
    team: Team;
    /**
     * The `hash` of the version this save was made from; a file changed since is refused 409 TEAM_CHANGED
     * @type {string}
     * @memberof SaveTeamDto
     */
    baseHash?: string;
}
/**
 * 
 * @export
 * @interface SavedAgent
 */
export interface SavedAgent {
    /**
     * Display name, and how other members address it
     * @type {string}
     * @memberof SavedAgent
     */
    name: string;
    /**
     * Manner and tone; only this member’s own prompt carries it
     * @type {string}
     * @memberof SavedAgent
     */
    character?: string;
    /**
     * 
     * @type {MemberAvatar}
     * @memberof SavedAgent
     */
    avatar?: MemberAvatar;
    /**
     * The address this member's commits carry instead of the generated one, such as an address with a Gravatar or a GitHub App bot's noreply address; one that is no address is passed over
     * @type {string}
     * @memberof SavedAgent
     */
    commitEmail?: string;
    /**
     * What this member does — shown to every other member
     * @type {string}
     * @memberof SavedAgent
     */
    role?: string;
    /**
     * How this member works — only its own turns carry it
     * @type {string}
     * @memberof SavedAgent
     */
    instructions?: string;
    /**
     * CLI agent this member runs
     * @type {AgentKind}
     * @memberof SavedAgent
     */
    agent: AgentKind;
    /**
     * Model alias; omitted = CLI default
     * @type {string}
     * @memberof SavedAgent
     */
    model?: string;
    /**
     * Reasoning-effort level; omitted = CLI default
     * @type {string}
     * @memberof SavedAgent
     */
    effort?: string;
    /**
     * Context-window size; omitted = the model's own default
     * @type {string}
     * @memberof SavedAgent
     */
    contextWindow?: string;
    /**
     * Auto-compact threshold (% of the context window); omitted = never
     * @type {number}
     * @memberof SavedAgent
     */
    autoCompactPercent?: number;
    /**
     * Other model settings, keyed by the CLI's own parameter id; omitted = the model's own defaults
     * @type {{ [key: string]: string; }}
     * @memberof SavedAgent
     */
    modelParameters?: { [key: string]: string; };
    /**
     * Tool-approval mode for this member
     * @type {ApprovalMode}
     * @memberof SavedAgent
     */
    approval: ApprovalMode;
    /**
     * Absolute path to the agent config directory this member runs under
     * @type {string}
     * @memberof SavedAgent
     */
    configDir?: string;
    /**
     * MCP servers this member’s turns run without on every account, by name; omitted = none switched off
     * @type {Array<string>}
     * @memberof SavedAgent
     */
    mcpDisabled?: Array<string>;
    /**
     * The only MCP servers this member’s turns load besides geniro’s own, by name; omitted = every server. Applied only by a CLI that can (GET /v1/capabilities mcpAllowLists); on any other the member loads every server
     * @type {Array<string>}
     * @memberof SavedAgent
     */
    mcpAllowed?: Array<string>;
    /**
     * Geniro registry servers this member’s turns run without, by id (global/<name> or project/<projectId>/<name>); omitted = none switched off
     * @type {Array<string>}
     * @memberof SavedAgent
     */
    mcpRegistryDisabled?: Array<string>;
    /**
     * What single accounts of this member run without, beside mcpDisabled and mcpRegistryDisabled; omitted = none has switches of its own
     * @type {Array<McpAccountSwitches>}
     * @memberof SavedAgent
     */
    mcpByAccount?: Array<McpAccountSwitches>;
    /**
     * Further agent configurations a turn of this member can run under (members 2, 3, …); the member’s own settings are member 1
     * @type {Array<TeamAgentPoolMember>}
     * @memberof SavedAgent
     */
    pool?: Array<TeamAgentPoolMember>;
}


/**
 * 
 * @export
 * @interface SavedAgentChanges
 */
export interface SavedAgentChanges {
    /**
     * The CLI the settings were written for when they name none: once the member runs another, they do not apply
     * @type {AgentKind}
     * @memberof SavedAgentChanges
     */
    forAgent?: AgentKind;
    /**
     * 
     * @type {TeamOverlayMemberSettings}
     * @memberof SavedAgentChanges
     */
    settings?: TeamOverlayMemberSettings;
    /**
     * Appended to the member’s own instructions in this project
     * @type {string}
     * @memberof SavedAgentChanges
     */
    extraInstructions?: string;
    /**
     * Replaces the member’s whole pool (members 2, 3, …) in this project; [] = no pool; omitted = the team’s pool
     * @type {Array<TeamAgentPoolMember>}
     * @memberof SavedAgentChanges
     */
    pool?: Array<TeamAgentPoolMember>;
    /**
     * Replaces the member’s own MCP switches in this project: the servers it runs without; [] = none off; omitted = the team’s
     * @type {Array<string>}
     * @memberof SavedAgentChanges
     */
    mcpDisabled?: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof SavedAgentChanges
     */
    mcpAllowed?: Array<string> | null;
    /**
     * Replaces the member’s own Geniro-server switches in this project: the registry servers it runs without; [] = none off; omitted = the team’s
     * @type {Array<string>}
     * @memberof SavedAgentChanges
     */
    mcpRegistryDisabled?: Array<string>;
    /**
     * Replaces what single accounts of the member run without in this project; [] = nothing; omitted = the team’s
     * @type {Array<McpAccountSwitches>}
     * @memberof SavedAgentChanges
     */
    mcpByAccount?: Array<McpAccountSwitches>;
    /**
     * What this member does — shown to every other member
     * @type {string}
     * @memberof SavedAgentChanges
     */
    role?: string;
    /**
     * Manner and tone; only this member’s own prompt carries it
     * @type {string}
     * @memberof SavedAgentChanges
     */
    character?: string;
    /**
     * 
     * @type {MemberAvatar}
     * @memberof SavedAgentChanges
     */
    avatar?: MemberAvatar;
    /**
     * The address this member's commits carry instead of the generated one, such as an address with a Gravatar or a GitHub App bot's noreply address; one that is no address is passed over
     * @type {string}
     * @memberof SavedAgentChanges
     */
    commitEmail?: string;
    /**
     * Can be called by other agents; omitted = the base agent's
     * @type {boolean}
     * @memberof SavedAgentChanges
     */
    callable?: boolean;
    /**
     * 
     * @type {string}
     * @memberof SavedAgentChanges
     */
    location?: string | null;
}


/**
 * 
 * @export
 * @interface SavedAgentListDto
 */
export interface SavedAgentListDto {
    /**
     * 
     * @type {Array<SavedAgentWire>}
     * @memberof SavedAgentListDto
     */
    agents: Array<SavedAgentWire>;
    /**
     * 
     * @type {Array<UnreadableAgent>}
     * @memberof SavedAgentListDto
     */
    unreadable: Array<UnreadableAgent>;
}
/**
 * 
 * @export
 * @interface SavedAgentRemovedDto
 */
export interface SavedAgentRemovedDto {
    /**
     * 
     * @type {boolean}
     * @memberof SavedAgentRemovedDto
     */
    deleted: boolean;
}
/**
 * 
 * @export
 * @interface SavedAgentWire
 */
export interface SavedAgentWire {
    /**
     * The slug its file is named by
     * @type {string}
     * @memberof SavedAgentWire
     */
    id: string;
    /**
     * Its version, over its file and the file it is based on
     * @type {string}
     * @memberof SavedAgentWire
     */
    hash: string;
    /**
     * 
     * @type {string}
     * @memberof SavedAgentWire
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof SavedAgentWire
     */
    basedOn: string | null;
    /**
     * 
     * @type {string}
     * @memberof SavedAgentWire
     */
    insteadOf: string | null;
    /**
     * Whether an agent that was itself called may call it
     * @type {boolean}
     * @memberof SavedAgentWire
     */
    callable: boolean;
    /**
     * 
     * @type {string}
     * @memberof SavedAgentWire
     */
    location: string | null;
    /**
     * As it runs, with its base applied
     * @type {SavedAgent}
     * @memberof SavedAgentWire
     */
    agent: SavedAgent;
    /**
     * 
     * @type {SavedAgentChanges}
     * @memberof SavedAgentWire
     */
    changes: SavedAgentChanges | null;
    /**
     * Its own model settings were written for another CLI than the base runs now, so they do not apply
     * @type {boolean}
     * @memberof SavedAgentWire
     */
    settingsAsleep: boolean;
}
/**
 * 
 * @export
 * @interface SavedLoginCheckDto
 */
export interface SavedLoginCheckDto {
    /**
     * 
     * @type {boolean}
     * @memberof SavedLoginCheckDto
     */
    loginUnreadable: boolean;
}
/**
 * 
 * @export
 * @interface SayMcpServersSameDto
 */
export interface SayMcpServersSameDto {
    /**
     * 
     * @type {Array<SayMcpServersSameDtoServersInner>}
     * @memberof SayMcpServersSameDto
     */
    servers: Array<SayMcpServersSameDtoServersInner>;
    /**
     * 
     * @type {boolean}
     * @memberof SayMcpServersSameDto
     */
    same: boolean;
}
/**
 * 
 * @export
 * @interface SayMcpServersSameDtoServersInner
 */
export interface SayMcpServersSameDtoServersInner {
    /**
     * 
     * @type {AgentKind}
     * @memberof SayMcpServersSameDtoServersInner
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof SayMcpServersSameDtoServersInner
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof SayMcpServersSameDtoServersInner
     */
    name: string;
}


/**
 * 
 * @export
 * @interface Schedule
 */
export interface Schedule {
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    prompt: string;
    /**
     * 
     * @type {ScheduleTarget}
     * @memberof Schedule
     */
    target: ScheduleTarget;
    /**
     * 
     * @type {ScheduleRepeat}
     * @memberof Schedule
     */
    repeat: ScheduleRepeat;
    /**
     * 
     * @type {boolean}
     * @memberof Schedule
     */
    enabled: boolean;
    /**
     * 
     * @type {SchedulePausedReason}
     * @memberof Schedule
     */
    pausedReason: SchedulePausedReason | null;
    /**
     * 
     * @type {number}
     * @memberof Schedule
     */
    failureStreak: number;
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    nextFireAt: string | null;
    /**
     * 
     * @type {ScheduleMissed}
     * @memberof Schedule
     */
    missed: ScheduleMissed | null;
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    pausedNotifiedAt: string | null;
    /**
     * 
     * @type {ScheduleLastRun}
     * @memberof Schedule
     */
    lastRun: ScheduleLastRun | null;
    /**
     * 
     * @type {ScheduleBusy}
     * @memberof Schedule
     */
    busy: ScheduleBusy | null;
    /**
     * 
     * @type {ScheduleBusyRun}
     * @memberof Schedule
     */
    busyRun: ScheduleBusyRun | null;
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof Schedule
     */
    updatedAt: string;
}



/**
 * 
 * @export
 */
export const ScheduleBusy = {
    Starting: 'starting',
    Working: 'working',
    Waiting: 'waiting'
} as const;
export type ScheduleBusy = typeof ScheduleBusy[keyof typeof ScheduleBusy];

/**
 * 
 * @export
 * @interface ScheduleBusyRun
 */
export interface ScheduleBusyRun {
    /**
     * 
     * @type {string}
     * @memberof ScheduleBusyRun
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof ScheduleBusyRun
     */
    at: string;
}
/**
 * 
 * @export
 * @interface ScheduleFire
 */
export interface ScheduleFire {
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    scheduleId: string;
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    dueAt: string;
    /**
     * 
     * @type {ScheduleFireState}
     * @memberof ScheduleFire
     */
    state: ScheduleFireState;
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    reason: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    detail: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    runId: string | null;
    /**
     * True when the fire opened a chat that was deleted since
     * @type {boolean}
     * @memberof ScheduleFire
     */
    chatDeleted: boolean;
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    branch: string | null;
    /**
     * 
     * @type {number}
     * @memberof ScheduleFire
     */
    missedCount: number;
    /**
     * 
     * @type {string}
     * @memberof ScheduleFire
     */
    createdAt: string;
}


/**
 * 
 * @export
 * @interface ScheduleFireFailedDto
 */
export interface ScheduleFireFailedDto {
    /**
     * 
     * @type {string}
     * @memberof ScheduleFireFailedDto
     */
    reason: string;
}

/**
 * 
 * @export
 */
export const ScheduleFireState = {
    Claimed: 'claimed',
    Started: 'started',
    Skipped: 'skipped',
    Missed: 'missed',
    Failed: 'failed',
    Done: 'done'
} as const;
export type ScheduleFireState = typeof ScheduleFireState[keyof typeof ScheduleFireState];

/**
 * 
 * @export
 * @interface ScheduleFiresDto
 */
export interface ScheduleFiresDto {
    /**
     * 
     * @type {Array<ScheduleFire>}
     * @memberof ScheduleFiresDto
     */
    fires: Array<ScheduleFire>;
    /**
     * 
     * @type {boolean}
     * @memberof ScheduleFiresDto
     */
    more: boolean;
}
/**
 * 
 * @export
 * @interface ScheduleLastRun
 */
export interface ScheduleLastRun {
    /**
     * 
     * @type {string}
     * @memberof ScheduleLastRun
     */
    fireId: string;
    /**
     * 
     * @type {string}
     * @memberof ScheduleLastRun
     */
    runId: string | null;
    /**
     * 
     * @type {ScheduleFireState}
     * @memberof ScheduleLastRun
     */
    state: ScheduleFireState;
    /**
     * 
     * @type {string}
     * @memberof ScheduleLastRun
     */
    reason: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleLastRun
     */
    at: string;
}


/**
 * 
 * @export
 * @interface ScheduleMissed
 */
export interface ScheduleMissed {
    /**
     * 
     * @type {string}
     * @memberof ScheduleMissed
     */
    dueAt: string;
    /**
     * 
     * @type {number}
     * @memberof ScheduleMissed
     */
    count: number;
    /**
     * 
     * @type {string}
     * @memberof ScheduleMissed
     */
    reason: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleMissed
     */
    notifiedAt: string | null;
}
/**
 * 
 * @export
 * @interface ScheduleNotifiedDto
 */
export interface ScheduleNotifiedDto {
    /**
     * 
     * @type {string}
     * @memberof ScheduleNotifiedDto
     */
    kind: ScheduleNotifiedDtoKindEnum;
}


/**
 * @export
 */
export const ScheduleNotifiedDtoKindEnum = {
    Missed: 'missed',
    Paused: 'paused'
} as const;
export type ScheduleNotifiedDtoKindEnum = typeof ScheduleNotifiedDtoKindEnum[keyof typeof ScheduleNotifiedDtoKindEnum];


/**
 * 
 * @export
 */
export const SchedulePausedReason = {
    Failures: 'failures'
} as const;
export type SchedulePausedReason = typeof SchedulePausedReason[keyof typeof SchedulePausedReason];

/**
 * 
 * @export
 * @interface ScheduleRepeat
 */
export interface ScheduleRepeat {
    /**
     * 
     * @type {ScheduleRepeatKind}
     * @memberof ScheduleRepeat
     */
    kind: ScheduleRepeatKind;
    /**
     * 
     * @type {string}
     * @memberof ScheduleRepeat
     */
    time: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleRepeat
     */
    date: string | null;
    /**
     * 
     * @type {number}
     * @memberof ScheduleRepeat
     */
    weekday: number | null;
    /**
     * 
     * @type {number}
     * @memberof ScheduleRepeat
     */
    everyHours: number | null;
}



/**
 * 
 * @export
 */
export const ScheduleRepeatKind = {
    Once: 'once',
    Daily: 'daily',
    Weekdays: 'weekdays',
    Weekly: 'weekly',
    Hourly: 'hourly',
    Manual: 'manual'
} as const;
export type ScheduleRepeatKind = typeof ScheduleRepeatKind[keyof typeof ScheduleRepeatKind];

/**
 * 
 * @export
 * @interface ScheduleTarget
 */
export interface ScheduleTarget {
    /**
     * 
     * @type {AgentKind}
     * @memberof ScheduleTarget
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleTarget
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleTarget
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleTarget
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleTarget
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleTarget
     */
    contextWindow: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof ScheduleTarget
     */
    modelParameters: { [key: string]: string; };
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof ScheduleTarget
     */
    approval: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleTarget
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScheduleTarget
     */
    location: string | null;
}


/**
 * 
 * @export
 * @interface SchedulesDto
 */
export interface SchedulesDto {
    /**
     * 
     * @type {Array<Schedule>}
     * @memberof SchedulesDto
     */
    schedules: Array<Schedule>;
}
/**
 * 
 * @export
 * @interface ScriptTurnGroup
 */
export interface ScriptTurnGroup {
    /**
     * 
     * @type {string}
     * @memberof ScriptTurnGroup
     */
    agentKind: string | null;
    /**
     * 
     * @type {string}
     * @memberof ScriptTurnGroup
     */
    model: string | null;
    /**
     * script: the turn made a call inside a Geniro script; cliScript: none, but one inside the CLI's own code mode; none: neither
     * @type {string}
     * @memberof ScriptTurnGroup
     */
    group: ScriptTurnGroupGroupEnum;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    turns: number;
    /**
     * fewer than 20 turns: not compared
     * @type {boolean}
     * @memberof ScriptTurnGroup
     */
    tooFew: boolean;
    /**
     * tool calls the turns made; a Geniro script itself is not one
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    actions: number;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    failedActions: number;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    modelCallsPerTurn: number | null;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    actionsPerModelCall: number | null;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    tokensPerTurn: number | null;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    costPerTurnUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    workedMsPerTurn: number | null;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnGroup
     */
    failedShare: number | null;
}


/**
 * @export
 */
export const ScriptTurnGroupGroupEnum = {
    None: 'none',
    Script: 'script',
    CliScript: 'cliScript'
} as const;
export type ScriptTurnGroupGroupEnum = typeof ScriptTurnGroupGroupEnum[keyof typeof ScriptTurnGroupGroupEnum];

/**
 * 
 * @export
 * @interface ScriptTurnsDto
 */
export interface ScriptTurnsDto {
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnsDto
     */
    days: number;
    /**
     * 
     * @type {string}
     * @memberof ScriptTurnsDto
     */
    from: string;
    /**
     * 
     * @type {string}
     * @memberof ScriptTurnsDto
     */
    to: string;
    /**
     * 
     * @type {string}
     * @memberof ScriptTurnsDto
     */
    coveredFrom: string | null;
    /**
     * 
     * @type {number}
     * @memberof ScriptTurnsDto
     */
    minComparedTurns: number;
    /**
     * by agent, then model, then group
     * @type {Array<ScriptTurnGroup>}
     * @memberof ScriptTurnsDto
     */
    groups: Array<ScriptTurnGroup>;
}
/**
 * 
 * @export
 * @interface SendMessageDto
 */
export interface SendMessageDto {
    /**
     * 
     * @type {string}
     * @memberof SendMessageDto
     */
    text: string;
    /**
     * 
     * @type {Array<SendMessageDtoImagesInner>}
     * @memberof SendMessageDto
     */
    images?: Array<SendMessageDtoImagesInner>;
    /**
     * ID generated once per send and reused for retries
     * @type {string}
     * @memberof SendMessageDto
     */
    clientMessageId?: string;
    /**
     * The deliveryId of each "not sent" message this one sends again. Each is sent again once: a repeat answers with the message that did, or 409 ALREADY_RESENT when its text differs
     * @type {Array<string>}
     * @memberof SendMessageDto
     */
    resends?: Array<string>;
    /**
     * What a press does about background sub-agents the message would cancel: ask refuses with FOLLOW_UP_CANCELS_SUBAGENTS, cancel sends anyway. Absent, the message is refused RUN_BUSY and stays queued
     * @type {SendMessageDtoFollowUpBackgroundWork}
     * @memberof SendMessageDto
     */
    backgroundWork?: SendMessageDtoFollowUpBackgroundWork;
    /**
     * Sent by the queue, not by a press: refused RUN_AWAITS_ANSWER while a card waits for the user, whom a new turn would cut off from it, and RUN_AWAITS_SIGN_IN while a new turn would only fail, every account it could run on being known signed out
     * @type {boolean}
     * @memberof SendMessageDto
     */
    waitForAnswer?: boolean;
    /**
     * When the composer pressed Send and what it decided then; stored on the user row for diagnostics only
     * @type {SendMessageDtoPressTrace}
     * @memberof SendMessageDto
     */
    pressTrace?: SendMessageDtoPressTrace;
}



/**
 * 
 * @export
 */
export const SendMessageDtoFollowUpBackgroundWork = {
    Ask: 'ask',
    Cancel: 'cancel'
} as const;
export type SendMessageDtoFollowUpBackgroundWork = typeof SendMessageDtoFollowUpBackgroundWork[keyof typeof SendMessageDtoFollowUpBackgroundWork];

/**
 * 
 * @export
 * @interface SendMessageDtoImagesInner
 */
export interface SendMessageDtoImagesInner {
    /**
     * 
     * @type {AttachmentMediaType}
     * @memberof SendMessageDtoImagesInner
     */
    mediaType: AttachmentMediaType;
    /**
     * base64-encoded image bytes
     * @type {string}
     * @memberof SendMessageDtoImagesInner
     */
    data: string;
}


/**
 * 
 * @export
 * @interface SendMessageDtoPressTrace
 */
export interface SendMessageDtoPressTrace {
    /**
     * 
     * @type {string}
     * @memberof SendMessageDtoPressTrace
     */
    pressedAt: string;
    /**
     * 
     * @type {string}
     * @memberof SendMessageDtoPressTrace
     */
    decision: SendMessageDtoPressTraceDecisionEnum;
    /**
     * 
     * @type {string}
     * @memberof SendMessageDtoPressTrace
     */
    rule: SendMessageDtoPressTraceRuleEnum | null;
    /**
     * 
     * @type {boolean}
     * @memberof SendMessageDtoPressTrace
     */
    drainKicked: boolean;
}


/**
 * @export
 */
export const SendMessageDtoPressTraceDecisionEnum = {
    Send: 'send',
    Queue: 'queue'
} as const;
export type SendMessageDtoPressTraceDecisionEnum = typeof SendMessageDtoPressTraceDecisionEnum[keyof typeof SendMessageDtoPressTraceDecisionEnum];

/**
 * @export
 */
export const SendMessageDtoPressTraceRuleEnum = {
    AgentWorking: 'agent-working',
    BehindCard: 'behind-card',
    BehindQueue: 'behind-queue',
    RunBusy: 'run-busy'
} as const;
export type SendMessageDtoPressTraceRuleEnum = typeof SendMessageDtoPressTraceRuleEnum[keyof typeof SendMessageDtoPressTraceRuleEnum];

/**
 * 
 * @export
 * @interface SendPullRequestNewsDto
 */
export interface SendPullRequestNewsDto {
    /**
     * 
     * @type {string}
     * @memberof SendPullRequestNewsDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof SendPullRequestNewsDto
     */
    url: string;
}
/**
 * 
 * @export
 * @interface SendReviewDto
 */
export interface SendReviewDto {
    /**
     * 
     * @type {string}
     * @memberof SendReviewDto
     */
    clientMessageId: string;
    /**
     * 
     * @type {string}
     * @memberof SendReviewDto
     */
    note?: string | null;
    /**
     * The drafts the review screen reads as outdated: their lines changed, or cannot be told from a copy
     * @type {Array<string>}
     * @memberof SendReviewDto
     */
    outdated?: Array<string>;
    /**
     * The drafts whose lines stand at another number now
     * @type {Array<SendReviewDtoMovedInner>}
     * @memberof SendReviewDto
     */
    moved?: Array<SendReviewDtoMovedInner>;
}
/**
 * 
 * @export
 * @interface SendReviewDtoMovedInner
 */
export interface SendReviewDtoMovedInner {
    /**
     * 
     * @type {string}
     * @memberof SendReviewDtoMovedInner
     */
    id: string;
    /**
     * 
     * @type {number}
     * @memberof SendReviewDtoMovedInner
     */
    startLine: number;
}
/**
 * 
 * @export
 * @interface SetMcpServerEnabledDto
 */
export interface SetMcpServerEnabledDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof SetMcpServerEnabledDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof SetMcpServerEnabledDto
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof SetMcpServerEnabledDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof SetMcpServerEnabledDto
     */
    server: string;
    /**
     * 
     * @type {boolean}
     * @memberof SetMcpServerEnabledDto
     */
    enabled: boolean;
}


/**
 * 
 * @export
 * @interface SetPoolMemberResultDto
 */
export interface SetPoolMemberResultDto {
    /**
     * 
     * @type {number}
     * @memberof SetPoolMemberResultDto
     */
    member: number;
    /**
     * `now`: moved (or pinned) at once; `next_turn`: a turn is running, so it moves when the next one starts; `unchanged`: already pinned there
     * @type {string}
     * @memberof SetPoolMemberResultDto
     */
    applied: SetPoolMemberResultDtoAppliedEnum;
}


/**
 * @export
 */
export const SetPoolMemberResultDtoAppliedEnum = {
    Now: 'now',
    NextTurn: 'next_turn',
    Unchanged: 'unchanged'
} as const;
export type SetPoolMemberResultDtoAppliedEnum = typeof SetPoolMemberResultDtoAppliedEnum[keyof typeof SetPoolMemberResultDtoAppliedEnum];

/**
 * 
 * @export
 * @interface SetPullRequestFixDto
 */
export interface SetPullRequestFixDto {
    /**
     * 
     * @type {string}
     * @memberof SetPullRequestFixDto
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof SetPullRequestFixDto
     */
    url: string;
    /**
     * 
     * @type {boolean}
     * @memberof SetPullRequestFixDto
     */
    on: boolean;
}
/**
 * 
 * @export
 * @interface SetRunColorDto
 */
export interface SetRunColorDto {
    /**
     * 
     * @type {RunGroupColor}
     * @memberof SetRunColorDto
     */
    color: RunGroupColor | null;
}


/**
 * 
 * @export
 * @interface SetRunGroupDto
 */
export interface SetRunGroupDto {
    /**
     * 
     * @type {string}
     * @memberof SetRunGroupDto
     */
    groupId: string | null;
}
/**
 * 
 * @export
 * @interface SetRunMemberApprovalDto
 */
export interface SetRunMemberApprovalDto {
    /**
     * How the agent leading the chat asks from its next turn on
     * @type {ApprovalMode}
     * @memberof SetRunMemberApprovalDto
     */
    approval: ApprovalMode;
}


/**
 * 
 * @export
 * @interface SetRunMemberApprovalResultDto
 */
export interface SetRunMemberApprovalResultDto {
    /**
     * False when it already asked that way
     * @type {boolean}
     * @memberof SetRunMemberApprovalResultDto
     */
    changed: boolean;
    /**
     * `now`: the run's pass took the change; `next-pass`: no pass since the daemon started, the next one reads it
     * @type {string}
     * @memberof SetRunMemberApprovalResultDto
     */
    reaches: SetRunMemberApprovalResultDtoReachesEnum;
}


/**
 * @export
 */
export const SetRunMemberApprovalResultDtoReachesEnum = {
    Now: 'now',
    NextPass: 'next-pass'
} as const;
export type SetRunMemberApprovalResultDtoReachesEnum = typeof SetRunMemberApprovalResultDtoReachesEnum[keyof typeof SetRunMemberApprovalResultDtoReachesEnum];

/**
 * 
 * @export
 * @interface SetRunMemberAutoCompactDto
 */
export interface SetRunMemberAutoCompactDto {
    /**
     * 
     * @type {number}
     * @memberof SetRunMemberAutoCompactDto
     */
    autoCompactPercent: number | null;
}
/**
 * 
 * @export
 * @interface SetRunMemberAutoCompactResultDto
 */
export interface SetRunMemberAutoCompactResultDto {
    /**
     * False when every slot already held that threshold
     * @type {boolean}
     * @memberof SetRunMemberAutoCompactResultDto
     */
    changed: boolean;
    /**
     * `now`: the run's pass took the change; `next-pass`: no pass since the daemon started, the next one reads it
     * @type {string}
     * @memberof SetRunMemberAutoCompactResultDto
     */
    reaches: SetRunMemberAutoCompactResultDtoReachesEnum;
}


/**
 * @export
 */
export const SetRunMemberAutoCompactResultDtoReachesEnum = {
    Now: 'now',
    NextPass: 'next-pass'
} as const;
export type SetRunMemberAutoCompactResultDtoReachesEnum = typeof SetRunMemberAutoCompactResultDtoReachesEnum[keyof typeof SetRunMemberAutoCompactResultDtoReachesEnum];

/**
 * 
 * @export
 * @interface SetRunMemberConnectionsDto
 */
export interface SetRunMemberConnectionsDto {
    /**
     * 
     * @type {Array<string>}
     * @memberof SetRunMemberConnectionsDto
     */
    mcpDisabled: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof SetRunMemberConnectionsDto
     */
    mcpRegistryDisabled: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof SetRunMemberConnectionsDto
     */
    mcpAllowed: Array<string> | null;
    /**
     * 
     * @type {Array<McpAccountSwitches>}
     * @memberof SetRunMemberConnectionsDto
     */
    mcpByAccount: Array<McpAccountSwitches>;
}
/**
 * 
 * @export
 * @interface SetRunMemberSettingsDto
 */
export interface SetRunMemberSettingsDto {
    /**
     * The CLI the member runs on from now on
     * @type {AgentKind}
     * @memberof SetRunMemberSettingsDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof SetRunMemberSettingsDto
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof SetRunMemberSettingsDto
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof SetRunMemberSettingsDto
     */
    configDir: string | null;
}


/**
 * 
 * @export
 * @interface SetRunMemberSettingsResultDto
 */
export interface SetRunMemberSettingsResultDto {
    /**
     * False when the settings were already the member’s own
     * @type {boolean}
     * @memberof SetRunMemberSettingsResultDto
     */
    changed: boolean;
    /**
     * `same`: the next turn resumes the same session; `carry`: it moves the session to the new profile of the same CLI, or starts a new one from the transcript where the CLI cannot; `fresh`: another CLI, so it starts a new session from the transcript
     * @type {string}
     * @memberof SetRunMemberSettingsResultDto
     */
    session: SetRunMemberSettingsResultDtoSessionEnum;
    /**
     * `now`: the run's pass took the change; `next-pass`: no pass since the daemon started, the next one reads it
     * @type {string}
     * @memberof SetRunMemberSettingsResultDto
     */
    reaches: SetRunMemberSettingsResultDtoReachesEnum;
}


/**
 * @export
 */
export const SetRunMemberSettingsResultDtoSessionEnum = {
    Same: 'same',
    Carry: 'carry',
    Fresh: 'fresh'
} as const;
export type SetRunMemberSettingsResultDtoSessionEnum = typeof SetRunMemberSettingsResultDtoSessionEnum[keyof typeof SetRunMemberSettingsResultDtoSessionEnum];

/**
 * @export
 */
export const SetRunMemberSettingsResultDtoReachesEnum = {
    Now: 'now',
    NextPass: 'next-pass'
} as const;
export type SetRunMemberSettingsResultDtoReachesEnum = typeof SetRunMemberSettingsResultDtoReachesEnum[keyof typeof SetRunMemberSettingsResultDtoReachesEnum];

/**
 * 
 * @export
 * @interface SetRunNotesDto
 */
export interface SetRunNotesDto {
    /**
     * 
     * @type {string}
     * @memberof SetRunNotesDto
     */
    notes: string;
    /**
     * The notes this edit began from, blank for none; a thread whose notes no longer read so keeps them and answers saved: false
     * @type {string}
     * @memberof SetRunNotesDto
     */
    base: string;
}
/**
 * 
 * @export
 * @interface SetRunPinnedDto
 */
export interface SetRunPinnedDto {
    /**
     * 
     * @type {boolean}
     * @memberof SetRunPinnedDto
     */
    pinned: boolean;
}
/**
 * 
 * @export
 * @interface SetRunPullRequestFixDto
 */
export interface SetRunPullRequestFixDto {
    /**
     * 
     * @type {boolean}
     * @memberof SetRunPullRequestFixDto
     */
    on: boolean;
}
/**
 * 
 * @export
 * @interface SetTeamRunPoolMemberDto
 */
export interface SetTeamRunPoolMemberDto {
    /**
     * The pool member (1-based) to run the member's own conversation on
     * @type {number}
     * @memberof SetTeamRunPoolMemberDto
     */
    member: number;
}
/**
 * 
 * @export
 * @interface SettingsNotice
 */
export interface SettingsNotice {
    /**
     * 
     * @type {string}
     * @memberof SettingsNotice
     */
    id: string;
    /**
     * 
     * @type {SettingsNoticeKind}
     * @memberof SettingsNotice
     */
    kind: SettingsNoticeKind;
    /**
     * What the notice is about: its kind, or `share-sign-in:<destination id>`
     * @type {string}
     * @memberof SettingsNotice
     */
    key: string;
    /**
     * What waits now, as last read — a version, `<cli>@<version>`, `<cli>:<config dir>`, a share id or a memory finding id; a dismissed notice keeps what it showed
     * @type {Array<string>}
     * @memberof SettingsNotice
     */
    items: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof SettingsNotice
     */
    label: string | null;
    /**
     * When it was first read, ISO 8601
     * @type {string}
     * @memberof SettingsNotice
     */
    openedAt: string;
    /**
     * 
     * @type {string}
     * @memberof SettingsNotice
     */
    resolvedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof SettingsNotice
     */
    dismissedAt: string | null;
}



/**
 * 
 * @export
 */
export const SettingsNoticeKind = {
    AppUpdate: 'app-update',
    AgentUpdates: 'agent-updates',
    AgentSignIn: 'agent-sign-in',
    ShareSignIn: 'share-sign-in',
    MemoryConflicts: 'memory-conflicts'
} as const;
export type SettingsNoticeKind = typeof SettingsNoticeKind[keyof typeof SettingsNoticeKind];

/**
 * 
 * @export
 * @interface SettingsNoticeReadingsDto
 */
export interface SettingsNoticeReadingsDto {
    /**
     * 
     * @type {Array<SettingsNoticeReadingsDtoReadingsInner>}
     * @memberof SettingsNoticeReadingsDto
     */
    readings: Array<SettingsNoticeReadingsDtoReadingsInner>;
}
/**
 * 
 * @export
 * @interface SettingsNoticeReadingsDtoReadingsInner
 */
export interface SettingsNoticeReadingsDtoReadingsInner {
    /**
     * 
     * @type {string}
     * @memberof SettingsNoticeReadingsDtoReadingsInner
     */
    kind: SettingsNoticeReadingsDtoReadingsInnerKindEnum;
    /**
     * 
     * @type {Array<string>}
     * @memberof SettingsNoticeReadingsDtoReadingsInner
     */
    items: Array<string>;
    /**
     * Items not known right now (a check under way or failed, an account not asked yet): their notices stay as they are
     * @type {Array<string>}
     * @memberof SettingsNoticeReadingsDtoReadingsInner
     */
    unsettled: Array<string>;
}


/**
 * @export
 */
export const SettingsNoticeReadingsDtoReadingsInnerKindEnum = {
    AgentUpdates: 'agent-updates',
    AgentSignIn: 'agent-sign-in'
} as const;
export type SettingsNoticeReadingsDtoReadingsInnerKindEnum = typeof SettingsNoticeReadingsDtoReadingsInnerKindEnum[keyof typeof SettingsNoticeReadingsDtoReadingsInnerKindEnum];

/**
 * 
 * @export
 * @interface SettingsNoticesDto
 */
export interface SettingsNoticesDto {
    /**
     * 
     * @type {Array<SettingsNotice>}
     * @memberof SettingsNoticesDto
     */
    notices: Array<SettingsNotice>;
    /**
     * How far each thread's Done cards were dismissed
     * @type {Array<ThreadDoneDismissal>}
     * @memberof SettingsNoticesDto
     */
    doneDismissals: Array<ThreadDoneDismissal>;
}
/**
 * 
 * @export
 * @interface SetupAction
 */
export interface SetupAction {
    /**
     * `grant`: sign in on this Mac, for every machine. `sign-in`: on this machine alone, through the browser of this Mac. `retry`: the step again. `cancel`: stop waiting for the browser
     * @type {string}
     * @memberof SetupAction
     */
    kind: SetupActionKindEnum;
    /**
     * 
     * @type {string}
     * @memberof SetupAction
     */
    label: string;
    /**
     * The one host of the code it signs in to, of several
     * @type {string}
     * @memberof SetupAction
     */
    host?: string;
}


/**
 * @export
 */
export const SetupActionKindEnum = {
    Grant: 'grant',
    SignIn: 'sign-in',
    Retry: 'retry',
    Cancel: 'cancel'
} as const;
export type SetupActionKindEnum = typeof SetupActionKindEnum[keyof typeof SetupActionKindEnum];

/**
 * 
 * @export
 * @interface SetupCodeDto
 */
export interface SetupCodeDto {
    /**
     * 
     * @type {string}
     * @memberof SetupCodeDto
     */
    row: string;
    /**
     * 
     * @type {string}
     * @memberof SetupCodeDto
     */
    code: string;
}
/**
 * 
 * @export
 * @interface SetupOneTimeCode
 */
export interface SetupOneTimeCode {
    /**
     * 
     * @type {string}
     * @memberof SetupOneTimeCode
     */
    host: string;
    /**
     * 
     * @type {string}
     * @memberof SetupOneTimeCode
     */
    code: string;
    /**
     * 
     * @type {string}
     * @memberof SetupOneTimeCode
     */
    url: string;
    /**
     * How long the host takes it
     * @type {number}
     * @memberof SetupOneTimeCode
     */
    minutes: number;
}
/**
 * 
 * @export
 * @interface SetupPressDto
 */
export interface SetupPressDto {
    /**
     * 
     * @type {string}
     * @memberof SetupPressDto
     */
    row: string;
    /**
     * `leave`: stop asking the user for this sign-in
     * @type {string}
     * @memberof SetupPressDto
     */
    kind: SetupPressDtoKindEnum;
    /**
     * Of `sign-in`: the host its action named
     * @type {string}
     * @memberof SetupPressDto
     */
    host?: string;
}


/**
 * @export
 */
export const SetupPressDtoKindEnum = {
    Grant: 'grant',
    SignIn: 'sign-in',
    Retry: 'retry',
    Cancel: 'cancel',
    Leave: 'leave'
} as const;
export type SetupPressDtoKindEnum = typeof SetupPressDtoKindEnum[keyof typeof SetupPressDtoKindEnum];

/**
 * 
 * @export
 * @interface SetupRow
 */
export interface SetupRow {
    /**
     * 
     * @type {string}
     * @memberof SetupRow
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof SetupRow
     */
    title: string;
    /**
     * 
     * @type {SetupRowState}
     * @memberof SetupRow
     */
    state: SetupRowState;
    /**
     * 
     * @type {string}
     * @memberof SetupRow
     */
    note: string | null;
    /**
     * What of it stays on this Mac, each with why
     * @type {Array<string>}
     * @memberof SetupRow
     */
    stays: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof SetupRow
     */
    fix: string | null;
    /**
     * 
     * @type {string}
     * @memberof SetupRow
     */
    page: string | null;
    /**
     * A code the sign-in page may show is taken now
     * @type {boolean}
     * @memberof SetupRow
     */
    asksCode: boolean;
    /**
     * 
     * @type {Array<SetupAction>}
     * @memberof SetupRow
     */
    actions: Array<SetupAction>;
    /**
     * 
     * @type {SetupSignIn}
     * @memberof SetupRow
     */
    signIn: SetupSignIn | null;
}



/**
 * `optional`: not there, and not used on this Mac either
 * @export
 */
export const SetupRowState = {
    Waiting: 'waiting',
    Working: 'working',
    Done: 'done',
    NeedsYou: 'needs-you',
    Failed: 'failed',
    Optional: 'optional'
} as const;
export type SetupRowState = typeof SetupRowState[keyof typeof SetupRowState];

/**
 * 
 * @export
 * @interface SetupSignIn
 */
export interface SetupSignIn {
    /**
     * 
     * @type {AgentKind}
     * @memberof SetupSignIn
     */
    agent: AgentKind | null;
    /**
     * 
     * @type {SignInStanding}
     * @memberof SetupSignIn
     */
    standing: SignInStanding;
    /**
     * 
     * @type {string}
     * @memberof SetupSignIn
     */
    problem: string | null;
    /**
     * One sign-in serves every machine
     * @type {boolean}
     * @memberof SetupSignIn
     */
    everyServer: boolean;
    /**
     * 
     * @type {string}
     * @memberof SetupSignIn
     */
    from: SetupSignInFromEnum | null;
    /**
     * 
     * @type {string}
     * @memberof SetupSignIn
     */
    until: string | null;
    /**
     * 
     * @type {ChatSignIn}
     * @memberof SetupSignIn
     */
    inChat: ChatSignIn | null;
    /**
     * 
     * @type {SignInPage}
     * @memberof SetupSignIn
     */
    page: SignInPage | null;
    /**
     * 
     * @type {SetupOneTimeCode}
     * @memberof SetupSignIn
     */
    code: SetupOneTimeCode | null;
    /**
     * Empty for a sign-in to one place, which its title names
     * @type {Array<SignInHost>}
     * @memberof SetupSignIn
     */
    hosts: Array<SignInHost>;
    /**
     * 
     * @type {string}
     * @memberof SetupSignIn
     */
    brings: string | null;
}


/**
 * @export
 */
export const SetupSignInFromEnum = {
    ThisMac: 'this-mac',
    OtherMac: 'other-mac',
    Server: 'server'
} as const;
export type SetupSignInFromEnum = typeof SetupSignInFromEnum[keyof typeof SetupSignInFromEnum];

/**
 * 
 * @export
 * @interface Share
 */
export interface Share {
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    artifactId: string;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    destinationId: string;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    destinationName: string;
    /**
     * 
     * @type {number}
     * @memberof Share
     */
    sharedVersion: number;
    /**
     * 
     * @type {ShareActor}
     * @memberof Share
     */
    sharedBy: ShareActor;
    /**
     * 
     * @type {ShareStatus}
     * @memberof Share
     */
    status: ShareStatus;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    lastError: string | null;
    /**
     * 
     * @type {ShareSignInLabel}
     * @memberof Share
     */
    signIn: ShareSignInLabel | null;
    /**
     * 
     * @type {boolean}
     * @memberof Share
     */
    askedByAgent: boolean;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof Share
     */
    updatedAt: string;
}



/**
 * 
 * @export
 */
export const ShareActor = {
    User: 'user',
    Agent: 'agent'
} as const;
export type ShareActor = typeof ShareActor[keyof typeof ShareActor];

/**
 * 
 * @export
 * @interface ShareCheckResultDto
 */
export interface ShareCheckResultDto {
    /**
     * 
     * @type {ShareCheckState}
     * @memberof ShareCheckResultDto
     */
    state: ShareCheckState;
    /**
     * 
     * @type {string}
     * @memberof ShareCheckResultDto
     */
    detail?: string;
    /**
     * 
     * @type {ShareSignInLabel}
     * @memberof ShareCheckResultDto
     */
    signIn: ShareSignInLabel | null;
}



/**
 * 
 * @export
 */
export const ShareCheckState = {
    SignedIn: 'signed-in',
    SignInRequired: 'sign-in-required',
    CheckFailed: 'check-failed',
    NotSetUp: 'not-set-up'
} as const;
export type ShareCheckState = typeof ShareCheckState[keyof typeof ShareCheckState];

/**
 * 
 * @export
 * @interface ShareConfigAckDto
 */
export interface ShareConfigAckDto {
    /**
     * 
     * @type {string}
     * @memberof ShareConfigAckDto
     */
    receivedAt: string;
}
/**
 * 
 * @export
 * @interface ShareConfigDto
 */
export interface ShareConfigDto {
    /**
     * 
     * @type {Array<ShareConfigDtoShareDestination>}
     * @memberof ShareConfigDto
     */
    destinations: Array<ShareConfigDtoShareDestination>;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDto
     */
    defaultDestinationId: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof ShareConfigDto
     */
    agentsMayShare: boolean;
    /**
     * 
     * @type {number}
     * @memberof ShareConfigDto
     */
    autoRevokeAfterDays: number | null;
}
/**
 * @type ShareConfigDtoShareDestination
 * 
 * @export
 */
export type ShareConfigDtoShareDestination = ShareConfigDtoShareDestinationOneOf | ShareConfigDtoShareDestinationOneOf1 | ShareConfigDtoShareDestinationOneOf2;
/**
 * 
 * @export
 * @interface ShareConfigDtoShareDestinationOneOf
 */
export interface ShareConfigDtoShareDestinationOneOf {
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf
     */
    kind: ShareConfigDtoShareDestinationOneOfKindEnum;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf
     */
    linkBase: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf
     */
    bucket: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf
     */
    prefix?: string;
}


/**
 * @export
 */
export const ShareConfigDtoShareDestinationOneOfKindEnum = {
    Gcs: 'gcs'
} as const;
export type ShareConfigDtoShareDestinationOneOfKindEnum = typeof ShareConfigDtoShareDestinationOneOfKindEnum[keyof typeof ShareConfigDtoShareDestinationOneOfKindEnum];

/**
 * 
 * @export
 * @interface ShareConfigDtoShareDestinationOneOf1
 */
export interface ShareConfigDtoShareDestinationOneOf1 {
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    kind: ShareConfigDtoShareDestinationOneOf1KindEnum;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    linkBase: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    bucket: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    prefix?: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    profile?: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf1
     */
    region?: string;
}


/**
 * @export
 */
export const ShareConfigDtoShareDestinationOneOf1KindEnum = {
    S3: 's3'
} as const;
export type ShareConfigDtoShareDestinationOneOf1KindEnum = typeof ShareConfigDtoShareDestinationOneOf1KindEnum[keyof typeof ShareConfigDtoShareDestinationOneOf1KindEnum];

/**
 * 
 * @export
 * @interface ShareConfigDtoShareDestinationOneOf2
 */
export interface ShareConfigDtoShareDestinationOneOf2 {
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf2
     */
    kind: ShareConfigDtoShareDestinationOneOf2KindEnum;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf2
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf2
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof ShareConfigDtoShareDestinationOneOf2
     */
    linkBase: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof ShareConfigDtoShareDestinationOneOf2
     */
    upload: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof ShareConfigDtoShareDestinationOneOf2
     */
    remove: Array<string>;
    /**
     * 
     * @type {ShareConfigDtoShareDestinationOneOf2SignIn}
     * @memberof ShareConfigDtoShareDestinationOneOf2
     */
    signIn?: ShareConfigDtoShareDestinationOneOf2SignIn;
}


/**
 * @export
 */
export const ShareConfigDtoShareDestinationOneOf2KindEnum = {
    Command: 'command'
} as const;
export type ShareConfigDtoShareDestinationOneOf2KindEnum = typeof ShareConfigDtoShareDestinationOneOf2KindEnum[keyof typeof ShareConfigDtoShareDestinationOneOf2KindEnum];

/**
 * 
 * @export
 * @interface ShareConfigDtoShareDestinationOneOf2SignIn
 */
export interface ShareConfigDtoShareDestinationOneOf2SignIn {
    /**
     * 
     * @type {Array<string>}
     * @memberof ShareConfigDtoShareDestinationOneOf2SignIn
     */
    login?: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof ShareConfigDtoShareDestinationOneOf2SignIn
     */
    patterns?: Array<string>;
}
/**
 * 
 * @export
 * @interface ShareCreatedDto
 */
export interface ShareCreatedDto {
    /**
     * 
     * @type {Share}
     * @memberof ShareCreatedDto
     */
    share: Share;
    /**
     * 
     * @type {string}
     * @memberof ShareCreatedDto
     */
    url: string | null;
}
/**
 * 
 * @export
 * @interface ShareLinkDto
 */
export interface ShareLinkDto {
    /**
     * 
     * @type {string}
     * @memberof ShareLinkDto
     */
    url: string;
}
/**
 * 
 * @export
 * @interface ShareListDto
 */
export interface ShareListDto {
    /**
     * 
     * @type {Array<Share>}
     * @memberof ShareListDto
     */
    shares: Array<Share>;
    /**
     * 
     * @type {string}
     * @memberof ShareListDto
     */
    configReceivedAt: string | null;
}
/**
 * 
 * @export
 * @interface ShareSignInLabel
 */
export interface ShareSignInLabel {
    /**
     * 
     * @type {string}
     * @memberof ShareSignInLabel
     */
    cli: string;
    /**
     * 
     * @type {string}
     * @memberof ShareSignInLabel
     */
    label: string;
}
/**
 * 
 * @export
 * @interface ShareSignInSessionDto
 */
export interface ShareSignInSessionDto {
    /**
     * 
     * @type {string}
     * @memberof ShareSignInSessionDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof ShareSignInSessionDto
     */
    destinationId: string;
    /**
     * 
     * @type {string}
     * @memberof ShareSignInSessionDto
     */
    label: string;
    /**
     * 
     * @type {string}
     * @memberof ShareSignInSessionDto
     */
    cli: string;
    /**
     * 
     * @type {ShareSignInStatus}
     * @memberof ShareSignInSessionDto
     */
    status: ShareSignInStatus;
    /**
     * 
     * @type {Array<string>}
     * @memberof ShareSignInSessionDto
     */
    lines: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof ShareSignInSessionDto
     */
    url: string | null;
    /**
     * 
     * @type {string}
     * @memberof ShareSignInSessionDto
     */
    message: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof ShareSignInSessionDto
     */
    retried: Array<string>;
}



/**
 * 
 * @export
 */
export const ShareSignInStatus = {
    Waiting: 'waiting',
    Verifying: 'verifying',
    Succeeded: 'succeeded',
    Failed: 'failed',
    Cancelled: 'cancelled',
    TimedOut: 'timed-out'
} as const;
export type ShareSignInStatus = typeof ShareSignInStatus[keyof typeof ShareSignInStatus];


/**
 * 
 * @export
 */
export const ShareStatus = {
    Live: 'live',
    RevokeFailed: 'revoke-failed',
    AwaitingSignIn: 'awaiting-sign-in',
    Failed: 'failed'
} as const;
export type ShareStatus = typeof ShareStatus[keyof typeof ShareStatus];

/**
 * 
 * @export
 * @interface ShellKillDto
 */
export interface ShellKillDto {
    /**
     * 
     * @type {boolean}
     * @memberof ShellKillDto
     */
    killed: boolean;
    /**
     * 
     * @type {string}
     * @memberof ShellKillDto
     */
    reason: string | null;
}
/**
 * 
 * @export
 * @interface ShellOutputDto
 */
export interface ShellOutputDto {
    /**
     * the tail of the output file, decoded as UTF-8
     * @type {string}
     * @memberof ShellOutputDto
     */
    text: string;
    /**
     * earlier output was dropped — this is the tail of a longer file
     * @type {boolean}
     * @memberof ShellOutputDto
     */
    truncated: boolean;
    /**
     * 
     * @type {string}
     * @memberof ShellOutputDto
     */
    unavailableReason: string | null;
}
/**
 * 
 * @export
 * @interface SignInHost
 */
export interface SignInHost {
    /**
     * 
     * @type {string}
     * @memberof SignInHost
     */
    host: string;
    /**
     * `code`: it needs a one-time code typed for this machine. `ended`: it was signed in to
     * @type {string}
     * @memberof SignInHost
     */
    state: SignInHostStateEnum;
    /**
     * 
     * @type {string}
     * @memberof SignInHost
     */
    from: SignInHostFromEnum | null;
    /**
     * 
     * @type {string}
     * @memberof SignInHost
     */
    why: string | null;
}


/**
 * @export
 */
export const SignInHostStateEnum = {
    In: 'in',
    Code: 'code',
    Ended: 'ended',
    Failed: 'failed'
} as const;
export type SignInHostStateEnum = typeof SignInHostStateEnum[keyof typeof SignInHostStateEnum];

/**
 * @export
 */
export const SignInHostFromEnum = {
    ThisMac: 'this-mac',
    OtherMac: 'other-mac',
    Server: 'server'
} as const;
export type SignInHostFromEnum = typeof SignInHostFromEnum[keyof typeof SignInHostFromEnum];

/**
 * 
 * @export
 * @interface SignInPage
 */
export interface SignInPage {
    /**
     * 
     * @type {string}
     * @memberof SignInPage
     */
    host: string;
    /**
     * 
     * @type {string}
     * @memberof SignInPage
     */
    asks: string;
    /**
     * The button that lets the CLI in
     * @type {string}
     * @memberof SignInPage
     */
    press: string;
}

/**
 * `waits`: not looked at yet. `absent`: its CLI is not on the machine. `off`: nobody signed in, which asks nothing of the user. `opening`, `browser`, `unopened`: a press opens the page, waits for it, or found no browser to open. `code`: a one-time code waits to be typed on the page of its host. `giving`: this Mac hands over what it has. `ending`, `ended`: it was signed in, and the user is asked to go on or leave it
 * @export
 */
export const SignInStanding = {
    Waits: 'waits',
    Absent: 'absent',
    Off: 'off',
    Opening: 'opening',
    Code: 'code',
    Browser: 'browser',
    Unopened: 'unopened',
    Giving: 'giving',
    In: 'in',
    Ending: 'ending',
    Ended: 'ended'
} as const;
export type SignInStanding = typeof SignInStanding[keyof typeof SignInStanding];

/**
 * 
 * @export
 * @interface SignInVendor
 */
export interface SignInVendor {
    /**
     * 
     * @type {string}
     * @memberof SignInVendor
     */
    id: string;
    /**
     * What it signs in to
     * @type {string}
     * @memberof SignInVendor
     */
    account: string;
    /**
     * 
     * @type {string}
     * @memberof SignInVendor
     */
    vendor: string;
    /**
     * 
     * @type {string}
     * @memberof SignInVendor
     */
    endUrl: string | null;
    /**
     * Where it is ended by hand, when no address is known
     * @type {string}
     * @memberof SignInVendor
     */
    endWhere: string;
}
/**
 * 
 * @export
 * @interface SlackChannel
 */
export interface SlackChannel {
    /**
     * 
     * @type {string}
     * @memberof SlackChannel
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof SlackChannel
     */
    name: string;
    /**
     * 
     * @type {boolean}
     * @memberof SlackChannel
     */
    isPrivate: boolean;
}
/**
 * 
 * @export
 * @interface SlackChannelsDto
 */
export interface SlackChannelsDto {
    /**
     * 
     * @type {Array<SlackChannel>}
     * @memberof SlackChannelsDto
     */
    channels: Array<SlackChannel>;
}
/**
 * 
 * @export
 * @interface SlackCodeDto
 */
export interface SlackCodeDto {
    /**
     * 
     * @type {string}
     * @memberof SlackCodeDto
     */
    code: string;
}
/**
 * 
 * @export
 * @interface SlackCompany
 */
export interface SlackCompany {
    /**
     * 
     * @type {string}
     * @memberof SlackCompany
     */
    createAppUrl: string;
    /**
     * 
     * @type {string}
     * @memberof SlackCompany
     */
    clientId: string | null;
    /**
     * 
     * @type {string}
     * @memberof SlackCompany
     */
    suggestedName: string;
    /**
     * 
     * @type {SlackCompanyBot}
     * @memberof SlackCompany
     */
    bot: SlackCompanyBot | null;
    /**
     * Bots that stand in Slack and that Geniro uses no more
     * @type {Array<SlackLeftBot>}
     * @memberof SlackCompany
     */
    left: Array<SlackLeftBot>;
    /**
     * Permissions given for a bot that Slack did not take back, beside those `bot.control` tells of
     * @type {Array<SlackOwedPermissions>}
     * @memberof SlackCompany
     */
    owed: Array<SlackOwedPermissions>;
    /**
     * 
     * @type {SlackCompanyTask}
     * @memberof SlackCompany
     */
    task: SlackCompanyTask | null;
    /**
     * 
     * @type {SlackCompanyTask}
     * @memberof SlackCompany
     */
    waiting: SlackCompanyTask | null;
}
/**
 * 
 * @export
 * @interface SlackCompanyAppDto
 */
export interface SlackCompanyAppDto {
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyAppDto
     */
    clientId: string;
}
/**
 * 
 * @export
 * @interface SlackCompanyBot
 */
export interface SlackCompanyBot {
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyBot
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyBot
     */
    clientId: string;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyBot
     */
    name: string;
    /**
     * Whether the company app gave the bot up: `given`, `held` while Geniro tries again by itself, `stuck` once only a new sign-in helps, `returning` when it gave it up and Slack has not taken the permissions back
     * @type {SlackCompanyControl}
     * @memberof SlackCompanyBot
     */
    control: SlackCompanyControl;
}



/**
 * 
 * @export
 */
export const SlackCompanyControl = {
    Given: 'given',
    Held: 'held',
    Stuck: 'stuck',
    Returning: 'returning'
} as const;
export type SlackCompanyControl = typeof SlackCompanyControl[keyof typeof SlackCompanyControl];


/**
 * 
 * @export
 */
export const SlackCompanyPhase = {
    Allow: 'allow',
    Working: 'working',
    Approval: 'approval',
    Control: 'control',
    Failed: 'failed'
} as const;
export type SlackCompanyPhase = typeof SlackCompanyPhase[keyof typeof SlackCompanyPhase];


/**
 * 
 * @export
 */
export const SlackCompanyPurpose = {
    Join: 'join',
    Delete: 'delete',
    Release: 'release'
} as const;
export type SlackCompanyPurpose = typeof SlackCompanyPurpose[keyof typeof SlackCompanyPurpose];

/**
 * 
 * @export
 * @interface SlackCompanyTask
 */
export interface SlackCompanyTask {
    /**
     * 
     * @type {SlackCompanyPurpose}
     * @memberof SlackCompanyTask
     */
    purpose: SlackCompanyPurpose;
    /**
     * `allow` waits for the press in the browser, `approval` for an admin of the workspace, `control` for Slack to confirm that the company app let go of the bot, which is not connected before that
     * @type {SlackCompanyPhase}
     * @memberof SlackCompanyTask
     */
    phase: SlackCompanyPhase;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyTask
     */
    botId: string | null;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyTask
     */
    clientId: string;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyTask
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyTask
     */
    authorizeUrl: string | null;
    /**
     * 
     * @type {number}
     * @memberof SlackCompanyTask
     */
    step: number | null;
    /**
     * Steps that were passed and that Geniro still tries again
     * @type {Array<number>}
     * @memberof SlackCompanyTask
     */
    undone: Array<number>;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyTask
     */
    problem: string | null;
    /**
     * 
     * @type {string}
     * @memberof SlackCompanyTask
     */
    installUrl: string | null;
}


/**
 * 
 * @export
 * @interface SlackLeftBot
 */
export interface SlackLeftBot {
    /**
     * 
     * @type {string}
     * @memberof SlackLeftBot
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof SlackLeftBot
     */
    clientId: string;
    /**
     * 
     * @type {string}
     * @memberof SlackLeftBot
     */
    name: string;
    /**
     * 
     * @type {SlackCompanyControl}
     * @memberof SlackLeftBot
     */
    control: SlackCompanyControl;
    /**
     * Slack ended its tokens, so it may be gone already
     * @type {boolean}
     * @memberof SlackLeftBot
     */
    accessEnded: boolean;
}


/**
 * 
 * @export
 * @interface SlackOwedPermissions
 */
export interface SlackOwedPermissions {
    /**
     * 
     * @type {string}
     * @memberof SlackOwedPermissions
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof SlackOwedPermissions
     */
    name: string;
    /**
     * Geniro tries no more, and Slack never said that they ended
     * @type {boolean}
     * @memberof SlackOwedPermissions
     */
    unconfirmed: boolean;
}
/**
 * 
 * @export
 * @interface SlackSetup
 */
export interface SlackSetup {
    /**
     * `command` waits for the code Slack shows, `approval` for an admin of the workspace; `unrevoked` holds everything back until Slack says that its tool is signed out
     * @type {SlackSetupPhase}
     * @memberof SlackSetup
     */
    phase: SlackSetupPhase;
    /**
     * 
     * @type {string}
     * @memberof SlackSetup
     */
    command: string | null;
    /**
     * The app is made in Slack
     * @type {boolean}
     * @memberof SlackSetup
     */
    created: boolean;
    /**
     * 
     * @type {string}
     * @memberof SlackSetup
     */
    problem: string | null;
    /**
     * 
     * @type {string}
     * @memberof SlackSetup
     */
    appUrl: string | null;
}



/**
 * 
 * @export
 */
export const SlackSetupPhase = {
    Installing: 'installing',
    Command: 'command',
    Finishing: 'finishing',
    Approval: 'approval',
    Failed: 'failed',
    Unrevoked: 'unrevoked'
} as const;
export type SlackSetupPhase = typeof SlackSetupPhase[keyof typeof SlackSetupPhase];


/**
 * 
 * @export
 */
export const SlackState = {
    None: 'none',
    Connecting: 'connecting',
    Connected: 'connected',
    Offline: 'offline',
    Failed: 'failed'
} as const;
export type SlackState = typeof SlackState[keyof typeof SlackState];

/**
 * 
 * @export
 * @interface SlackStatusDto
 */
export interface SlackStatusDto {
    /**
     * `offline` is tried again by itself, `failed` waits for the user
     * @type {SlackState}
     * @memberof SlackStatusDto
     */
    state: SlackState;
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDto
     */
    problem: string | null;
    /**
     * It failed because Slack itself ended the tokens
     * @type {boolean}
     * @memberof SlackStatusDto
     */
    accessEnded: boolean;
    /**
     * 
     * @type {boolean}
     * @memberof SlackStatusDto
     */
    sharedWithAnother: boolean;
    /**
     * 
     * @type {SlackStatusDtoWorkspace}
     * @memberof SlackStatusDto
     */
    workspace: SlackStatusDtoWorkspace | null;
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDto
     */
    botName: string | null;
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDto
     */
    botUserId: string | null;
    /**
     * 
     * @type {SlackStatusDtoOwner}
     * @memberof SlackStatusDto
     */
    owner: SlackStatusDtoOwner | null;
    /**
     * 
     * @type {SlackStatusDtoCode}
     * @memberof SlackStatusDto
     */
    code: SlackStatusDtoCode | null;
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDto
     */
    createAppUrl: string;
    /**
     * 
     * @type {SlackSetup}
     * @memberof SlackStatusDto
     */
    setup: SlackSetup | null;
    /**
     * 
     * @type {SlackCompany}
     * @memberof SlackStatusDto
     */
    company: SlackCompany;
}


/**
 * 
 * @export
 * @interface SlackStatusDtoCode
 */
export interface SlackStatusDtoCode {
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDtoCode
     */
    value: string;
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDtoCode
     */
    expiresAt: string;
}
/**
 * 
 * @export
 * @interface SlackStatusDtoOwner
 */
export interface SlackStatusDtoOwner {
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDtoOwner
     */
    userId: string;
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDtoOwner
     */
    boundAt: string;
}
/**
 * 
 * @export
 * @interface SlackStatusDtoWorkspace
 */
export interface SlackStatusDtoWorkspace {
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDtoWorkspace
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof SlackStatusDtoWorkspace
     */
    name: string;
}
/**
 * 
 * @export
 * @interface SpeechConfigAckDto
 */
export interface SpeechConfigAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof SpeechConfigAckDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof SpeechConfigAckDto
     */
    modelDir: string | null;
}
/**
 * 
 * @export
 * @interface SpeechConfigDto
 */
export interface SpeechConfigDto {
    /**
     * 
     * @type {boolean}
     * @memberof SpeechConfigDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof SpeechConfigDto
     */
    modelDir: string | null;
}
/**
 * 
 * @export
 * @interface SpeechPartialDto
 */
export interface SpeechPartialDto {
    /**
     * 
     * @type {string}
     * @memberof SpeechPartialDto
     */
    settled: string;
    /**
     * 
     * @type {boolean}
     * @memberof SpeechPartialDto
     */
    missed: boolean;
    /**
     * 
     * @type {number}
     * @memberof SpeechPartialDto
     */
    settledSamples: number;
    /**
     * 
     * @type {number}
     * @memberof SpeechPartialDto
     */
    spokenSamples: number | null;
    /**
     * 
     * @type {string}
     * @memberof SpeechPartialDto
     */
    tail: string;
}
/**
 * 
 * @export
 * @interface SpeechStatusDto
 */
export interface SpeechStatusDto {
    /**
     * 
     * @type {string}
     * @memberof SpeechStatusDto
     */
    state: SpeechStatusDtoStateEnum;
    /**
     * 
     * @type {number}
     * @memberof SpeechStatusDto
     */
    maxSeconds: number;
    /**
     * 
     * @type {string}
     * @memberof SpeechStatusDto
     */
    busyModelDir: string | null;
    /**
     * 
     * @type {SpeechStatusDtoProgress}
     * @memberof SpeechStatusDto
     */
    progress: SpeechStatusDtoProgress | null;
}


/**
 * @export
 */
export const SpeechStatusDtoStateEnum = {
    Off: 'off',
    NoModel: 'no-model',
    Ready: 'ready'
} as const;
export type SpeechStatusDtoStateEnum = typeof SpeechStatusDtoStateEnum[keyof typeof SpeechStatusDtoStateEnum];

/**
 * 
 * @export
 * @interface SpeechStatusDtoProgress
 */
export interface SpeechStatusDtoProgress {
    /**
     * 
     * @type {string}
     * @memberof SpeechStatusDtoProgress
     */
    step: SpeechStatusDtoProgressStepEnum;
    /**
     * 
     * @type {number}
     * @memberof SpeechStatusDtoProgress
     */
    seconds: number;
}


/**
 * @export
 */
export const SpeechStatusDtoProgressStepEnum = {
    Reading: 'reading',
    Checking: 'checking'
} as const;
export type SpeechStatusDtoProgressStepEnum = typeof SpeechStatusDtoProgressStepEnum[keyof typeof SpeechStatusDtoProgressStepEnum];

/**
 * 
 * @export
 * @interface SpeechTranscriptionDto
 */
export interface SpeechTranscriptionDto {
    /**
     * 
     * @type {string}
     * @memberof SpeechTranscriptionDto
     */
    outcome: SpeechTranscriptionDtoOutcomeEnum;
    /**
     * 
     * @type {string}
     * @memberof SpeechTranscriptionDto
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof SpeechTranscriptionDto
     */
    language: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof SpeechTranscriptionDto
     */
    missed: boolean;
}


/**
 * @export
 */
export const SpeechTranscriptionDtoOutcomeEnum = {
    Text: 'text',
    NoSpeech: 'no-speech'
} as const;
export type SpeechTranscriptionDtoOutcomeEnum = typeof SpeechTranscriptionDtoOutcomeEnum[keyof typeof SpeechTranscriptionDtoOutcomeEnum];

/**
 * @type StageActor
 * 
 * @export
 */
export type StageActor = StageActorOneOf | StageActorOneOf1 | StageActorOneOf2;
/**
 * 
 * @export
 * @interface StageActorOneOf
 */
export interface StageActorOneOf {
    /**
     * 
     * @type {string}
     * @memberof StageActorOneOf
     */
    kind: StageActorOneOfKindEnum;
    /**
     * 
     * @type {string}
     * @memberof StageActorOneOf
     */
    nodeId: string;
    /**
     * 
     * @type {string}
     * @memberof StageActorOneOf
     */
    callId?: string;
}


/**
 * @export
 */
export const StageActorOneOfKindEnum = {
    Agent: 'agent'
} as const;
export type StageActorOneOfKindEnum = typeof StageActorOneOfKindEnum[keyof typeof StageActorOneOfKindEnum];

/**
 * 
 * @export
 * @interface StageActorOneOf1
 */
export interface StageActorOneOf1 {
    /**
     * 
     * @type {string}
     * @memberof StageActorOneOf1
     */
    kind: StageActorOneOf1KindEnum;
    /**
     * 
     * @type {string}
     * @memberof StageActorOneOf1
     */
    via: StageActorOneOf1ViaEnum;
}


/**
 * @export
 */
export const StageActorOneOf1KindEnum = {
    User: 'user'
} as const;
export type StageActorOneOf1KindEnum = typeof StageActorOneOf1KindEnum[keyof typeof StageActorOneOf1KindEnum];

/**
 * @export
 */
export const StageActorOneOf1ViaEnum = {
    Desktop: 'desktop',
    Remote: 'remote'
} as const;
export type StageActorOneOf1ViaEnum = typeof StageActorOneOf1ViaEnum[keyof typeof StageActorOneOf1ViaEnum];

/**
 * 
 * @export
 * @interface StageActorOneOf2
 */
export interface StageActorOneOf2 {
    /**
     * 
     * @type {string}
     * @memberof StageActorOneOf2
     */
    kind: StageActorOneOf2KindEnum;
}


/**
 * @export
 */
export const StageActorOneOf2KindEnum = {
    System: 'system'
} as const;
export type StageActorOneOf2KindEnum = typeof StageActorOneOf2KindEnum[keyof typeof StageActorOneOf2KindEnum];

/**
 * 
 * @export
 * @interface StageFigures
 */
export interface StageFigures {
    /**
     * 
     * @type {string}
     * @memberof StageFigures
     */
    stageId: string;
    /**
     * 
     * @type {number}
     * @memberof StageFigures
     */
    completed: number;
    /**
     * 
     * @type {number}
     * @memberof StageFigures
     */
    skipped: number;
    /**
     * 
     * @type {number}
     * @memberof StageFigures
     */
    reopened: number;
    /**
     * 
     * @type {number}
     * @memberof StageFigures
     */
    avgMs: number | null;
}
/**
 * 
 * @export
 * @interface StageMoveResultDto
 */
export interface StageMoveResultDto {
    /**
     * 
     * @type {StageProgress}
     * @memberof StageMoveResultDto
     */
    progress: StageProgress;
    /**
     * Whether the run's lead agent was woken, or will be when its turn ends
     * @type {boolean}
     * @memberof StageMoveResultDto
     */
    woke: boolean;
    /**
     * Whether the run has a lead agent to tell at all — false when its trigger starts no agent
     * @type {boolean}
     * @memberof StageMoveResultDto
     */
    hasLead: boolean;
}
/**
 * 
 * @export
 * @interface StageProgress
 */
export interface StageProgress {
    /**
     * how many moves the run has made
     * @type {number}
     * @memberof StageProgress
     */
    rev: number;
    /**
     * 
     * @type {string}
     * @memberof StageProgress
     */
    current: string | null;
    /**
     * 
     * @type {StageProgressPosition}
     * @memberof StageProgress
     */
    position: StageProgressPosition;
    /**
     * 
     * @type {Array<StageProgressEntry>}
     * @memberof StageProgress
     */
    stages: Array<StageProgressEntry>;
}
/**
 * 
 * @export
 * @interface StageProgressEntry
 */
export interface StageProgressEntry {
    /**
     * 
     * @type {string}
     * @memberof StageProgressEntry
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof StageProgressEntry
     */
    title: string;
    /**
     * 
     * @type {StageStatus}
     * @memberof StageProgressEntry
     */
    status: StageStatus;
    /**
     * the stages that may follow; two or more = one of them
     * @type {Array<string>}
     * @memberof StageProgressEntry
     */
    next: Array<string>;
    /**
     * the branch the run took after this stage, at a fork
     * @type {string}
     * @memberof StageProgressEntry
     */
    chosen?: string;
    /**
     * who finished or skipped it
     * @type {StageActor}
     * @memberof StageProgressEntry
     */
    by?: StageActor;
    /**
     * their summary or reason
     * @type {string}
     * @memberof StageProgressEntry
     */
    text?: string;
    /**
     * when it was finished or skipped
     * @type {string}
     * @memberof StageProgressEntry
     */
    at?: string;
    /**
     * the move that last set its status — the one that finished, skipped or reopened it, or the reopen that reset it (a stage_change row's rev); absent while no move has
     * @type {number}
     * @memberof StageProgressEntry
     */
    rev?: number;
}


/**
 * 
 * @export
 * @interface StageProgressPosition
 */
export interface StageProgressPosition {
    /**
     * 
     * @type {number}
     * @memberof StageProgressPosition
     */
    index: number;
    /**
     * 
     * @type {number}
     * @memberof StageProgressPosition
     */
    total: number;
}

/**
 * 
 * @export
 */
export const StageStatus = {
    Pending: 'pending',
    Current: 'current',
    Done: 'done',
    Skipped: 'skipped',
    NotTaken: 'not_taken'
} as const;
export type StageStatus = typeof StageStatus[keyof typeof StageStatus];

/**
 * 
 * @export
 * @interface StalledCallSettledDto
 */
export interface StalledCallSettledDto {
    /**
     * 
     * @type {string}
     * @memberof StalledCallSettledDto
     */
    callId: string;
}
/**
 * 
 * @export
 * @interface StandingPermission
 */
export interface StandingPermission {
    /**
     * 
     * @type {string}
     * @memberof StandingPermission
     */
    id: string;
    /**
     * The whole message of the user that gave it
     * @type {string}
     * @memberof StandingPermission
     */
    words: string;
    /**
     * 
     * @type {string}
     * @memberof StandingPermission
     */
    givenAt: string;
    /**
     * 
     * @type {string}
     * @memberof StandingPermission
     */
    until: string;
    /**
     * 
     * @type {Array<StandingPermissionThreadsInner>}
     * @memberof StandingPermission
     */
    threads: Array<StandingPermissionThreadsInner>;
}
/**
 * 
 * @export
 * @interface StandingPermissionThreadsInner
 */
export interface StandingPermissionThreadsInner {
    /**
     * 
     * @type {string}
     * @memberof StandingPermissionThreadsInner
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof StandingPermissionThreadsInner
     */
    title: string;
    /**
     * `unconfirmed`: nobody knows yet whether the thread got it. `ending`: it was ended, and the machine has not taken the word, so the thread may still go by it. `out-of-reach`: the machine was taken out of Geniro first, and only its time ends it there
     * @type {string}
     * @memberof StandingPermissionThreadsInner
     */
    state: StandingPermissionThreadsInnerStateEnum;
    /**
     * 
     * @type {string}
     * @memberof StandingPermissionThreadsInner
     */
    machine: string | null;
}


/**
 * @export
 */
export const StandingPermissionThreadsInnerStateEnum = {
    Stands: 'stands',
    Unconfirmed: 'unconfirmed',
    Ending: 'ending',
    OutOfReach: 'out-of-reach'
} as const;
export type StandingPermissionThreadsInnerStateEnum = typeof StandingPermissionThreadsInnerStateEnum[keyof typeof StandingPermissionThreadsInnerStateEnum];

/**
 * 
 * @export
 * @interface StandingPermissionsDto
 */
export interface StandingPermissionsDto {
    /**
     * What the user allowed threads ahead of time and stands now
     * @type {Array<StandingPermission>}
     * @memberof StandingPermissionsDto
     */
    permissions: Array<StandingPermission>;
}
/**
 * 
 * @export
 * @interface StartCodeSignInDto
 */
export interface StartCodeSignInDto {
    /**
     * 
     * @type {StartCodeSignInDtoTarget}
     * @memberof StartCodeSignInDto
     */
    target: StartCodeSignInDtoTarget;
}
/**
 * @type StartCodeSignInDtoTarget
 * 
 * @export
 */
export type StartCodeSignInDtoTarget = StartCodeSignInDtoTargetOneOf | StartCodeSignInDtoTargetOneOf1;
/**
 * 
 * @export
 * @interface StartCodeSignInDtoTargetOneOf
 */
export interface StartCodeSignInDtoTargetOneOf {
    /**
     * 
     * @type {string}
     * @memberof StartCodeSignInDtoTargetOneOf
     */
    host: StartCodeSignInDtoTargetOneOfHostEnum;
}


/**
 * @export
 */
export const StartCodeSignInDtoTargetOneOfHostEnum = {
    Github: 'github'
} as const;
export type StartCodeSignInDtoTargetOneOfHostEnum = typeof StartCodeSignInDtoTargetOneOfHostEnum[keyof typeof StartCodeSignInDtoTargetOneOfHostEnum];

/**
 * 
 * @export
 * @interface StartCodeSignInDtoTargetOneOf1
 */
export interface StartCodeSignInDtoTargetOneOf1 {
    /**
     * 
     * @type {string}
     * @memberof StartCodeSignInDtoTargetOneOf1
     */
    host: StartCodeSignInDtoTargetOneOf1HostEnum;
    /**
     * 
     * @type {string}
     * @memberof StartCodeSignInDtoTargetOneOf1
     */
    server: string;
}


/**
 * @export
 */
export const StartCodeSignInDtoTargetOneOf1HostEnum = {
    Gitlab: 'gitlab'
} as const;
export type StartCodeSignInDtoTargetOneOf1HostEnum = typeof StartCodeSignInDtoTargetOneOf1HostEnum[keyof typeof StartCodeSignInDtoTargetOneOf1HostEnum];

/**
 * 
 * @export
 * @interface StartCommandCenterChatDto
 */
export interface StartCommandCenterChatDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof StartCommandCenterChatDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof StartCommandCenterChatDto
     */
    model?: string;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof StartCommandCenterChatDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof StartCommandCenterChatDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof StartCommandCenterChatDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof StartCommandCenterChatDto
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof StartCommandCenterChatDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof StartCommandCenterChatDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof StartCommandCenterChatDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartCommandCenterChatDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartCommandCenterChatDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * The saved agent the manager works as: its CLI, model, account and compaction are used instead of the ones sent here, and its approvals wherever they are stricter. One that lives in a single project is refused, since the manager works for all of them
     * @type {string}
     * @memberof StartCommandCenterChatDto
     */
    agentId?: string;
}


/**
 * 
 * @export
 * @interface StartEpicRunDto
 */
export interface StartEpicRunDto {
    /**
     * Plan the epic, or check it as a whole
     * @type {string}
     * @memberof StartEpicRunDto
     */
    kind: StartEpicRunDtoKindEnum;
    /**
     * 
     * @type {string}
     * @memberof StartEpicRunDto
     */
    startedBy?: StartEpicRunDtoStartedByEnum;
    /**
     * The id main cut this check’s own worktree under; absent, it works in the project’s folder
     * @type {string}
     * @memberof StartEpicRunDto
     */
    worktree?: string;
    /**
     * The folder that worktree was cut from: refused once the epic’s own folder, or else its project’s, is another
     * @type {string}
     * @memberof StartEpicRunDto
     */
    folder?: string;
    /**
     * 
     * @type {string}
     * @memberof StartEpicRunDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof StartEpicRunDto
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof StartEpicRunDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartEpicRunDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartEpicRunDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
}


/**
 * @export
 */
export const StartEpicRunDtoKindEnum = {
    Plan: 'plan',
    Check: 'check'
} as const;
export type StartEpicRunDtoKindEnum = typeof StartEpicRunDtoKindEnum[keyof typeof StartEpicRunDtoKindEnum];

/**
 * @export
 */
export const StartEpicRunDtoStartedByEnum = {
    User: 'user',
    Autopilot: 'autopilot'
} as const;
export type StartEpicRunDtoStartedByEnum = typeof StartEpicRunDtoStartedByEnum[keyof typeof StartEpicRunDtoStartedByEnum];

/**
 * 
 * @export
 * @interface StartGroupDto
 */
export interface StartGroupDto {
    /**
     * 
     * @type {string}
     * @memberof StartGroupDto
     */
    id: string;
    /**
     * The chat that asked for these threads
     * @type {string}
     * @memberof StartGroupDto
     */
    chatRunId: string;
    /**
     * In the order asked for
     * @type {Array<StartGroupWork>}
     * @memberof StartGroupDto
     */
    works: Array<StartGroupWork>;
}
/**
 * 
 * @export
 * @interface StartGroupWork
 */
export interface StartGroupWork {
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    kind: StartGroupWorkKindEnum;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    identifier: string | null;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    project: string;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    brief: string;
    /**
     * 
     * @type {StartRunsAs}
     * @memberof StartGroupWork
     */
    runsAs: StartRunsAs;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    location: string | null;
    /**
     * 
     * @type {StartGroupWorkState}
     * @memberof StartGroupWork
     */
    state: StartGroupWorkState;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    reason: string | null;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    startedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    place: StartGroupWorkPlaceEnum | null;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    returnedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof StartGroupWork
     */
    report: string | null;
}


/**
 * @export
 */
export const StartGroupWorkKindEnum = {
    Thread: 'thread',
    Card: 'card'
} as const;
export type StartGroupWorkKindEnum = typeof StartGroupWorkKindEnum[keyof typeof StartGroupWorkKindEnum];

/**
 * @export
 */
export const StartGroupWorkPlaceEnum = {
    Open: 'open',
    Archived: 'archived',
    Deleted: 'deleted'
} as const;
export type StartGroupWorkPlaceEnum = typeof StartGroupWorkPlaceEnum[keyof typeof StartGroupWorkPlaceEnum];


/**
 * 
 * @export
 */
export const StartGroupWorkState = {
    Waiting: 'waiting',
    Starting: 'starting',
    Started: 'started',
    Declined: 'declined',
    Failed: 'failed'
} as const;
export type StartGroupWorkState = typeof StartGroupWorkState[keyof typeof StartGroupWorkState];

/**
 * 
 * @export
 * @interface StartProjectChatDto
 */
export interface StartProjectChatDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof StartProjectChatDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof StartProjectChatDto
     */
    model?: string;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof StartProjectChatDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof StartProjectChatDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof StartProjectChatDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof StartProjectChatDto
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof StartProjectChatDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof StartProjectChatDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof StartProjectChatDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartProjectChatDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartProjectChatDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
}


/**
 * 
 * @export
 * @interface StartRunsAs
 */
export interface StartRunsAs {
    /**
     * 
     * @type {string}
     * @memberof StartRunsAs
     */
    kind: StartRunsAsKindEnum;
    /**
     * The saved agent's id, the team's slug or the CLI
     * @type {string}
     * @memberof StartRunsAs
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof StartRunsAs
     */
    name: string;
    /**
     * The project's own worker: the call named nobody
     * @type {boolean}
     * @memberof StartRunsAs
     */
    byDefault: boolean;
    /**
     * 
     * @type {string}
     * @memberof StartRunsAs
     */
    model: string | null;
    /**
     * 
     * @type {number}
     * @memberof StartRunsAs
     */
    members: number | null;
    /**
     * 
     * @type {string}
     * @memberof StartRunsAs
     */
    approval: string | null;
}


/**
 * @export
 */
export const StartRunsAsKindEnum = {
    Agent: 'agent',
    Team: 'team',
    Cli: 'cli'
} as const;
export type StartRunsAsKindEnum = typeof StartRunsAsKindEnum[keyof typeof StartRunsAsKindEnum];

/**
 * 
 * @export
 * @interface StartSavedAgentRunDto
 */
export interface StartSavedAgentRunDto {
    /**
     * 
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    runId?: string;
    /**
     * 
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    cwd: string;
    /**
     * 
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    prompt: string;
    /**
     * 
     * @type {Array<SendMessageDtoImagesInner>}
     * @memberof StartSavedAgentRunDto
     */
    images?: Array<SendMessageDtoImagesInner>;
    /**
     * 
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartSavedAgentRunDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * 
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof StartSavedAgentRunDto
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    projectId?: string | null;
    /**
     * `machine:<id>`: a machine of Settings → Machines. Absent: this Mac
     * @type {string}
     * @memberof StartSavedAgentRunDto
     */
    location?: string | null;
    /**
     * 
     * @type {TeamOverlayMemberSettings}
     * @memberof StartSavedAgentRunDto
     */
    settings?: TeamOverlayMemberSettings;
}
/**
 * 
 * @export
 * @interface StartScheduleFireDto
 */
export interface StartScheduleFireDto {
    /**
     * 
     * @type {string}
     * @memberof StartScheduleFireDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof StartScheduleFireDto
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof StartScheduleFireDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartScheduleFireDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartScheduleFireDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * 
     * @type {string}
     * @memberof StartScheduleFireDto
     */
    branch: string | null;
    /**
     * The project folder the worktree was cut from: refused once the schedule's project has another
     * @type {string}
     * @memberof StartScheduleFireDto
     */
    folder: string;
    /**
     * Whether it was made ready for another machine, with no worktree cut: handed out again once its agent works in another place
     * @type {boolean}
     * @memberof StartScheduleFireDto
     */
    elsewhere: boolean;
    /**
     * Whether the Mac shows a 12-hour clock, which the chat's title and first row name the run's time in
     * @type {boolean}
     * @memberof StartScheduleFireDto
     */
    twelveHourClock?: boolean;
}
/**
 * 
 * @export
 * @interface StartShareSignInDto
 */
export interface StartShareSignInDto {
    /**
     * 
     * @type {string}
     * @memberof StartShareSignInDto
     */
    destinationId: string;
}
/**
 * 
 * @export
 * @interface StartSystemAnalysisDto
 */
export interface StartSystemAnalysisDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof StartSystemAnalysisDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof StartSystemAnalysisDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof StartSystemAnalysisDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof StartSystemAnalysisDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof StartSystemAnalysisDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof StartSystemAnalysisDto
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof StartSystemAnalysisDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof StartSystemAnalysisDto
     */
    configDir?: string;
    /**
     * The user's focus or extra instructions for this analysis
     * @type {string}
     * @memberof StartSystemAnalysisDto
     */
    focus?: string;
    /**
     * 
     * @type {string}
     * @memberof StartSystemAnalysisDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartSystemAnalysisDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartSystemAnalysisDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * 
     * @type {number}
     * @memberof StartSystemAnalysisDto
     */
    days: number;
    /**
     * 
     * @type {number}
     * @memberof StartSystemAnalysisDto
     */
    maxThreads?: number;
}


/**
 * 
 * @export
 * @interface StartTaskRunDto
 */
export interface StartTaskRunDto {
    /**
     * The branch the card's worktree has checked out; absent when the run works in the card's folder itself, or continues an attached thread
     * @type {string}
     * @memberof StartTaskRunDto
     */
    branch?: string;
    /**
     * The folder that worktree was cut from, or whose checkout the run works in: refused once the card, or else its project, names another. Absent when the card goes on in the worktree it already had
     * @type {string}
     * @memberof StartTaskRunDto
     */
    folder?: string;
    /**
     * Whether the caller cut no worktree because the card works in its folder's current checkout; refused when the card now says otherwise
     * @type {boolean}
     * @memberof StartTaskRunDto
     */
    checkout?: boolean;
    /**
     * Whether the user was shown the threads at work and the uncommitted changes in that checkout and started anyway; ignored for the autopilot
     * @type {boolean}
     * @memberof StartTaskRunDto
     */
    checkoutConfirmed?: boolean;
    /**
     * 
     * @type {TaskStatus}
     * @memberof StartTaskRunDto
     */
    from: TaskStatus;
    /**
     * 
     * @type {string}
     * @memberof StartTaskRunDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof StartTaskRunDto
     */
    startDirty?: boolean;
    /**
     * Extra instructions for this one press, on top of the card
     * @type {string}
     * @memberof StartTaskRunDto
     */
    prompt?: string;
    /**
     * 
     * @type {AgentKind}
     * @memberof StartTaskRunDto
     */
    agentKind?: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof StartTaskRunDto
     */
    model?: string;
    /**
     * 
     * @type {string}
     * @memberof StartTaskRunDto
     */
    effort?: string;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof StartTaskRunDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof StartTaskRunDto
     */
    configDir?: string;
    /**
     * Run this press through a team instead of a single agent; outranks every agent field above
     * @type {string}
     * @memberof StartTaskRunDto
     */
    teamSlug?: string;
    /**
     * Run this press as a saved agent; outranks the CLI fields above
     * @type {string}
     * @memberof StartTaskRunDto
     */
    agentId?: string;
    /**
     * 
     * @type {string}
     * @memberof StartTaskRunDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartTaskRunDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartTaskRunDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * Who pressed Run — `user` (default) or the `autopilot` timer, which is held to the project cap, the failure breaker and a forced approval mode
     * @type {string}
     * @memberof StartTaskRunDto
     */
    startedBy?: StartTaskRunDtoStartedByEnum;
}


/**
 * @export
 */
export const StartTaskRunDtoStartedByEnum = {
    User: 'user',
    Autopilot: 'autopilot',
    Manager: 'manager'
} as const;
export type StartTaskRunDtoStartedByEnum = typeof StartTaskRunDtoStartedByEnum[keyof typeof StartTaskRunDtoStartedByEnum];

/**
 * 
 * @export
 * @interface StartTeamChatDto
 */
export interface StartTeamChatDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof StartTeamChatDto
     */
    agentKind: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof StartTeamChatDto
     */
    model?: string;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof StartTeamChatDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof StartTeamChatDto
     */
    effort?: string;
    /**
     * 
     * @type {string}
     * @memberof StartTeamChatDto
     */
    contextWindow?: string;
    /**
     * 
     * @type {number}
     * @memberof StartTeamChatDto
     */
    autoCompactPercent?: number;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof StartTeamChatDto
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof StartTeamChatDto
     */
    configDir?: string;
    /**
     * 
     * @type {string}
     * @memberof StartTeamChatDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartTeamChatDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartTeamChatDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
}


/**
 * 
 * @export
 * @interface StartThreadRunDto
 */
export interface StartThreadRunDto {
    /**
     * 
     * @type {string}
     * @memberof StartThreadRunDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof StartThreadRunDto
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof StartThreadRunDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartThreadRunDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartThreadRunDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
}
/**
 * 
 * @export
 * @interface StartTriggerRunDto
 */
export interface StartTriggerRunDto {
    /**
     * 
     * @type {string}
     * @memberof StartTriggerRunDto
     */
    startSha?: string;
    /**
     * 
     * @type {boolean}
     * @memberof StartTriggerRunDto
     */
    startDirty?: boolean;
    /**
     * 
     * @type {string}
     * @memberof StartTriggerRunDto
     */
    customInstructions?: string;
    /**
     * 
     * @type {string}
     * @memberof StartTriggerRunDto
     */
    replyLanguage?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: boolean; }; }}
     * @memberof StartTriggerRunDto
     */
    agentOptions?: { [key: string]: { [key: string]: boolean; }; };
    /**
     * 
     * @type {string}
     * @memberof StartTriggerRunDto
     */
    branch: string | null;
}
/**
 * 
 * @export
 * @interface StopDetachedProcessesDto
 */
export interface StopDetachedProcessesDto {
    /**
     * 
     * @type {Array<number>}
     * @memberof StopDetachedProcessesDto
     */
    pids?: Array<number>;
    /**
     * monitors to stop; each ends `stopped`, and its agent hears of it on its next turn — a called agent is woken with it
     * @type {Array<string>}
     * @memberof StopDetachedProcessesDto
     */
    monitorIds?: Array<string>;
}
/**
 * 
 * @export
 * @interface StoppedDetachedProcessesDto
 */
export interface StoppedDetachedProcessesDto {
    /**
     * 
     * @type {Array<number>}
     * @memberof StoppedDetachedProcessesDto
     */
    stoppedPids: Array<number>;
    /**
     * 
     * @type {Array<string>}
     * @memberof StoppedDetachedProcessesDto
     */
    stoppedMonitorIds: Array<string>;
}
/**
 * 
 * @export
 * @interface StoppedResourceAlertCommandDto
 */
export interface StoppedResourceAlertCommandDto {
    /**
     * 
     * @type {Array<number>}
     * @memberof StoppedResourceAlertCommandDto
     */
    stoppedPids: Array<number>;
}
/**
 * 
 * @export
 * @interface StorageArchivedPeriod
 */
export interface StorageArchivedPeriod {
    /**
     * 
     * @type {number}
     * @memberof StorageArchivedPeriod
     */
    days: number | null;
    /**
     * How many chats were archived at or before the cutoff
     * @type {number}
     * @memberof StorageArchivedPeriod
     */
    count: number;
    /**
     * The cutoff, posted back to delete exactly what was counted
     * @type {string}
     * @memberof StorageArchivedPeriod
     */
    archivedBefore: string;
}
/**
 * 
 * @export
 * @interface StorageCleanDto
 */
export interface StorageCleanDto {
    /**
     * 
     * @type {StorageCleanTarget}
     * @memberof StorageCleanDto
     */
    target: StorageCleanTarget;
    /**
     * Required for archivedChats: delete those archived at or before this instant
     * @type {string}
     * @memberof StorageCleanDto
     */
    archivedBefore?: string;
}


/**
 * 
 * @export
 * @interface StorageCleanOption
 */
export interface StorageCleanOption {
    /**
     * 
     * @type {StorageCleanTarget}
     * @memberof StorageCleanOption
     */
    target: StorageCleanTarget;
    /**
     * How many chats, files or folders it removes
     * @type {number}
     * @memberof StorageCleanOption
     */
    count: number;
    /**
     * 
     * @type {number}
     * @memberof StorageCleanOption
     */
    bytes: number | null;
}



/**
 * 
 * @export
 */
export const StorageCleanTarget = {
    ArchivedChats: 'archivedChats',
    CompactDatabase: 'compactDatabase',
    OrphanChatFiles: 'orphanChatFiles',
    OrphanTaskFiles: 'orphanTaskFiles',
    TeamBackups: 'teamBackups',
    Logs: 'logs',
    Leftovers: 'leftovers',
    SettingsCopies: 'settingsCopies'
} as const;
export type StorageCleanTarget = typeof StorageCleanTarget[keyof typeof StorageCleanTarget];

/**
 * 
 * @export
 * @interface StorageEntry
 */
export interface StorageEntry {
    /**
     * The path under the data folder
     * @type {string}
     * @memberof StorageEntry
     */
    name: string;
    /**
     * Space it takes on disk
     * @type {number}
     * @memberof StorageEntry
     */
    bytes: number;
}
/**
 * 
 * @export
 * @interface StorageGroup
 */
export interface StorageGroup {
    /**
     * 
     * @type {string}
     * @memberof StorageGroup
     */
    id: StorageGroupIdEnum;
    /**
     * 
     * @type {number}
     * @memberof StorageGroup
     */
    bytes: number;
    /**
     * 
     * @type {Array<StorageEntry>}
     * @memberof StorageGroup
     */
    entries: Array<StorageEntry>;
    /**
     * 
     * @type {Array<StorageCleanOption>}
     * @memberof StorageGroup
     */
    clean: Array<StorageCleanOption>;
}


/**
 * @export
 */
export const StorageGroupIdEnum = {
    Database: 'database',
    SearchIndex: 'searchIndex',
    ChatFiles: 'chatFiles',
    AgentSessions: 'agentSessions',
    TaskFiles: 'taskFiles',
    Teams: 'teams',
    TeamBackups: 'teamBackups',
    Plugins: 'plugins',
    McpServers: 'mcpServers',
    Logs: 'logs',
    Caches: 'caches',
    AppState: 'appState',
    Leftovers: 'leftovers',
    SettingsCopies: 'settingsCopies'
} as const;
export type StorageGroupIdEnum = typeof StorageGroupIdEnum[keyof typeof StorageGroupIdEnum];

/**
 * 
 * @export
 * @interface StorageJob
 */
export interface StorageJob {
    /**
     * 
     * @type {StorageCleanTarget}
     * @memberof StorageJob
     */
    target: StorageCleanTarget;
    /**
     * 
     * @type {string}
     * @memberof StorageJob
     */
    state: StorageJobStateEnum;
    /**
     * 
     * @type {string}
     * @memberof StorageJob
     */
    startedAt: string;
    /**
     * 
     * @type {string}
     * @memberof StorageJob
     */
    finishedAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof StorageJob
     */
    removed: number;
    /**
     * 
     * @type {number}
     * @memberof StorageJob
     */
    freedBytes: number | null;
    /**
     * 
     * @type {string}
     * @memberof StorageJob
     */
    error: string | null;
}


/**
 * @export
 */
export const StorageJobStateEnum = {
    Scheduled: 'scheduled',
    Running: 'running',
    Done: 'done',
    Failed: 'failed'
} as const;
export type StorageJobStateEnum = typeof StorageJobStateEnum[keyof typeof StorageJobStateEnum];

/**
 * 
 * @export
 * @interface StorageJobReadDto
 */
export interface StorageJobReadDto {
    /**
     * 
     * @type {StorageJob}
     * @memberof StorageJobReadDto
     */
    job: StorageJob | null;
}
/**
 * 
 * @export
 * @interface StorageUsageDto
 */
export interface StorageUsageDto {
    /**
     * The data folder every entry is under
     * @type {string}
     * @memberof StorageUsageDto
     */
    root: string;
    /**
     * 
     * @type {string}
     * @memberof StorageUsageDto
     */
    scannedAt: string;
    /**
     * 
     * @type {Array<StorageGroup>}
     * @memberof StorageUsageDto
     */
    groups: Array<StorageGroup>;
    /**
     * 
     * @type {StorageUsageDtoChats}
     * @memberof StorageUsageDto
     */
    chats: StorageUsageDtoChats;
    /**
     * Top-level names the daemon does not own — the desktop app's own files, measured by Electron main
     * @type {Array<string>}
     * @memberof StorageUsageDto
     */
    unclaimed: Array<string>;
    /**
     * 
     * @type {StorageJob}
     * @memberof StorageUsageDto
     */
    job: StorageJob | null;
}
/**
 * 
 * @export
 * @interface StorageUsageDtoChats
 */
export interface StorageUsageDtoChats {
    /**
     * 
     * @type {number}
     * @memberof StorageUsageDtoChats
     */
    active: number;
    /**
     * 
     * @type {number}
     * @memberof StorageUsageDtoChats
     */
    archived: number;
    /**
     * 
     * @type {Array<StorageArchivedPeriod>}
     * @memberof StorageUsageDtoChats
     */
    archivedPeriods: Array<StorageArchivedPeriod>;
}
/**
 * 
 * @export
 * @interface SuggestedRepliesConfigAckDto
 */
export interface SuggestedRepliesConfigAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof SuggestedRepliesConfigAckDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigAckDto
     */
    writer: SuggestedRepliesConfigAckDtoWriterEnum | null;
    /**
     * 
     * @type {SuggestedRepliesConfigAckDtoChosen}
     * @memberof SuggestedRepliesConfigAckDto
     */
    chosen: SuggestedRepliesConfigAckDtoChosen | null;
}


/**
 * @export
 */
export const SuggestedRepliesConfigAckDtoWriterEnum = {
    Chosen: 'chosen',
    Thread: 'thread',
    Light: 'light'
} as const;
export type SuggestedRepliesConfigAckDtoWriterEnum = typeof SuggestedRepliesConfigAckDtoWriterEnum[keyof typeof SuggestedRepliesConfigAckDtoWriterEnum];

/**
 * 
 * @export
 * @interface SuggestedRepliesConfigAckDtoChosen
 */
export interface SuggestedRepliesConfigAckDtoChosen {
    /**
     * 
     * @type {AgentKind}
     * @memberof SuggestedRepliesConfigAckDtoChosen
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigAckDtoChosen
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigAckDtoChosen
     */
    effort: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof SuggestedRepliesConfigAckDtoChosen
     */
    modelParameters: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigAckDtoChosen
     */
    configDir: string | null;
}


/**
 * 
 * @export
 * @interface SuggestedRepliesConfigDto
 */
export interface SuggestedRepliesConfigDto {
    /**
     * 
     * @type {boolean}
     * @memberof SuggestedRepliesConfigDto
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigDto
     */
    writer: SuggestedRepliesConfigDtoWriterEnum | null;
    /**
     * 
     * @type {SuggestedRepliesConfigDtoChosen}
     * @memberof SuggestedRepliesConfigDto
     */
    chosen: SuggestedRepliesConfigDtoChosen | null;
}


/**
 * @export
 */
export const SuggestedRepliesConfigDtoWriterEnum = {
    Chosen: 'chosen',
    Thread: 'thread',
    Light: 'light'
} as const;
export type SuggestedRepliesConfigDtoWriterEnum = typeof SuggestedRepliesConfigDtoWriterEnum[keyof typeof SuggestedRepliesConfigDtoWriterEnum];

/**
 * 
 * @export
 * @interface SuggestedRepliesConfigDtoChosen
 */
export interface SuggestedRepliesConfigDtoChosen {
    /**
     * 
     * @type {AgentKind}
     * @memberof SuggestedRepliesConfigDtoChosen
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigDtoChosen
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigDtoChosen
     */
    effort?: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof SuggestedRepliesConfigDtoChosen
     */
    modelParameters?: { [key: string]: string; };
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesConfigDtoChosen
     */
    configDir: string | null;
}


/**
 * 
 * @export
 * @interface SuggestedRepliesStatusDto
 */
export interface SuggestedRepliesStatusDto {
    /**
     * whether replies can be suggested, or why none is; `no_writer`: no CLI on this Mac answers a one-off question
     * @type {string}
     * @memberof SuggestedRepliesStatusDto
     */
    state: SuggestedRepliesStatusDtoStateEnum;
    /**
     * true when only the user can put it right, in Settings
     * @type {boolean}
     * @memberof SuggestedRepliesStatusDto
     */
    needsUser: boolean;
    /**
     * 
     * @type {AgentKind}
     * @memberof SuggestedRepliesStatusDto
     */
    agent: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesStatusDto
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof SuggestedRepliesStatusDto
     */
    modelName: string | null;
    /**
     * 
     * @type {BackgroundHold}
     * @memberof SuggestedRepliesStatusDto
     */
    hold: BackgroundHold | null;
    /**
     * 
     * @type {BackgroundStandIn}
     * @memberof SuggestedRepliesStatusDto
     */
    standIn: BackgroundStandIn | null;
}


/**
 * @export
 */
export const SuggestedRepliesStatusDtoStateEnum = {
    Off: 'off',
    Ready: 'ready',
    NoModel: 'no_model',
    ModelMissing: 'model_missing',
    SignedOut: 'signed_out',
    NotInstalled: 'not_installed',
    CannotAsk: 'cannot_ask',
    NotAnswering: 'not_answering',
    NoWriter: 'no_writer'
} as const;
export type SuggestedRepliesStatusDtoStateEnum = typeof SuggestedRepliesStatusDtoStateEnum[keyof typeof SuggestedRepliesStatusDtoStateEnum];

/**
 * 
 * @export
 * @interface SuggestedReplyDto
 */
export interface SuggestedReplyDto {
    /**
     * 
     * @type {string}
     * @memberof SuggestedReplyDto
     */
    status: SuggestedReplyDtoStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof SuggestedReplyDto
     */
    id: string | null;
    /**
     * 
     * @type {string}
     * @memberof SuggestedReplyDto
     */
    text: string | null;
    /**
     * 
     * @type {string}
     * @memberof SuggestedReplyDto
     */
    reason: SuggestedReplyDtoReasonEnum | null;
    /**
     * 
     * @type {number}
     * @memberof SuggestedReplyDto
     */
    afterSeq: number | null;
}


/**
 * @export
 */
export const SuggestedReplyDtoStatusEnum = {
    Ready: 'ready',
    None: 'none'
} as const;
export type SuggestedReplyDtoStatusEnum = typeof SuggestedReplyDtoStatusEnum[keyof typeof SuggestedReplyDtoStatusEnum];

/**
 * @export
 */
export const SuggestedReplyDtoReasonEnum = {
    Off: 'off',
    NoModel: 'no_model',
    ModelMissing: 'model_missing',
    SignedOut: 'signed_out',
    NotInstalled: 'not_installed',
    CannotAsk: 'cannot_ask',
    NotAnswering: 'not_answering',
    Dismissed: 'dismissed',
    Working: 'working',
    CardOpen: 'card_open',
    Failed: 'failed',
    Stopped: 'stopped',
    Archived: 'archived',
    NoAnswerYet: 'no_answer_yet',
    ForeignRun: 'foreign_run',
    HiddenRun: 'hidden_run',
    UnsupportedAgent: 'unsupported_agent',
    NearLimit: 'near_limit',
    Capped: 'capped',
    Busy: 'busy',
    Resting: 'resting',
    LowChance: 'low_chance',
    Nothing: 'nothing'
} as const;
export type SuggestedReplyDtoReasonEnum = typeof SuggestedReplyDtoReasonEnum[keyof typeof SuggestedReplyDtoReasonEnum];

/**
 * 
 * @export
 * @interface SuggestedReplyFiguresDto
 */
export interface SuggestedReplyFiguresDto {
    /**
     * 
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    days: number;
    /**
     * guesses the model wrote, most of them not sure enough to show
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    written: number;
    /**
     * 
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    shown: number;
    /**
     * 
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    used: number;
    /**
     * 
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    sentAsIs: number;
    /**
     * 
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    estimatedCostUsd: number | null;
    /**
     * true while fewer are asked for, the last ones having gone unused
     * @type {boolean}
     * @memberof SuggestedReplyFiguresDto
     */
    resting: boolean;
    /**
     * how many unused in a row make fewer be asked for
     * @type {number}
     * @memberof SuggestedReplyFiguresDto
     */
    unusedBeforeRest: number;
}
/**
 * 
 * @export
 * @interface SuggestedReplyReportedDto
 */
export interface SuggestedReplyReportedDto {
    /**
     * false when the reply is no longer held, or this outcome of it was counted before
     * @type {boolean}
     * @memberof SuggestedReplyReportedDto
     */
    counted: boolean;
}
/**
 * 
 * @export
 * @interface SurfaceDto
 */
export interface SurfaceDto {
    /**
     * 
     * @type {string}
     * @memberof SurfaceDto
     */
    surfaceId: string;
    /**
     * 
     * @type {number}
     * @memberof SurfaceDto
     */
    version: number;
    /**
     * 
     * @type {string}
     * @memberof SurfaceDto
     */
    title: string | null;
    /**
     * 
     * @type {Array<{ [key: string]: any; }>}
     * @memberof SurfaceDto
     */
    components: Array<{ [key: string]: any; }>;
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof SurfaceDto
     */
    dataModel: { [key: string]: any; };
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof SurfaceDto
     */
    drafts: { [key: string]: any; };
    /**
     * 
     * @type {Array<string>}
     * @memberof SurfaceDto
     */
    agentWrites: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof SurfaceDto
     */
    overriddenDrafts: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof SurfaceDto
     */
    oneShotPressed: Array<string>;
    /**
     * 
     * @type {boolean}
     * @memberof SurfaceDto
     */
    removed: boolean;
    /**
     * 
     * @type {SurfacePublisher}
     * @memberof SurfaceDto
     */
    publisher: SurfacePublisher;
    /**
     * 
     * @type {{ [key: string]: SurfaceMedia; }}
     * @memberof SurfaceDto
     */
    media: { [key: string]: SurfaceMedia; };
}
/**
 * 
 * @export
 * @interface SurfaceIndexEntry
 */
export interface SurfaceIndexEntry {
    /**
     * 
     * @type {string}
     * @memberof SurfaceIndexEntry
     */
    surfaceId: string;
    /**
     * 
     * @type {number}
     * @memberof SurfaceIndexEntry
     */
    version: number;
    /**
     * 
     * @type {number}
     * @memberof SurfaceIndexEntry
     */
    firstSeq: number;
    /**
     * 
     * @type {boolean}
     * @memberof SurfaceIndexEntry
     */
    removed: boolean;
    /**
     * 
     * @type {SurfacePublisher}
     * @memberof SurfaceIndexEntry
     */
    publisher: SurfacePublisher;
}
/**
 * 
 * @export
 * @interface SurfaceMedia
 */
export interface SurfaceMedia {
    /**
     * 
     * @type {string}
     * @memberof SurfaceMedia
     */
    mediaType: string;
    /**
     * 
     * @type {string}
     * @memberof SurfaceMedia
     */
    source: string | null;
}
/**
 * 
 * @export
 * @interface SurfaceMediaDataDto
 */
export interface SurfaceMediaDataDto {
    /**
     * 
     * @type {string}
     * @memberof SurfaceMediaDataDto
     */
    file: string;
    /**
     * 
     * @type {string}
     * @memberof SurfaceMediaDataDto
     */
    mediaType: string;
    /**
     * 
     * @type {string}
     * @memberof SurfaceMediaDataDto
     */
    data: string;
}
/**
 * 
 * @export
 * @interface SurfacePublisher
 */
export interface SurfacePublisher {
    /**
     * 
     * @type {string}
     * @memberof SurfacePublisher
     */
    memberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof SurfacePublisher
     */
    agentLabel: string | null;
}
/**
 * 
 * @export
 * @interface SweepArchivedDto
 */
export interface SweepArchivedDto {
    /**
     * Delete chats archived at least this many days ago
     * @type {number}
     * @memberof SweepArchivedDto
     */
    olderThanDays: number;
}
/**
 * 
 * @export
 * @interface SweptArchivedDto
 */
export interface SweptArchivedDto {
    /**
     * Archived chats permanently deleted by this sweep
     * @type {number}
     * @memberof SweptArchivedDto
     */
    deleted: number;
}
/**
 * 
 * @export
 * @interface SyncErased
 */
export interface SyncErased {
    /**
     * What chats here wrote and a Mac let go has not got, such as "2 notes": it is kept
     * @type {Array<string>}
     * @memberof SyncErased
     */
    unreturned: Array<string>;
    /**
     * What could not be taken out or put back
     * @type {Array<string>}
     * @memberof SyncErased
     */
    left: Array<string>;
}
/**
 * 
 * @export
 * @interface SyncGivenDto
 */
export interface SyncGivenDto {
    /**
     * 
     * @type {{ [key: string]: any; }}
     * @memberof SyncGivenDto
     */
    given: { [key: string]: any; };
}
/**
 * 
 * @export
 * @interface SystemAnalysisListDto
 */
export interface SystemAnalysisListDto {
    /**
     * 
     * @type {Array<SystemAnalysisRow>}
     * @memberof SystemAnalysisListDto
     */
    analyses: Array<SystemAnalysisRow>;
    /**
     * 
     * @type {string}
     * @memberof SystemAnalysisListDto
     */
    next: string | null;
}
/**
 * 
 * @export
 * @interface SystemAnalysisRow
 */
export interface SystemAnalysisRow {
    /**
     * 
     * @type {CommandCenterCardRun}
     * @memberof SystemAnalysisRow
     */
    run: CommandCenterCardRun;
    /**
     * 
     * @type {SystemPeriod}
     * @memberof SystemAnalysisRow
     */
    period: SystemPeriod | null;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisRow
     */
    threadsRead: number;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisRow
     */
    proposals: number;
    /**
     * 
     * @type {SystemAnalysisStatus}
     * @memberof SystemAnalysisRow
     */
    status: SystemAnalysisStatus;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisRow
     */
    filed: number;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisRow
     */
    started: number;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisRow
     */
    applied: number;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisRow
     */
    failed: number;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisRow
     */
    costUsd: number | null;
}


/**
 * 
 * @export
 * @interface SystemAnalysisScope
 */
export interface SystemAnalysisScope {
    /**
     * 
     * @type {SystemPeriod}
     * @memberof SystemAnalysisScope
     */
    period: SystemPeriod;
    /**
     * 
     * @type {SystemDigestTotals}
     * @memberof SystemAnalysisScope
     */
    totals: SystemDigestTotals;
    /**
     * 
     * @type {Array<DigestThread>}
     * @memberof SystemAnalysisScope
     */
    threads: Array<DigestThread>;
    /**
     * 
     * @type {number}
     * @memberof SystemAnalysisScope
     */
    maxThreads: number;
}
/**
 * 
 * @export
 * @interface SystemAnalysisScopeAnswerDto
 */
export interface SystemAnalysisScopeAnswerDto {
    /**
     * 
     * @type {string}
     * @memberof SystemAnalysisScopeAnswerDto
     */
    readingId: string;
    /**
     * 
     * @type {SystemAnalysisScope}
     * @memberof SystemAnalysisScopeAnswerDto
     */
    scope: SystemAnalysisScope | null;
}

/**
 * 
 * @export
 */
export const SystemAnalysisStatus = {
    Running: 'running',
    Waiting: 'waiting',
    Filed: 'filed',
    Started: 'started',
    Kept: 'kept',
    Applied: 'applied',
    Empty: 'empty',
    Stopped: 'stopped',
    Failed: 'failed'
} as const;
export type SystemAnalysisStatus = typeof SystemAnalysisStatus[keyof typeof SystemAnalysisStatus];

/**
 * 
 * @export
 * @interface SystemApplyDto
 */
export interface SystemApplyDto {
    /**
     * 
     * @type {number}
     * @memberof SystemApplyDto
     */
    cardSeq: number;
    /**
     * 
     * @type {Array<string>}
     * @memberof SystemApplyDto
     */
    ids: Array<string>;
    /**
     * 
     * @type {SystemApplyDtoSystemApplyAction}
     * @memberof SystemApplyDto
     */
    action: SystemApplyDtoSystemApplyAction;
    /**
     * 
     * @type {string}
     * @memberof SystemApplyDto
     */
    projectId?: string;
    /**
     * 
     * @type {string}
     * @memberof SystemApplyDto
     */
    clientMessageId: string;
}



/**
 * 
 * @export
 */
export const SystemApplyDtoSystemApplyAction = {
    Cards: 'cards',
    Implement: 'implement',
    Report: 'report'
} as const;
export type SystemApplyDtoSystemApplyAction = typeof SystemApplyDtoSystemApplyAction[keyof typeof SystemApplyDtoSystemApplyAction];

/**
 * 
 * @export
 * @interface SystemApplyOutcome
 */
export interface SystemApplyOutcome {
    /**
     * 
     * @type {string}
     * @memberof SystemApplyOutcome
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof SystemApplyOutcome
     */
    status: SystemApplyOutcomeStatusEnum;
    /**
     * 
     * @type {string}
     * @memberof SystemApplyOutcome
     */
    taskId?: string;
    /**
     * 
     * @type {string}
     * @memberof SystemApplyOutcome
     */
    identifier?: string;
    /**
     * 
     * @type {string}
     * @memberof SystemApplyOutcome
     */
    reason?: string;
}


/**
 * @export
 */
export const SystemApplyOutcomeStatusEnum = {
    Applied: 'applied',
    Skipped: 'skipped',
    Failed: 'failed'
} as const;
export type SystemApplyOutcomeStatusEnum = typeof SystemApplyOutcomeStatusEnum[keyof typeof SystemApplyOutcomeStatusEnum];

/**
 * 
 * @export
 * @interface SystemApplyResultDto
 */
export interface SystemApplyResultDto {
    /**
     * 
     * @type {CallMessagesDtoLatestTool}
     * @memberof SystemApplyResultDto
     */
    apply: CallMessagesDtoLatestTool | null;
    /**
     * 
     * @type {Array<SystemApplyOutcome>}
     * @memberof SystemApplyResultDto
     */
    outcomes: Array<SystemApplyOutcome>;
}

/**
 * 
 * @export
 */
export const SystemChatKind = {
    ThreadAnalysis: 'thread_analysis',
    TeamAnalysis: 'team_analysis',
    SystemAnalysis: 'system_analysis',
    Builder: 'builder',
    Project: 'project'
} as const;
export type SystemChatKind = typeof SystemChatKind[keyof typeof SystemChatKind];

/**
 * 
 * @export
 * @interface SystemChatLookupDto
 */
export interface SystemChatLookupDto {
    /**
     * 
     * @type {ThreadOverviewDtoAnalysisAnalysis}
     * @memberof SystemChatLookupDto
     */
    chat: ThreadOverviewDtoAnalysisAnalysis | null;
}
/**
 * 
 * @export
 * @interface SystemDigestTotals
 */
export interface SystemDigestTotals {
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotals
     */
    threadsInPeriod?: number;
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotals
     */
    threadsWithSignals: number;
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotals
     */
    flags: number;
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotals
     */
    failedToolCalls: number;
    /**
     * 
     * @type {FailedToolCallsByKind}
     * @memberof SystemDigestTotals
     */
    failedToolCallsByKind?: FailedToolCallsByKind;
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotals
     */
    geniroToolErrorGroups?: number;
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotals
     */
    systemThreads: number;
    /**
     * 
     * @type {SystemDigestTotalsToolUsage}
     * @memberof SystemDigestTotals
     */
    toolUsage?: SystemDigestTotalsToolUsage;
}
/**
 * 
 * @export
 * @interface SystemDigestTotalsToolUsage
 */
export interface SystemDigestTotalsToolUsage {
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotalsToolUsage
     */
    subjects: number;
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotalsToolUsage
     */
    calls: number;
    /**
     * 
     * @type {number}
     * @memberof SystemDigestTotalsToolUsage
     */
    neverCalled: number;
}
/**
 * 
 * @export
 * @interface SystemPeriod
 */
export interface SystemPeriod {
    /**
     * 
     * @type {string}
     * @memberof SystemPeriod
     */
    from: string;
    /**
     * 
     * @type {string}
     * @memberof SystemPeriod
     */
    to: string;
    /**
     * 
     * @type {number}
     * @memberof SystemPeriod
     */
    days: number;
}
/**
 * 
 * @export
 * @interface TakeIssuesRequestDto
 */
export interface TakeIssuesRequestDto {
    /**
     * 
     * @type {string}
     * @memberof TakeIssuesRequestDto
     */
    projectId: string;
    /**
     * 
     * @type {TrackerConnectionRef}
     * @memberof TakeIssuesRequestDto
     */
    connection: TrackerConnectionRef;
    /**
     * 
     * @type {Array<string>}
     * @memberof TakeIssuesRequestDto
     */
    issueIds: Array<string>;
}
/**
 * 
 * @export
 * @interface TakenIssue
 */
export interface TakenIssue {
    /**
     * 
     * @type {string}
     * @memberof TakenIssue
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof TakenIssue
     */
    taskId: string;
    /**
     * 
     * @type {string}
     * @memberof TakenIssue
     */
    issueKey: string;
}
/**
 * 
 * @export
 * @interface TakenIssuesDto
 */
export interface TakenIssuesDto {
    /**
     * 
     * @type {Array<TakenIssue>}
     * @memberof TakenIssuesDto
     */
    added: Array<TakenIssue>;
    /**
     * Already on this board: nothing was changed
     * @type {Array<TakenIssue>}
     * @memberof TakenIssuesDto
     */
    already: Array<TakenIssue>;
    /**
     * 
     * @type {Array<TakenIssuesDtoFailedInner>}
     * @memberof TakenIssuesDto
     */
    failed: Array<TakenIssuesDtoFailedInner>;
}
/**
 * 
 * @export
 * @interface TakenIssuesDtoFailedInner
 */
export interface TakenIssuesDtoFailedInner {
    /**
     * 
     * @type {string}
     * @memberof TakenIssuesDtoFailedInner
     */
    id: string;
    /**
     * 
     * @type {TrackerFailureCode}
     * @memberof TakenIssuesDtoFailedInner
     */
    code: TrackerFailureCode;
}


/**
 * 
 * @export
 * @interface TaskAttachment
 */
export interface TaskAttachment {
    /**
     * The absolute path this file is referenced by
     * @type {string}
     * @memberof TaskAttachment
     */
    path: string;
    /**
     * What to call it — the file’s own name
     * @type {string}
     * @memberof TaskAttachment
     */
    name: string;
}
/**
 * 
 * @export
 * @interface TaskAwaitingMergeDto
 */
export interface TaskAwaitingMergeDto {
    /**
     * 
     * @type {string}
     * @memberof TaskAwaitingMergeDto
     */
    taskId: string;
    /**
     * 
     * @type {string}
     * @memberof TaskAwaitingMergeDto
     */
    projectId: string;
    /**
     * For the watcher’s own log lines
     * @type {string}
     * @memberof TaskAwaitingMergeDto
     */
    title: string;
    /**
     * Every pull request this card’s run opened, oldest first
     * @type {Array<RunPullRequest>}
     * @memberof TaskAwaitingMergeDto
     */
    pullRequests: Array<RunPullRequest>;
    /**
     * 
     * @type {string}
     * @memberof TaskAwaitingMergeDto
     */
    lastDoneAt: string | null;
}
/**
 * 
 * @export
 * @interface TaskBlocker
 */
export interface TaskBlocker {
    /**
     * 
     * @type {string}
     * @memberof TaskBlocker
     */
    id: string;
    /**
     * 
     * @type {number}
     * @memberof TaskBlocker
     */
    number: number | null;
    /**
     * 
     * @type {string}
     * @memberof TaskBlocker
     */
    title: string;
    /**
     * 
     * @type {TaskStatus}
     * @memberof TaskBlocker
     */
    status: TaskStatus;
}


/**
 * 
 * @export
 * @interface TaskDeletedDto
 */
export interface TaskDeletedDto {
    /**
     * True when the task row was removed
     * @type {boolean}
     * @memberof TaskDeletedDto
     */
    deleted: boolean;
}
/**
 * 
 * @export
 * @interface TaskDto
 */
export interface TaskDto {
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    projectId: string;
    /**
     * 
     * @type {TaskType}
     * @memberof TaskDto
     */
    type: TaskType;
    /**
     * 
     * @type {TaskParent}
     * @memberof TaskDto
     */
    parent: TaskParent | null;
    /**
     * 
     * @type {number}
     * @memberof TaskDto
     */
    step: number | null;
    /**
     * 
     * @type {TaskHandoff}
     * @memberof TaskDto
     */
    handoff: TaskHandoff | null;
    /**
     * 
     * @type {EpicSummary}
     * @memberof TaskDto
     */
    epic: EpicSummary | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    title: string;
    /**
     * 
     * @type {number}
     * @memberof TaskDto
     */
    number: number | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    description: string | null;
    /**
     * Files bound to this card, in the order they were attached
     * @type {Array<TaskFile>}
     * @memberof TaskDto
     */
    attachments: Array<TaskFile>;
    /**
     * 
     * @type {TaskStatus}
     * @memberof TaskDto
     */
    status: TaskStatus;
    /**
     * 
     * @type {Array<string>}
     * @memberof TaskDto
     */
    labels: Array<string>;
    /**
     * The cards of the same project this card waits on, in the order they were set; a deleted card is left out. The autopilot does not start this card until every one is done or canceled — a Run press still does
     * @type {Array<TaskBlocker>}
     * @memberof TaskDto
     */
    blockedBy: Array<TaskBlocker>;
    /**
     * 
     * @type {TaskSource}
     * @memberof TaskDto
     */
    source: TaskSource;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    sourceRef: string | null;
    /**
     * 
     * @type {TaskTracker}
     * @memberof TaskDto
     */
    tracker: TaskTracker | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    folder: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof TaskDto
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    model: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    contextWindow: string | null;
    /**
     * Every other model setting this card runs with, keyed by the CLI's own parameter id; {} means take the project's
     * @type {{ [key: string]: string; }}
     * @memberof TaskDto
     */
    modelParameters: { [key: string]: string; };
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof TaskDto
     */
    approval: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    configDir: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    teamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    agentId: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof TaskDto
     */
    createWorktree: boolean | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    location: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    branch: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    worktreePath: string | null;
    /**
     * 
     * @type {TaskRunPlace}
     * @memberof TaskDto
     */
    workplace: TaskRunPlace | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    runId: string | null;
    /**
     * Whether runId is a thread attach_task linked to this card, still not archived: it works in its own folder, so a Run press continues it there and no worktree is made for the card
     * @type {boolean}
     * @memberof TaskDto
     */
    runAttached: boolean;
    /**
     * 
     * @type {RunStatus}
     * @memberof TaskDto
     */
    attachedRunEnding: RunStatus | null;
    /**
     * 
     * @type {TaskDtoStartRequest}
     * @memberof TaskDto
     */
    startRequest: TaskDtoStartRequest | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    report: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    reportedAt: string | null;
    /**
     * Pull requests the task's run opened, oldest first, as captured from the agent output
     * @type {Array<RunPullRequest>}
     * @memberof TaskDto
     */
    pullRequests: Array<RunPullRequest>;
    /**
     * 
     * @type {TaskStageLine}
     * @memberof TaskDto
     */
    stage: TaskStageLine | null;
    /**
     * 
     * @type {GoalProofCount}
     * @memberof TaskDto
     */
    proof: GoalProofCount | null;
    /**
     * Order within the column, ascending and unique — gaps are expected, since a delete or a move leaves one and nothing renumbers
     * @type {number}
     * @memberof TaskDto
     */
    position: number;
    /**
     * How urgent this task is; 'none' until someone triages it
     * @type {TaskPriority}
     * @memberof TaskDto
     */
    priority: TaskPriority;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    dueDate: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof TaskDto
     */
    updatedAt: string;
}


/**
 * 
 * @export
 * @interface TaskDtoStartRequest
 */
export interface TaskDtoStartRequest {
    /**
     * 
     * @type {string}
     * @memberof TaskDtoStartRequest
     */
    requestedAt: string;
    /**
     * 
     * @type {string}
     * @memberof TaskDtoStartRequest
     */
    approvedAt: string | null;
}
/**
 * 
 * @export
 * @interface TaskExistingFolder
 */
export interface TaskExistingFolder {
    /**
     * 
     * @type {string}
     * @memberof TaskExistingFolder
     */
    folder: string;
    /**
     * 
     * @type {string}
     * @memberof TaskExistingFolder
     */
    worktreeOf: string | null;
    /**
     * 
     * @type {string}
     * @memberof TaskExistingFolder
     */
    branch: string | null;
}
/**
 * 
 * @export
 * @interface TaskFile
 */
export interface TaskFile {
    /**
     * Stable within this card, so a row can be removed
     * @type {string}
     * @memberof TaskFile
     */
    id: string;
    /**
     * The file’s own name, for the list
     * @type {string}
     * @memberof TaskFile
     */
    name: string;
    /**
     * Where it is on this machine
     * @type {string}
     * @memberof TaskFile
     */
    path: string;
    /**
     * 
     * @type {number}
     * @memberof TaskFile
     */
    bytes: number | null;
}
/**
 * 
 * @export
 * @interface TaskHandoff
 */
export interface TaskHandoff {
    /**
     * What this task changed
     * @type {string}
     * @memberof TaskHandoff
     */
    changed: string;
    /**
     * What the next tasks must follow
     * @type {string}
     * @memberof TaskHandoff
     */
    follow: string;
    /**
     * Where the work left the plan; empty when it did not
     * @type {string}
     * @memberof TaskHandoff
     */
    leftPlan: string;
}
/**
 * 
 * @export
 * @interface TaskParent
 */
export interface TaskParent {
    /**
     * 
     * @type {string}
     * @memberof TaskParent
     */
    id: string;
    /**
     * 
     * @type {number}
     * @memberof TaskParent
     */
    number: number | null;
    /**
     * 
     * @type {string}
     * @memberof TaskParent
     */
    title: string;
}

/**
 * 
 * @export
 */
export const TaskPriority = {
    None: 'none',
    Urgent: 'urgent',
    High: 'high',
    Medium: 'medium',
    Low: 'low'
} as const;
export type TaskPriority = typeof TaskPriority[keyof typeof TaskPriority];


/**
 * 
 * @export
 */
export const TaskRunPlace = {
    Worktree: 'worktree',
    Checkout: 'checkout',
    Folder: 'folder',
    Machine: 'machine'
} as const;
export type TaskRunPlace = typeof TaskRunPlace[keyof typeof TaskRunPlace];


/**
 * 
 * @export
 */
export const TaskSource = {
    Geniro: 'geniro',
    SystemAnalysis: 'system_analysis'
} as const;
export type TaskSource = typeof TaskSource[keyof typeof TaskSource];

/**
 * 
 * @export
 * @interface TaskStageLine
 */
export interface TaskStageLine {
    /**
     * 
     * @type {string}
     * @memberof TaskStageLine
     */
    title: string | null;
    /**
     * 
     * @type {number}
     * @memberof TaskStageLine
     */
    index: number;
    /**
     * 
     * @type {number}
     * @memberof TaskStageLine
     */
    total: number;
}

/**
 * 
 * @export
 */
export const TaskStatus = {
    Backlog: 'backlog',
    Todo: 'todo',
    InProgress: 'in_progress',
    InReview: 'in_review',
    Done: 'done',
    Failed: 'failed',
    Canceled: 'canceled'
} as const;
export type TaskStatus = typeof TaskStatus[keyof typeof TaskStatus];

/**
 * 
 * @export
 * @interface TaskTracker
 */
export interface TaskTracker {
    /**
     * 
     * @type {IssueTrackerKind}
     * @memberof TaskTracker
     */
    kind: IssueTrackerKind;
    /**
     * The issue key, ENG-142
     * @type {string}
     * @memberof TaskTracker
     */
    key: string;
    /**
     * 
     * @type {string}
     * @memberof TaskTracker
     */
    url: string | null;
    /**
     * 
     * @type {TaskTrackerStatus}
     * @memberof TaskTracker
     */
    status: TaskTrackerStatus | null;
    /**
     * When it was last read
     * @type {string}
     * @memberof TaskTracker
     */
    readAt: string;
    /**
     * The last read found no such issue, or no access to it
     * @type {boolean}
     * @memberof TaskTracker
     */
    missing: boolean;
    /**
     * The description was shortened or lost its markup
     * @type {boolean}
     * @memberof TaskTracker
     */
    cut: boolean;
}


/**
 * 
 * @export
 * @interface TaskTrackerStatus
 */
export interface TaskTrackerStatus {
    /**
     * 
     * @type {string}
     * @memberof TaskTrackerStatus
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof TaskTrackerStatus
     */
    kind: TaskTrackerStatusKindEnum;
}


/**
 * @export
 */
export const TaskTrackerStatusKindEnum = {
    Open: 'open',
    Started: 'started',
    Done: 'done',
    Canceled: 'canceled',
    Unknown: 'unknown'
} as const;
export type TaskTrackerStatusKindEnum = typeof TaskTrackerStatusKindEnum[keyof typeof TaskTrackerStatusKindEnum];


/**
 * 
 * @export
 */
export const TaskType = {
    Feature: 'feature',
    Improvement: 'improvement',
    Bug: 'bug',
    Task: 'task',
    Research: 'research',
    Epic: 'epic'
} as const;
export type TaskType = typeof TaskType[keyof typeof TaskType];

/**
 * 
 * @export
 * @interface TaskViewDeletedDto
 */
export interface TaskViewDeletedDto {
    /**
     * 
     * @type {boolean}
     * @memberof TaskViewDeletedDto
     */
    deleted: boolean;
}
/**
 * 
 * @export
 * @interface TaskViewDto
 */
export interface TaskViewDto {
    /**
     * 
     * @type {string}
     * @memberof TaskViewDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof TaskViewDto
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof TaskViewDto
     */
    name: string;
    /**
     * 
     * @type {TaskViewFilter}
     * @memberof TaskViewDto
     */
    filter: TaskViewFilter;
}
/**
 * 
 * @export
 * @interface TaskViewFilter
 */
export interface TaskViewFilter {
    /**
     * 
     * @type {Array<TaskType>}
     * @memberof TaskViewFilter
     */
    types: Array<TaskType>;
    /**
     * 
     * @type {Array<string>}
     * @memberof TaskViewFilter
     */
    labels: Array<string>;
    /**
     * Only what waits for the user
     * @type {boolean}
     * @memberof TaskViewFilter
     */
    waiting: boolean;
    /**
     * 
     * @type {Array<string>}
     * @memberof TaskViewFilter
     */
    sources: Array<TaskViewFilterSourcesEnum>;
}


/**
 * @export
 */
export const TaskViewFilterSourcesEnum = {
    Linear: 'linear',
    Jira: 'jira',
    Geniro: 'geniro'
} as const;
export type TaskViewFilterSourcesEnum = typeof TaskViewFilterSourcesEnum[keyof typeof TaskViewFilterSourcesEnum];

/**
 * 
 * @export
 * @interface TaskWorkplaceDto
 */
export interface TaskWorkplaceDto {
    /**
     * A git worktree of the card's own; the checkout its folder already is; for an attached card, the folder of its thread; or another machine, which cuts one there
     * @type {TaskWorkplaceKind}
     * @memberof TaskWorkplaceDto
     */
    place: TaskWorkplaceKind;
    /**
     * The card's own folder if it names one, else the project's
     * @type {string}
     * @memberof TaskWorkplaceDto
     */
    folder: string;
    /**
     * Whether the folder is in a git repository
     * @type {boolean}
     * @memberof TaskWorkplaceDto
     */
    repository: boolean;
    /**
     * Whether a git worktree can be cut from the folder; false for an existing folder in no repository, where createWorktree changes nothing
     * @type {boolean}
     * @memberof TaskWorkplaceDto
     */
    cutsWorktrees: boolean;
    /**
     * 
     * @type {string}
     * @memberof TaskWorkplaceDto
     */
    branch: string | null;
    /**
     * Whether that branch is a main one, where the agent leaves its changes uncommitted
     * @type {boolean}
     * @memberof TaskWorkplaceDto
     */
    mainBranch: boolean;
    /**
     * Whether a Run now goes on in the chat the card already has, rather than starting a new one
     * @type {boolean}
     * @memberof TaskWorkplaceDto
     */
    continues: boolean;
    /**
     * The threads at work in that checkout right now, the card's own left out; always empty when the run gets a worktree or continues a thread
     * @type {Array<WorkingThread>}
     * @memberof TaskWorkplaceDto
     */
    workingThreads: Array<WorkingThread>;
    /**
     * 
     * @type {TaskExistingFolder}
     * @memberof TaskWorkplaceDto
     */
    existing: TaskExistingFolder | null;
    /**
     * 
     * @type {string}
     * @memberof TaskWorkplaceDto
     */
    location: string | null;
}



/**
 * 
 * @export
 */
export const TaskWorkplaceKind = {
    Worktree: 'worktree',
    Checkout: 'checkout',
    Thread: 'thread',
    Machine: 'machine'
} as const;
export type TaskWorkplaceKind = typeof TaskWorkplaceKind[keyof typeof TaskWorkplaceKind];

/**
 * 
 * @export
 * @interface Team
 */
export interface Team {
    /**
     * Human-readable team name
     * @type {string}
     * @memberof Team
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof Team
     */
    description?: string;
    /**
     * 
     * @type {Array<TeamMember>}
     * @memberof Team
     */
    members: Array<TeamMember>;
    /**
     * What starts a run — exactly one, the first message
     * @type {Array<TeamTrigger>}
     * @memberof Team
     */
    triggers: Array<TeamTrigger>;
    /**
     * 
     * @type {Array<InstructionBlock>}
     * @memberof Team
     */
    instructionBlocks: Array<InstructionBlock>;
    /**
     * The team's stage graph: the steps every run walks, in order, e.g. investigation → implementation | fix → review. Every member of a run sees it and moves it with move_stage. Omitted = the team has no stages
     * @type {Array<TeamStage>}
     * @memberof Team
     */
    stages?: Array<TeamStage>;
    /**
     * Whether this team's runs are offered lessons reflections; omitted = inherit the project's and the app's setting. The app's Off always wins
     * @type {LessonOverride}
     * @memberof Team
     */
    lessons?: LessonOverride;
    /**
     * How this team's members mark the commits their agents make; omitted = the app's setting. A project's own choice wins over it
     * @type {CommitAttributionMode}
     * @memberof Team
     */
    commitAttribution?: CommitAttributionMode;
}


/**
 * 
 * @export
 * @interface TeamAgentPoolMember
 */
export interface TeamAgentPoolMember {
    /**
     * CLI agent this member runs
     * @type {AgentKind}
     * @memberof TeamAgentPoolMember
     */
    agent: AgentKind;
    /**
     * Tool-approval mode for this member; omitted = the member's own
     * @type {ApprovalMode}
     * @memberof TeamAgentPoolMember
     */
    approval?: ApprovalMode;
    /**
     * Auto-compact threshold (% of the context window); omitted = never
     * @type {number}
     * @memberof TeamAgentPoolMember
     */
    autoCompactPercent?: number;
    /**
     * Model alias; omitted = CLI default
     * @type {string}
     * @memberof TeamAgentPoolMember
     */
    model?: string;
    /**
     * Reasoning-effort level; omitted = CLI default
     * @type {string}
     * @memberof TeamAgentPoolMember
     */
    effort?: string;
    /**
     * Context-window size; omitted = the model's own default
     * @type {string}
     * @memberof TeamAgentPoolMember
     */
    contextWindow?: string;
    /**
     * Other model settings, keyed by the CLI's own parameter id; omitted = the model's own defaults
     * @type {{ [key: string]: string; }}
     * @memberof TeamAgentPoolMember
     */
    modelParameters?: { [key: string]: string; };
    /**
     * Absolute path to the agent config directory this member runs under
     * @type {string}
     * @memberof TeamAgentPoolMember
     */
    configDir?: string;
    /**
     * MCP servers this member’s turns run without, by name; omitted = none switched off
     * @type {Array<string>}
     * @memberof TeamAgentPoolMember
     */
    mcpDisabled?: Array<string>;
    /**
     * The only MCP servers this member’s turns load besides geniro’s own, by name; omitted = every server
     * @type {Array<string>}
     * @memberof TeamAgentPoolMember
     */
    mcpAllowed?: Array<string>;
    /**
     * Geniro registry servers this member’s turns run without, by id (global/<name> or project/<projectId>/<name>); omitted = none switched off
     * @type {Array<string>}
     * @memberof TeamAgentPoolMember
     */
    mcpRegistryDisabled?: Array<string>;
}


/**
 * 
 * @export
 * @interface TeamAnalysesDto
 */
export interface TeamAnalysesDto {
    /**
     * 
     * @type {Array<TeamAnalysisSummary>}
     * @memberof TeamAnalysesDto
     */
    analyses: Array<TeamAnalysisSummary>;
}
/**
 * 
 * @export
 * @interface TeamAnalysisSummary
 */
export interface TeamAnalysisSummary {
    /**
     * 
     * @type {string}
     * @memberof TeamAnalysisSummary
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof TeamAnalysisSummary
     */
    title: string | null;
    /**
     * 
     * @type {RunStatus}
     * @memberof TeamAnalysisSummary
     */
    status: RunStatus;
    /**
     * 
     * @type {string}
     * @memberof TeamAnalysisSummary
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof TeamAnalysisSummary
     */
    archivedAt: string | null;
    /**
     * How many of the team runs it was started on
     * @type {number}
     * @memberof TeamAnalysisSummary
     */
    runsAnalysed: number;
    /**
     * 
     * @type {number}
     * @memberof TeamAnalysisSummary
     */
    recommendations: number | null;
}


/**
 * 
 * @export
 * @interface TeamAvatarDataDto
 */
export interface TeamAvatarDataDto {
    /**
     * `data:<mediaType>;base64,<bytes>`
     * @type {string}
     * @memberof TeamAvatarDataDto
     */
    dataUri: string;
}
/**
 * 
 * @export
 * @interface TeamAvatarIdDto
 */
export interface TeamAvatarIdDto {
    /**
     * The stored file id, `<sha256>.<ext>`
     * @type {string}
     * @memberof TeamAvatarIdDto
     */
    id: string;
}
/**
 * 
 * @export
 * @interface TeamChanges
 */
export interface TeamChanges {
    /**
     * Defaults for every member (and pool member) of one CLI
     * @type {{ [key: string]: TeamOverlayAgentDefaults; }}
     * @memberof TeamChanges
     */
    allMembers?: { [key: string]: TeamOverlayAgentDefaults; };
    /**
     * Per-member overrides, keyed by member id
     * @type {{ [key: string]: TeamOverlayMember; }}
     * @memberof TeamChanges
     */
    members?: { [key: string]: TeamOverlayMember; };
    /**
     * Team-scoped blocks for this project, after the team’s own
     * @type {Array<InstructionBlock>}
     * @memberof TeamChanges
     */
    instructionBlocks?: Array<InstructionBlock>;
    /**
     * Member that takes the first message; omitted = the base team's
     * @type {string}
     * @memberof TeamChanges
     */
    lead?: string;
    /**
     * Ids of the base team's members this team does not have
     * @type {Array<string>}
     * @memberof TeamChanges
     */
    without?: Array<string>;
    /**
     * Agents only this team has; their differences go in members
     * @type {Array<TeamChangesAddInner>}
     * @memberof TeamChanges
     */
    add?: Array<TeamChangesAddInner>;
    /**
     * This team's own version of a base block, keyed by its id
     * @type {{ [key: string]: TeamChangesBlockTextsValue; }}
     * @memberof TeamChanges
     */
    blockTexts?: { [key: string]: TeamChangesBlockTextsValue; };
    /**
     * Ids of the base blocks this team does not have
     * @type {Array<string>}
     * @memberof TeamChanges
     */
    blocksOff?: Array<string>;
}
/**
 * 
 * @export
 * @interface TeamChangesAddInner
 */
export interface TeamChangesAddInner {
    /**
     * Unique member id within the team
     * @type {string}
     * @memberof TeamChangesAddInner
     */
    id: string;
    /**
     * Id of the saved agent it is
     * @type {string}
     * @memberof TeamChangesAddInner
     */
    uses: string;
}
/**
 * 
 * @export
 * @interface TeamChangesBlockTextsValue
 */
export interface TeamChangesBlockTextsValue {
    /**
     * Short name shown in the editor
     * @type {string}
     * @memberof TeamChangesBlockTextsValue
     */
    title: string;
    /**
     * Instruction text composed into every audience member’s turns
     * @type {string}
     * @memberof TeamChangesBlockTextsValue
     */
    text: string;
    /**
     * 
     * @type {InstructionBlockAudience}
     * @memberof TeamChangesBlockTextsValue
     */
    audience: InstructionBlockAudience;
}
/**
 * 
 * @export
 * @interface TeamDeletedDto
 */
export interface TeamDeletedDto {
    /**
     * 
     * @type {boolean}
     * @memberof TeamDeletedDto
     */
    deleted: boolean;
}
/**
 * 
 * @export
 * @interface TeamDifferences
 */
export interface TeamDifferences {
    /**
     * How many other accounts its agents work on, among those that kept their app
     * @type {number}
     * @memberof TeamDifferences
     */
    accounts: number;
    /**
     * Agents that run on another app, by that app
     * @type {Array<AgentCount>}
     * @memberof TeamDifferences
     */
    apps: Array<AgentCount>;
    /**
     * Agents that run another model of the same app
     * @type {number}
     * @memberof TeamDifferences
     */
    models: number;
    /**
     * 
     * @type {TeamDifferencesBackups}
     * @memberof TeamDifferences
     */
    backups: TeamDifferencesBackups | null;
    /**
     * Agents with another setting, or a text of their own here
     * @type {number}
     * @memberof TeamDifferences
     */
    otherwise: number;
    /**
     * Names of the agents only here
     * @type {Array<string>}
     * @memberof TeamDifferences
     */
    added: Array<string>;
    /**
     * Names of the agents left out here
     * @type {Array<string>}
     * @memberof TeamDifferences
     */
    leftOut: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof TeamDifferences
     */
    lead: string | null;
    /**
     * Instruction blocks written, changed or turned off here
     * @type {number}
     * @memberof TeamDifferences
     */
    instructions: number;
}
/**
 * 
 * @export
 * @interface TeamDifferencesBackups
 */
export interface TeamDifferencesBackups {
    /**
     * 
     * @type {number}
     * @memberof TeamDifferencesBackups
     */
    fewest: number;
    /**
     * 
     * @type {number}
     * @memberof TeamDifferencesBackups
     */
    most: number;
}
/**
 * 
 * @export
 * @interface TeamFiguresDto
 */
export interface TeamFiguresDto {
    /**
     * 
     * @type {string}
     * @memberof TeamFiguresDto
     */
    slug: string;
    /**
     * thread rows of the team that started in it
     * @type {number}
     * @memberof TeamFiguresDto
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof TeamFiguresDto
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamFiguresDto
     */
    workedMs: number | null;
    /**
     * on the card of its newest analysis, not answered yet
     * @type {number}
     * @memberof TeamFiguresDto
     */
    waitingSuggestions: number;
}
/**
 * 
 * @export
 * @interface TeamFileDto
 */
export interface TeamFileDto {
    /**
     * 
     * @type {string}
     * @memberof TeamFileDto
     */
    slug: string;
    /**
     * 
     * @type {Team}
     * @memberof TeamFileDto
     */
    team: Team;
    /**
     * The team's version over every file it is put together from — send it back as a save's `baseHash` so a save over a newer one is refused
     * @type {string}
     * @memberof TeamFileDto
     */
    hash: string;
    /**
     * 
     * @type {string}
     * @memberof TeamFileDto
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamFileDto
     */
    basedOn: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamFileDto
     */
    insteadOf: string | null;
    /**
     * Saved agent behind each member, by member id
     * @type {{ [key: string]: string; }}
     * @memberof TeamFileDto
     */
    uses: { [key: string]: string; };
    /**
     * What differs about a member in this team, by member id
     * @type {{ [key: string]: TeamOverlayMember; }}
     * @memberof TeamFileDto
     */
    memberChanges: { [key: string]: TeamOverlayMember; };
    /**
     * 
     * @type {TeamChanges}
     * @memberof TeamFileDto
     */
    changes: TeamChanges | null;
    /**
     * 
     * @type {TeamDifferences}
     * @memberof TeamFileDto
     */
    differences: TeamDifferences | null;
    /**
     * 
     * @type {TeamFileDtoUnder}
     * @memberof TeamFileDto
     */
    under: TeamFileDtoUnder;
    /**
     * Differences naming a member the base team no longer has, e.g. `members.reviewer`
     * @type {Array<string>}
     * @memberof TeamFileDto
     */
    orphans: Array<string>;
    /**
     * Members whose own model settings were written for another CLI than they would run now, so they do not apply
     * @type {Array<string>}
     * @memberof TeamFileDto
     */
    asleep: Array<string>;
}
/**
 * What this team's own differences are laid over: its agents as they are, or the base team as it runs, with the members and blocks this one leaves out
 * @export
 * @interface TeamFileDtoUnder
 */
export interface TeamFileDtoUnder {
    /**
     * 
     * @type {string}
     * @memberof TeamFileDtoUnder
     */
    name: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamFileDtoUnder
     */
    lead: string | null;
    /**
     * 
     * @type {Array<TeamMember>}
     * @memberof TeamFileDtoUnder
     */
    members: Array<TeamMember>;
    /**
     * How many of `members` lead the list as the base team's own
     * @type {number}
     * @memberof TeamFileDtoUnder
     */
    baseCount: number;
    /**
     * Saved agent behind each of the base team’s members
     * @type {{ [key: string]: string; }}
     * @memberof TeamFileDtoUnder
     */
    uses: { [key: string]: string; };
    /**
     * 
     * @type {Array<InstructionBlock>}
     * @memberof TeamFileDtoUnder
     */
    instructionBlocks: Array<InstructionBlock>;
    /**
     * What the base team adds to each member, by member id
     * @type {{ [key: string]: string; }}
     * @memberof TeamFileDtoUnder
     */
    extraInstructions: { [key: string]: string; };
}
/**
 * 
 * @export
 * @interface TeamHealthDto
 */
export interface TeamHealthDto {
    /**
     * 
     * @type {string}
     * @memberof TeamHealthDto
     */
    slug: string;
    /**
     * ISO time the answer was composed
     * @type {string}
     * @memberof TeamHealthDto
     */
    checkedAt: string;
    /**
     * A problem of level error stands, so a run cannot start
     * @type {boolean}
     * @memberof TeamHealthDto
     */
    blocking: boolean;
    /**
     * Problems of the team itself
     * @type {Array<HealthProblem>}
     * @memberof TeamHealthDto
     */
    team: Array<HealthProblem>;
    /**
     * 
     * @type {Array<MemberHealth>}
     * @memberof TeamHealthDto
     */
    members: Array<MemberHealth>;
}
/**
 * 
 * @export
 * @interface TeamImprovementsApplied
 */
export interface TeamImprovementsApplied {
    /**
     * YYYY-MM-DD, the daemon’s local day
     * @type {string}
     * @memberof TeamImprovementsApplied
     */
    day: string;
    /**
     * the analyses they came from, newest first, deleted ones last
     * @type {Array<TeamImprovementsAppliedChatsInner>}
     * @memberof TeamImprovementsApplied
     */
    chats: Array<TeamImprovementsAppliedChatsInner>;
    /**
     * 
     * @type {number}
     * @memberof TeamImprovementsApplied
     */
    applied: number;
    /**
     * suggestions on the same cards
     * @type {number}
     * @memberof TeamImprovementsApplied
     */
    offered: number;
    /**
     * filed as tasks beside those
     * @type {number}
     * @memberof TeamImprovementsApplied
     */
    tasks: number;
    /**
     * 
     * @type {Array<string>}
     * @memberof TeamImprovementsApplied
     */
    titles: Array<string>;
    /**
     * chats started since the day before it, 30 days at most
     * @type {ImprovementWindow}
     * @memberof TeamImprovementsApplied
     */
    before: ImprovementWindow;
    /**
     * chats started until the next day, 30 days at most
     * @type {ImprovementWindow}
     * @memberof TeamImprovementsApplied
     */
    after: ImprovementWindow;
    /**
     * false when either side has too few chats
     * @type {boolean}
     * @memberof TeamImprovementsApplied
     */
    enough: boolean;
    /**
     * chats started now still count after it
     * @type {boolean}
     * @memberof TeamImprovementsApplied
     */
    open: boolean;
    /**
     * recorded versions of the team the chats after it ran
     * @type {number}
     * @memberof TeamImprovementsApplied
     */
    versions: number;
}
/**
 * 
 * @export
 * @interface TeamImprovementsAppliedChatsInner
 */
export interface TeamImprovementsAppliedChatsInner {
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsAppliedChatsInner
     */
    runId: string;
    /**
     * deleted since
     * @type {boolean}
     * @memberof TeamImprovementsAppliedChatsInner
     */
    gone: boolean;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsAppliedChatsInner
     */
    archivedAt: string | null;
}
/**
 * 
 * @export
 * @interface TeamImprovementsDto
 */
export interface TeamImprovementsDto {
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDto
     */
    slug: string;
    /**
     * 
     * @type {TeamImprovementsDtoBase}
     * @memberof TeamImprovementsDto
     */
    base: TeamImprovementsDtoBase | null;
    /**
     * the first day covered, never before the team’s first activity
     * @type {string}
     * @memberof TeamImprovementsDto
     */
    from: string;
    /**
     * the last day covered
     * @type {string}
     * @memberof TeamImprovementsDto
     */
    to: string;
    /**
     * false for a team with no chat at all
     * @type {boolean}
     * @memberof TeamImprovementsDto
     */
    everRan: boolean;
    /**
     * 
     * @type {ImprovementMeasures}
     * @memberof TeamImprovementsDto
     */
    now: ImprovementMeasures;
    /**
     * 
     * @type {ImprovementMeasures}
     * @memberof TeamImprovementsDto
     */
    previous: ImprovementMeasures | null;
    /**
     * 
     * @type {Array<ImprovementWeek>}
     * @memberof TeamImprovementsDto
     */
    weeks: Array<ImprovementWeek>;
    /**
     * 
     * @type {TeamImprovementsDtoAnalysis}
     * @memberof TeamImprovementsDto
     */
    analysis: TeamImprovementsDtoAnalysis;
    /**
     * 
     * @type {Array<TeamImprovementsDtoSuggestionsInner>}
     * @memberof TeamImprovementsDto
     */
    suggestions: Array<TeamImprovementsDtoSuggestionsInner>;
    /**
     * 
     * @type {TeamImprovementsDtoSince}
     * @memberof TeamImprovementsDto
     */
    since: TeamImprovementsDtoSince;
    /**
     * newest first
     * @type {Array<TeamImprovementsApplied>}
     * @memberof TeamImprovementsDto
     */
    applied: Array<TeamImprovementsApplied>;
}
/**
 * 
 * @export
 * @interface TeamImprovementsDtoAnalysis
 */
export interface TeamImprovementsDtoAnalysis {
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoAnalysis
     */
    state: TeamImprovementsDtoAnalysisStateEnum;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoAnalysis
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoAnalysis
     */
    archivedAt: string | null;
    /**
     * chats it was started on
     * @type {number}
     * @memberof TeamImprovementsDtoAnalysis
     */
    chats: number;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoAnalysis
     */
    at: string | null;
}


/**
 * @export
 */
export const TeamImprovementsDtoAnalysisStateEnum = {
    None: 'none',
    Running: 'running',
    Waiting: 'waiting',
    Idle: 'idle'
} as const;
export type TeamImprovementsDtoAnalysisStateEnum = typeof TeamImprovementsDtoAnalysisStateEnum[keyof typeof TeamImprovementsDtoAnalysisStateEnum];

/**
 * 
 * @export
 * @interface TeamImprovementsDtoBase
 */
export interface TeamImprovementsDtoBase {
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoBase
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoBase
     */
    name: string;
}
/**
 * what the team did after the newest card, or ever
 * @export
 * @interface TeamImprovementsDtoSince
 */
export interface TeamImprovementsDtoSince {
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoSince
     */
    at: string | null;
    /**
     * 
     * @type {number}
     * @memberof TeamImprovementsDtoSince
     */
    chats: number;
    /**
     * their pull requests sent back
     * @type {number}
     * @memberof TeamImprovementsDtoSince
     */
    sentBack: number;
}
/**
 * 
 * @export
 * @interface TeamImprovementsDtoSuggestionsInner
 */
export interface TeamImprovementsDtoSuggestionsInner {
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoSuggestionsInner
     */
    itemId: string;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoSuggestionsInner
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoSuggestionsInner
     */
    target: string;
    /**
     * 
     * @type {string}
     * @memberof TeamImprovementsDtoSuggestionsInner
     */
    expected: string | null;
}
/**
 * 
 * @export
 * @interface TeamMember
 */
export interface TeamMember {
    /**
     * Unique member id within the team
     * @type {string}
     * @memberof TeamMember
     */
    id: string;
    /**
     * Display name, and how other members address it
     * @type {string}
     * @memberof TeamMember
     */
    name: string;
    /**
     * Manner and tone; only this member’s own prompt carries it
     * @type {string}
     * @memberof TeamMember
     */
    character?: string;
    /**
     * 
     * @type {MemberAvatar}
     * @memberof TeamMember
     */
    avatar?: MemberAvatar;
    /**
     * The address this member's commits carry instead of the generated one, such as an address with a Gravatar or a GitHub App bot's noreply address; one that is no address is passed over
     * @type {string}
     * @memberof TeamMember
     */
    commitEmail?: string;
    /**
     * What this member does — shown to every other member
     * @type {string}
     * @memberof TeamMember
     */
    role?: string;
    /**
     * How this member works — only its own turns carry it
     * @type {string}
     * @memberof TeamMember
     */
    instructions?: string;
    /**
     * CLI agent this member runs
     * @type {AgentKind}
     * @memberof TeamMember
     */
    agent: AgentKind;
    /**
     * Model alias; omitted = CLI default
     * @type {string}
     * @memberof TeamMember
     */
    model?: string;
    /**
     * Reasoning-effort level; omitted = CLI default
     * @type {string}
     * @memberof TeamMember
     */
    effort?: string;
    /**
     * Context-window size; omitted = the model's own default
     * @type {string}
     * @memberof TeamMember
     */
    contextWindow?: string;
    /**
     * Auto-compact threshold (% of the context window); omitted = never
     * @type {number}
     * @memberof TeamMember
     */
    autoCompactPercent?: number;
    /**
     * Other model settings, keyed by the CLI's own parameter id; omitted = the model's own defaults
     * @type {{ [key: string]: string; }}
     * @memberof TeamMember
     */
    modelParameters?: { [key: string]: string; };
    /**
     * Tool-approval mode for this member
     * @type {ApprovalMode}
     * @memberof TeamMember
     */
    approval: ApprovalMode;
    /**
     * Absolute path to the agent config directory this member runs under
     * @type {string}
     * @memberof TeamMember
     */
    configDir?: string;
    /**
     * MCP servers this member’s turns run without on every account, by name; omitted = none switched off
     * @type {Array<string>}
     * @memberof TeamMember
     */
    mcpDisabled?: Array<string>;
    /**
     * The only MCP servers this member’s turns load besides geniro’s own, by name; omitted = every server. Applied only by a CLI that can (GET /v1/capabilities mcpAllowLists); on any other the member loads every server
     * @type {Array<string>}
     * @memberof TeamMember
     */
    mcpAllowed?: Array<string>;
    /**
     * Geniro registry servers this member’s turns run without, by id (global/<name> or project/<projectId>/<name>); omitted = none switched off
     * @type {Array<string>}
     * @memberof TeamMember
     */
    mcpRegistryDisabled?: Array<string>;
    /**
     * What single accounts of this member run without, beside mcpDisabled and mcpRegistryDisabled; omitted = none has switches of its own
     * @type {Array<McpAccountSwitches>}
     * @memberof TeamMember
     */
    mcpByAccount?: Array<McpAccountSwitches>;
    /**
     * Further agent configurations a turn of this member can run under (members 2, 3, …); the member’s own settings are member 1
     * @type {Array<TeamAgentPoolMember>}
     * @memberof TeamMember
     */
    pool?: Array<TeamAgentPoolMember>;
}


/**
 * 
 * @export
 * @interface TeamNote
 */
export interface TeamNote {
    /**
     * the row that holds it; its id
     * @type {number}
     * @memberof TeamNote
     */
    seq: number;
    /**
     * 
     * @type {TeamNoteKind}
     * @memberof TeamNote
     */
    kind: TeamNoteKind;
    /**
     * 
     * @type {string}
     * @memberof TeamNote
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof TeamNote
     */
    subject: string | null;
    /**
     * the agent that wrote it
     * @type {string}
     * @memberof TeamNote
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof TeamNote
     */
    conversationId: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamNote
     */
    callId: string | null;
    /**
     * ISO-8601
     * @type {string}
     * @memberof TeamNote
     */
    createdAt: string;
    /**
     * 
     * @type {number}
     * @memberof TeamNote
     */
    supersedes: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamNote
     */
    supersededBy: number | null;
    /**
     * 
     * @type {PullRequestEnding}
     * @memberof TeamNote
     */
    settled: PullRequestEnding | null;
}



/**
 * 
 * @export
 */
export const TeamNoteKind = {
    Contract: 'contract',
    Decision: 'decision',
    Fact: 'fact',
    Pitfall: 'pitfall',
    Pointer: 'pointer'
} as const;
export type TeamNoteKind = typeof TeamNoteKind[keyof typeof TeamNoteKind];

/**
 * 
 * @export
 * @interface TeamNotesSheetLine
 */
export interface TeamNotesSheetLine {
    /**
     * 
     * @type {string}
     * @memberof TeamNotesSheetLine
     */
    subject: string;
    /**
     * 
     * @type {TeamNotesSheetLinePullRequest}
     * @memberof TeamNotesSheetLine
     */
    pullRequest: TeamNotesSheetLinePullRequest | null;
    /**
     * 
     * @type {Array<TeamNotesSheetLinePointersInner>}
     * @memberof TeamNotesSheetLine
     */
    pointers: Array<TeamNotesSheetLinePointersInner>;
}
/**
 * 
 * @export
 * @interface TeamNotesSheetLinePointersInner
 */
export interface TeamNotesSheetLinePointersInner {
    /**
     * 
     * @type {number}
     * @memberof TeamNotesSheetLinePointersInner
     */
    seq: number;
    /**
     * 
     * @type {string}
     * @memberof TeamNotesSheetLinePointersInner
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof TeamNotesSheetLinePointersInner
     */
    text: string;
}
/**
 * 
 * @export
 * @interface TeamNotesSheetLinePullRequest
 */
export interface TeamNotesSheetLinePullRequest {
    /**
     * 
     * @type {string}
     * @memberof TeamNotesSheetLinePullRequest
     */
    state: TeamNotesSheetLinePullRequestStateEnum;
    /**
     * 
     * @type {boolean}
     * @memberof TeamNotesSheetLinePullRequest
     */
    draft: boolean;
    /**
     * 
     * @type {string}
     * @memberof TeamNotesSheetLinePullRequest
     */
    checks: TeamNotesSheetLinePullRequestChecksEnum | null;
    /**
     * 
     * @type {string}
     * @memberof TeamNotesSheetLinePullRequest
     */
    endedAt: string | null;
    /**
     * ISO-8601, when the host was last asked
     * @type {string}
     * @memberof TeamNotesSheetLinePullRequest
     */
    readAt: string;
}


/**
 * @export
 */
export const TeamNotesSheetLinePullRequestStateEnum = {
    Open: 'open',
    Merged: 'merged',
    Closed: 'closed'
} as const;
export type TeamNotesSheetLinePullRequestStateEnum = typeof TeamNotesSheetLinePullRequestStateEnum[keyof typeof TeamNotesSheetLinePullRequestStateEnum];

/**
 * @export
 */
export const TeamNotesSheetLinePullRequestChecksEnum = {
    Passing: 'passing',
    Running: 'running',
    Failing: 'failing'
} as const;
export type TeamNotesSheetLinePullRequestChecksEnum = typeof TeamNotesSheetLinePullRequestChecksEnum[keyof typeof TeamNotesSheetLinePullRequestChecksEnum];

/**
 * 
 * @export
 * @interface TeamOverlayAgentDefaults
 */
export interface TeamOverlayAgentDefaults {
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayAgentDefaults
     */
    model?: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayAgentDefaults
     */
    effort?: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayAgentDefaults
     */
    contextWindow?: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof TeamOverlayAgentDefaults
     */
    modelParameters?: { [key: string]: string; } | null;
    /**
     * 
     * @type {number}
     * @memberof TeamOverlayAgentDefaults
     */
    autoCompactPercent?: number | null;
    /**
     * Tool-approval mode; omitted = the team’s
     * @type {ApprovalMode}
     * @memberof TeamOverlayAgentDefaults
     */
    approval?: ApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayAgentDefaults
     */
    configDir?: string | null;
}


/**
 * 
 * @export
 * @interface TeamOverlayMember
 */
export interface TeamOverlayMember {
    /**
     * The CLI the settings were written for when they name none: once the member runs another, they do not apply
     * @type {AgentKind}
     * @memberof TeamOverlayMember
     */
    forAgent?: AgentKind;
    /**
     * 
     * @type {TeamOverlayMemberSettings}
     * @memberof TeamOverlayMember
     */
    settings?: TeamOverlayMemberSettings;
    /**
     * Appended to the member’s own instructions in this project
     * @type {string}
     * @memberof TeamOverlayMember
     */
    extraInstructions?: string;
    /**
     * Replaces the member’s whole pool (members 2, 3, …) in this project; [] = no pool; omitted = the team’s pool
     * @type {Array<TeamAgentPoolMember>}
     * @memberof TeamOverlayMember
     */
    pool?: Array<TeamAgentPoolMember>;
    /**
     * Replaces the member’s own MCP switches in this project: the servers it runs without; [] = none off; omitted = the team’s
     * @type {Array<string>}
     * @memberof TeamOverlayMember
     */
    mcpDisabled?: Array<string>;
    /**
     * 
     * @type {Array<string>}
     * @memberof TeamOverlayMember
     */
    mcpAllowed?: Array<string> | null;
    /**
     * Replaces the member’s own Geniro-server switches in this project: the registry servers it runs without; [] = none off; omitted = the team’s
     * @type {Array<string>}
     * @memberof TeamOverlayMember
     */
    mcpRegistryDisabled?: Array<string>;
    /**
     * Replaces what single accounts of the member run without in this project; [] = nothing; omitted = the team’s
     * @type {Array<McpAccountSwitches>}
     * @memberof TeamOverlayMember
     */
    mcpByAccount?: Array<McpAccountSwitches>;
}


/**
 * 
 * @export
 * @interface TeamOverlayMemberSettings
 */
export interface TeamOverlayMemberSettings {
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayMemberSettings
     */
    model?: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayMemberSettings
     */
    effort?: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayMemberSettings
     */
    contextWindow?: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof TeamOverlayMemberSettings
     */
    modelParameters?: { [key: string]: string; } | null;
    /**
     * 
     * @type {number}
     * @memberof TeamOverlayMemberSettings
     */
    autoCompactPercent?: number | null;
    /**
     * Tool-approval mode; omitted = the team’s
     * @type {ApprovalMode}
     * @memberof TeamOverlayMemberSettings
     */
    approval?: ApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof TeamOverlayMemberSettings
     */
    configDir?: string | null;
    /**
     * CLI agent this member runs in the project; omitted = the team’s
     * @type {AgentKind}
     * @memberof TeamOverlayMemberSettings
     */
    agent?: AgentKind;
}


/**
 * 
 * @export
 * @interface TeamPlacesDto
 */
export interface TeamPlacesDto {
    /**
     * 
     * @type {Array<LibraryPlace>}
     * @memberof TeamPlacesDto
     */
    places: Array<LibraryPlace>;
}
/**
 * 
 * @export
 * @interface TeamPortraitMember
 */
export interface TeamPortraitMember {
    /**
     * 
     * @type {string}
     * @memberof TeamPortraitMember
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof TeamPortraitMember
     */
    name: string;
    /**
     * 
     * @type {MemberAvatar}
     * @memberof TeamPortraitMember
     */
    avatar?: MemberAvatar;
}
/**
 * 
 * @export
 * @interface TeamRemovedDto
 */
export interface TeamRemovedDto {
    /**
     * 
     * @type {boolean}
     * @memberof TeamRemovedDto
     */
    deleted: boolean;
    /**
     * Handles a move to Global changed, because Global held them
     * @type {Array<TeamRemovedDtoKnowledgeRenamedInner>}
     * @memberof TeamRemovedDto
     */
    knowledgeRenamed: Array<TeamRemovedDtoKnowledgeRenamedInner>;
}
/**
 * 
 * @export
 * @interface TeamRemovedDtoKnowledgeRenamedInner
 */
export interface TeamRemovedDtoKnowledgeRenamedInner {
    /**
     * 
     * @type {string}
     * @memberof TeamRemovedDtoKnowledgeRenamedInner
     */
    from: string;
    /**
     * 
     * @type {string}
     * @memberof TeamRemovedDtoKnowledgeRenamedInner
     */
    to: string;
}
/**
 * 
 * @export
 * @interface TeamResultsDay
 */
export interface TeamResultsDay {
    /**
     * YYYY-MM-DD, the machine’s local day; a week’s first one
     * @type {string}
     * @memberof TeamResultsDay
     */
    day: string;
    /**
     * chats that started then
     * @type {number}
     * @memberof TeamResultsDay
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDay
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDay
     */
    estimatedCostUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDay
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDay
     */
    workedMs: number | null;
    /**
     * turns recorded with no member are in the totals only
     * @type {Array<TeamResultsDayByMemberInner>}
     * @memberof TeamResultsDay
     */
    byMember: Array<TeamResultsDayByMemberInner>;
    /**
     * of the chats that started then
     * @type {ChatEndings}
     * @memberof TeamResultsDay
     */
    endings: ChatEndings;
    /**
     * 
     * @type {TeamResultsDayOutcomes}
     * @memberof TeamResultsDay
     */
    outcomes: TeamResultsDayOutcomes;
}
/**
 * 
 * @export
 * @interface TeamResultsDayByMemberInner
 */
export interface TeamResultsDayByMemberInner {
    /**
     * 
     * @type {string}
     * @memberof TeamResultsDayByMemberInner
     */
    memberId: string;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDayByMemberInner
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDayByMemberInner
     */
    workedMs: number | null;
}
/**
 * pull requests by the day of their newest outcome
 * @export
 * @interface TeamResultsDayOutcomes
 */
export interface TeamResultsDayOutcomes {
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDayOutcomes
     */
    accepted: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDayOutcomes
     */
    changesRequested: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDayOutcomes
     */
    notYet: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDayOutcomes
     */
    notNeeded: number;
}
/**
 * 
 * @export
 * @interface TeamResultsDto
 */
export interface TeamResultsDto {
    /**
     * 
     * @type {string}
     * @memberof TeamResultsDto
     */
    slug: string;
    /**
     * the first day covered, never before the team’s first activity
     * @type {string}
     * @memberof TeamResultsDto
     */
    from: string;
    /**
     * the last day covered
     * @type {string}
     * @memberof TeamResultsDto
     */
    to: string;
    /**
     * what one entry of days covers
     * @type {string}
     * @memberof TeamResultsDto
     */
    step: TeamResultsDtoStepEnum;
    /**
     * false for a team with no chat at all
     * @type {boolean}
     * @memberof TeamResultsDto
     */
    everRan: boolean;
    /**
     * false when nothing this reply counts happened in the period, an older chat’s work included
     * @type {boolean}
     * @memberof TeamResultsDto
     */
    active: boolean;
    /**
     * chats that started in the period
     * @type {number}
     * @memberof TeamResultsDto
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDto
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDto
     */
    estimatedCostUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDto
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDto
     */
    workedMs: number | null;
    /**
     * the part of workedMs geniro measured by the clock (`wall_turns`), which a deleted run takes with it
     * @type {number}
     * @memberof TeamResultsDto
     */
    measuredWorkedMs: number;
    /**
     * 
     * @type {TeamResultsDtoPerChat}
     * @memberof TeamResultsDto
     */
    perChat: TeamResultsDtoPerChat;
    /**
     * 
     * @type {TeamResultsDtoPrevious}
     * @memberof TeamResultsDto
     */
    previous: TeamResultsDtoPrevious | null;
    /**
     * 
     * @type {ChatEndings}
     * @memberof TeamResultsDto
     */
    endings: ChatEndings;
    /**
     * 
     * @type {GoalFigures}
     * @memberof TeamResultsDto
     */
    goals: GoalFigures;
    /**
     * 
     * @type {TeamStatsOutcomes}
     * @memberof TeamResultsDto
     */
    outcomes: TeamStatsOutcomes;
    /**
     * 
     * @type {Array<TeamResultsStage>}
     * @memberof TeamResultsDto
     */
    stages: Array<TeamResultsStage>;
    /**
     * one row per caller and callee, most calls first
     * @type {Array<MemberCall>}
     * @memberof TeamResultsDto
     */
    calls: Array<MemberCall>;
    /**
     * finished calls of every tool still in the tool journal, which keeps them only as long as the user set
     * @type {number}
     * @memberof TeamResultsDto
     */
    toolCalls: number;
    /**
     * oldest first, quiet ones included
     * @type {Array<TeamResultsDay>}
     * @memberof TeamResultsDto
     */
    days: Array<TeamResultsDay>;
    /**
     * most expensive first
     * @type {Array<TeamResultsMember>}
     * @memberof TeamResultsDto
     */
    byMember: Array<TeamResultsMember>;
    /**
     * each member’s newest analysis, whatever the period
     * @type {Array<TeamResultsDtoScoresInner>}
     * @memberof TeamResultsDto
     */
    scores: Array<TeamResultsDtoScoresInner>;
    /**
     * every member by all it ever spent, most first: an order no period changes
     * @type {Array<string>}
     * @memberof TeamResultsDto
     */
    spenders: Array<string>;
    /**
     * 
     * @type {TeamResultsDtoCountedSince}
     * @memberof TeamResultsDto
     */
    countedSince: TeamResultsDtoCountedSince;
}


/**
 * @export
 */
export const TeamResultsDtoStepEnum = {
    Day: 'day',
    Week: 'week'
} as const;
export type TeamResultsDtoStepEnum = typeof TeamResultsDtoStepEnum[keyof typeof TeamResultsDtoStepEnum];

/**
 * the first day this app holds each for, of any team; what happened before is not counted. Null with none
 * @export
 * @interface TeamResultsDtoCountedSince
 */
export interface TeamResultsDtoCountedSince {
    /**
     * YYYY-MM-DD, the daemon’s local day
     * @type {string}
     * @memberof TeamResultsDtoCountedSince
     */
    pullRequests: string | null;
    /**
     * YYYY-MM-DD, the daemon’s local day
     * @type {string}
     * @memberof TeamResultsDtoCountedSince
     */
    goals: string | null;
    /**
     * YYYY-MM-DD, the daemon’s local day
     * @type {string}
     * @memberof TeamResultsDtoCountedSince
     */
    commits: string | null;
    /**
     * YYYY-MM-DD, the daemon’s local day
     * @type {string}
     * @memberof TeamResultsDtoCountedSince
     */
    toolCalls: string | null;
}
/**
 * all that the chats started in the period cost and worked, whenever they did, over the chats that reported it
 * @export
 * @interface TeamResultsDtoPerChat
 */
export interface TeamResultsDtoPerChat {
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDtoPerChat
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDtoPerChat
     */
    workedMs: number | null;
}
/**
 * 
 * @export
 * @interface TeamResultsDtoPrevious
 */
export interface TeamResultsDtoPrevious {
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDtoPrevious
     */
    runs: number;
    /**
     * 
     * @type {TeamResultsDtoPerChat}
     * @memberof TeamResultsDtoPrevious
     */
    perChat: TeamResultsDtoPerChat;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDtoPrevious
     */
    firstTimeShare: number | null;
}
/**
 * 
 * @export
 * @interface TeamResultsDtoScoresInner
 */
export interface TeamResultsDtoScoresInner {
    /**
     * 
     * @type {string}
     * @memberof TeamResultsDtoScoresInner
     */
    memberId: string;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsDtoScoresInner
     */
    quality: number | null;
    /**
     * 
     * @type {string}
     * @memberof TeamResultsDtoScoresInner
     */
    filedAt: string;
    /**
     * 
     * @type {string}
     * @memberof TeamResultsDtoScoresInner
     */
    summary: string;
}
/**
 * 
 * @export
 * @interface TeamResultsMember
 */
export interface TeamResultsMember {
    /**
     * 
     * @type {string}
     * @memberof TeamResultsMember
     */
    memberId: string;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsMember
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsMember
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsMember
     */
    workedMs: number | null;
    /**
     * the part of workedMs geniro measured by the clock
     * @type {number}
     * @memberof TeamResultsMember
     */
    measuredWorkedMs: number;
    /**
     * commits marked as this member’s that the desktop app read in its runs’ folders, a deleted run’s included
     * @type {number}
     * @memberof TeamResultsMember
     */
    commits: number;
    /**
     * chats of the period it worked in that the ledgers watched
     * @type {number}
     * @memberof TeamResultsMember
     */
    measuredRuns: number;
    /**
     * of those, the ones where none of its work failed or was redone
     * @type {number}
     * @memberof TeamResultsMember
     */
    cleanRuns: number;
}
/**
 * 
 * @export
 * @interface TeamResultsStage
 */
export interface TeamResultsStage {
    /**
     * 
     * @type {string}
     * @memberof TeamResultsStage
     */
    stageId: string;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsStage
     */
    completed: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsStage
     */
    skipped: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsStage
     */
    reopened: number;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsStage
     */
    avgMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamResultsStage
     */
    reopenedShare: number | null;
}
/**
 * 
 * @export
 * @interface TeamStage
 */
export interface TeamStage {
    /**
     * Stable stage id: lowercase letters, digits and '-', at most 40 characters, never all digits (e.g. 'investigation')
     * @type {string}
     * @memberof TeamStage
     */
    id: string;
    /**
     * Short stage name shown to members and the user
     * @type {string}
     * @memberof TeamStage
     */
    title: string;
    /**
     * How to work in this stage, in plain language
     * @type {string}
     * @memberof TeamStage
     */
    howToWork?: string;
    /**
     * The condition that makes this stage done
     * @type {string}
     * @memberof TeamStage
     */
    goal: string;
    /**
     * When true, the stage cannot be completed until the run has recorded its goals with the goals tool
     * @type {boolean}
     * @memberof TeamStage
     */
    requireGoals?: boolean;
    /**
     * Ids of the members responsible for this stage, who usually move it
     * @type {Array<string>}
     * @memberof TeamStage
     */
    responsible?: Array<string>;
    /**
     * Ids of the stages that may follow; two or more = the run takes ONE of them; omitted = a final stage
     * @type {Array<string>}
     * @memberof TeamStage
     */
    next?: Array<string>;
}
/**
 * 
 * @export
 * @interface TeamStatsDay
 */
export interface TeamStatsDay {
    /**
     * YYYY-MM-DD, the machine’s local day
     * @type {string}
     * @memberof TeamStatsDay
     */
    day: string;
    /**
     * runs that started that day
     * @type {number}
     * @memberof TeamStatsDay
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsDay
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsDay
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsDay
     */
    workedMs: number | null;
    /**
     * pull request outcomes recorded that day
     * @type {number}
     * @memberof TeamStatsDay
     */
    outcomes: number;
}
/**
 * 
 * @export
 * @interface TeamStatsDto
 */
export interface TeamStatsDto {
    /**
     * 
     * @type {string}
     * @memberof TeamStatsDto
     */
    slug: string;
    /**
     * the first day covered, never before the team’s first activity
     * @type {string}
     * @memberof TeamStatsDto
     */
    from: string;
    /**
     * the last day covered
     * @type {string}
     * @memberof TeamStatsDto
     */
    to: string;
    /**
     * thread rows of the team that started in it
     * @type {number}
     * @memberof TeamStatsDto
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsDto
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsDto
     */
    estimatedCostUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsDto
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsDto
     */
    workedMs: number | null;
    /**
     * the part of workedMs geniro measured by the clock (`wall_turns`), which a deleted run takes with it
     * @type {number}
     * @memberof TeamStatsDto
     */
    measuredWorkedMs: number;
    /**
     * 
     * @type {TeamStatsOutcomes}
     * @memberof TeamStatsDto
     */
    outcomes: TeamStatsOutcomes;
    /**
     * oldest first, only the days with activity
     * @type {Array<TeamStatsDay>}
     * @memberof TeamStatsDto
     */
    days: Array<TeamStatsDay>;
    /**
     * most expensive first; turns recorded with no member are in the totals only
     * @type {Array<TeamStatsMember>}
     * @memberof TeamStatsDto
     */
    byMember: Array<TeamStatsMember>;
    /**
     * 
     * @type {ThreadMetrics}
     * @memberof TeamStatsDto
     */
    metrics: ThreadMetrics;
}
/**
 * 
 * @export
 * @interface TeamStatsMember
 */
export interface TeamStatsMember {
    /**
     * 
     * @type {string}
     * @memberof TeamStatsMember
     */
    memberId: string;
    /**
     * 
     * @type {string}
     * @memberof TeamStatsMember
     */
    agentKind: string | null;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsMember
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsMember
     */
    turns: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsMember
     */
    workedMs: number | null;
    /**
     * the part of workedMs geniro measured by the clock
     * @type {number}
     * @memberof TeamStatsMember
     */
    measuredWorkedMs: number;
    /**
     * commits marked as this member’s that the desktop app read in its runs’ folders, a deleted run’s included
     * @type {number}
     * @memberof TeamStatsMember
     */
    commits: number;
    /**
     * runs it took part in
     * @type {number}
     * @memberof TeamStatsMember
     */
    runs: number;
    /**
     * 
     * @type {TeamStatsMemberPerRun}
     * @memberof TeamStatsMember
     */
    perRun: TeamStatsMemberPerRun;
    /**
     * 
     * @type {MemberWork}
     * @memberof TeamStatsMember
     */
    work: MemberWork | null;
    /**
     * every change between versions that touched it, newest first
     * @type {Array<MemberChange>}
     * @memberof TeamStatsMember
     */
    changes: Array<MemberChange>;
    /**
     * every analysis that judged it, newest first
     * @type {Array<MemberAssessmentEntry>}
     * @memberof TeamStatsMember
     */
    assessments: Array<MemberAssessmentEntry>;
}
/**
 * how its cost and working time spread over the runs it took part in; null when none was priced or timed
 * @export
 * @interface TeamStatsMemberPerRun
 */
export interface TeamStatsMemberPerRun {
    /**
     * 
     * @type {FigureSpread}
     * @memberof TeamStatsMemberPerRun
     */
    costUsd: FigureSpread | null;
    /**
     * 
     * @type {FigureSpread}
     * @memberof TeamStatsMemberPerRun
     */
    workedMs: FigureSpread | null;
}
/**
 * 
 * @export
 * @interface TeamStatsOutcomes
 */
export interface TeamStatsOutcomes {
    /**
     * 
     * @type {number}
     * @memberof TeamStatsOutcomes
     */
    total: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsOutcomes
     */
    accepted: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsOutcomes
     */
    changesRequested: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsOutcomes
     */
    notYet: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsOutcomes
     */
    notNeeded: number;
    /**
     * sent back at least once, those accepted since included
     * @type {number}
     * @memberof TeamStatsOutcomes
     */
    sentBackOnce: number;
    /**
     * 
     * @type {number}
     * @memberof TeamStatsOutcomes
     */
    firstTimeShare: number | null;
}
/**
 * 
 * @export
 * @interface TeamSummaryDto
 */
export interface TeamSummaryDto {
    /**
     * Library file name without the .team.yaml suffix
     * @type {string}
     * @memberof TeamSummaryDto
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof TeamSummaryDto
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof TeamSummaryDto
     */
    description: string | null;
    /**
     * 
     * @type {number}
     * @memberof TeamSummaryDto
     */
    memberCount: number;
    /**
     * 
     * @type {number}
     * @memberof TeamSummaryDto
     */
    stageCount: number;
    /**
     * Per-agent-kind member counts, only kinds present, stable order
     * @type {Array<AgentCount>}
     * @memberof TeamSummaryDto
     */
    agentCounts: Array<AgentCount>;
    /**
     * The first members in team order, drawn on the library card
     * @type {Array<TeamPortraitMember>}
     * @memberof TeamSummaryDto
     */
    portrait: Array<TeamPortraitMember>;
    /**
     * 
     * @type {string}
     * @memberof TeamSummaryDto
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof TeamSummaryDto
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamSummaryDto
     */
    basedOn: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamSummaryDto
     */
    insteadOf: string | null;
    /**
     * What it is called where its project is said already: the name of the team it follows, unless it has one of its own
     * @type {string}
     * @memberof TeamSummaryDto
     */
    shownName: string;
    /**
     * 
     * @type {TeamDifferences}
     * @memberof TeamSummaryDto
     */
    differences: TeamDifferences | null;
}
/**
 * 
 * @export
 * @interface TeamTrigger
 */
export interface TeamTrigger {
    /**
     * 
     * @type {string}
     * @memberof TeamTrigger
     */
    kind: TeamTriggerKindEnum;
    /**
     * Id of the member that handles the first message
     * @type {string}
     * @memberof TeamTrigger
     */
    member: string;
}


/**
 * @export
 */
export const TeamTriggerKindEnum = {
    FirstMessage: 'first-message'
} as const;
export type TeamTriggerKindEnum = typeof TeamTriggerKindEnum[keyof typeof TeamTriggerKindEnum];

/**
 * 
 * @export
 * @interface TeamVersionReachDto
 */
export interface TeamVersionReachDto {
    /**
     * the other teams that would read differently, by name
     * @type {Array<string>}
     * @memberof TeamVersionReachDto
     */
    teams: Array<string>;
    /**
     * the agents it changes that are not this team's alone, by name
     * @type {Array<string>}
     * @memberof TeamVersionReachDto
     */
    agents: Array<string>;
    /**
     * a team that could be reached cannot be read, so more may change
     * @type {boolean}
     * @memberof TeamVersionReachDto
     */
    unchecked: boolean;
}
/**
 * 
 * @export
 * @interface TeamVersionRestoredDto
 */
export interface TeamVersionRestoredDto {
    /**
     * 
     * @type {string}
     * @memberof TeamVersionRestoredDto
     */
    slug: string;
    /**
     * the team version the library file now holds
     * @type {string}
     * @memberof TeamVersionRestoredDto
     */
    version: string;
    /**
     * the file hash the next save must quote
     * @type {string}
     * @memberof TeamVersionRestoredDto
     */
    hash: string;
    /**
     * where the replaced file was copied, relative to the library
     * @type {string}
     * @memberof TeamVersionRestoredDto
     */
    backup: string;
}
/**
 * 
 * @export
 * @interface TeamVersionRow
 */
export interface TeamVersionRow {
    /**
     * 
     * @type {string}
     * @memberof TeamVersionRow
     */
    version: string | null;
    /**
     * 
     * @type {number}
     * @memberof TeamVersionRow
     */
    ordinal: number | null;
    /**
     * every run of it predates team copies, so the team was frozen after the run started
     * @type {boolean}
     * @memberof TeamVersionRow
     */
    inferred: boolean;
    /**
     * false only for the library team before its first run or restore records it
     * @type {boolean}
     * @memberof TeamVersionRow
     */
    recorded: boolean;
    /**
     * recorded while teams were node graphs; its diff is taken over the graph converted to a team
     * @type {boolean}
     * @memberof TeamVersionRow
     */
    preTeam: boolean;
    /**
     * 
     * @type {string}
     * @memberof TeamVersionRow
     */
    firstRunAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof TeamVersionRow
     */
    lastRunAt: string | null;
    /**
     * 
     * @type {VersionChanges}
     * @memberof TeamVersionRow
     */
    changes: VersionChanges | null;
    /**
     * 
     * @type {VersionFigures}
     * @memberof TeamVersionRow
     */
    figures: VersionFigures;
}
/**
 * 
 * @export
 * @interface TeamVersionRunFigures
 */
export interface TeamVersionRunFigures {
    /**
     * 
     * @type {number}
     * @memberof TeamVersionRunFigures
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof TeamVersionRunFigures
     */
    costPerRunUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof TeamVersionRunFigures
     */
    workedPerRunMs: number | null;
}
/**
 * 
 * @export
 * @interface TeamVersionsDto
 */
export interface TeamVersionsDto {
    /**
     * 
     * @type {string}
     * @memberof TeamVersionsDto
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof TeamVersionsDto
     */
    currentVersion: string | null;
    /**
     * newest first
     * @type {Array<TeamVersionRow>}
     * @memberof TeamVersionsDto
     */
    versions: Array<TeamVersionRow>;
    /**
     * 
     * @type {TeamVersionRow}
     * @memberof TeamVersionsDto
     */
    unversioned: TeamVersionRow | null;
    /**
     * folded over every run of the team, not summed from the rows
     * @type {VersionFigures}
     * @memberof TeamVersionsDto
     */
    totals: VersionFigures;
}
/**
 * 
 * @export
 * @interface ThreadAnalysisDto
 */
export interface ThreadAnalysisDto {
    /**
     * 
     * @type {ThreadOverviewDtoAnalysisAnalysis}
     * @memberof ThreadAnalysisDto
     */
    analysis: ThreadOverviewDtoAnalysisAnalysis | null;
}
/**
 * 
 * @export
 * @interface ThreadDoneDismissal
 */
export interface ThreadDoneDismissal {
    /**
     * The thread whose Done cards were dismissed
     * @type {string}
     * @memberof ThreadDoneDismissal
     */
    runId: string;
    /**
     * The manager chat seq of the newest Done row dismissed; every Done row of the thread at or below it draws nothing
     * @type {number}
     * @memberof ThreadDoneDismissal
     */
    throughSeq: number;
    /**
     * 
     * @type {string}
     * @memberof ThreadDoneDismissal
     */
    finishKey: string | null;
    /**
     * When the user last dismissed it, ISO 8601: a finish that came before it stays dismissed when the key it was dismissed under no longer reads the same
     * @type {string}
     * @memberof ThreadDoneDismissal
     */
    dismissedAt: string;
}
/**
 * 
 * @export
 * @interface ThreadLessonEstimateDto
 */
export interface ThreadLessonEstimateDto {
    /**
     * 
     * @type {LessonEstimate}
     * @memberof ThreadLessonEstimateDto
     */
    estimate: LessonEstimate;
    /**
     * 
     * @type {LessonTypicalSpend}
     * @memberof ThreadLessonEstimateDto
     */
    typical: LessonTypicalSpend | null;
    /**
     * 
     * @type {LessonEstimate}
     * @memberof ThreadLessonEstimateDto
     */
    check: LessonEstimate | null;
    /**
     * Learning signals past the last reflection; 0 = nothing worth reflecting on
     * @type {number}
     * @memberof ThreadLessonEstimateDto
     */
    signals: number;
    /**
     * Whether an archive that names no choice reflects on this thread: the lessons settings of the app, then its team, then its project
     * @type {boolean}
     * @memberof ThreadLessonEstimateDto
     */
    lessonsOn: boolean;
    /**
     * 
     * @type {number}
     * @memberof ThreadLessonEstimateDto
     */
    fromSeq: number;
    /**
     * 
     * @type {number}
     * @memberof ThreadLessonEstimateDto
     */
    toSeq: number;
}
/**
 * 
 * @export
 * @interface ThreadLessonsStateDto
 */
export interface ThreadLessonsStateDto {
    /**
     * Something past the last reflection exists and the thread may be reflected on
     * @type {boolean}
     * @memberof ThreadLessonsStateDto
     */
    reflectable: boolean;
    /**
     * 
     * @type {string}
     * @memberof ThreadLessonsStateDto
     */
    reflectionRunId: string | null;
    /**
     * 
     * @type {number}
     * @memberof ThreadLessonsStateDto
     */
    reflectedThroughSeq: number | null;
}
/**
 * 
 * @export
 * @interface ThreadMetrics
 */
export interface ThreadMetrics {
    /**
     * 
     * @type {GoalFigures}
     * @memberof ThreadMetrics
     */
    goals: GoalFigures;
    /**
     * 
     * @type {ThreadOutcomeCounts}
     * @memberof ThreadMetrics
     */
    outcomes: ThreadOutcomeCounts;
    /**
     * most called first
     * @type {Array<ToolUse>}
     * @memberof ThreadMetrics
     */
    tools: Array<ToolUse>;
    /**
     * finished calls of every tool
     * @type {number}
     * @memberof ThreadMetrics
     */
    toolCalls: number;
    /**
     * most called first
     * @type {Array<McpServerUse>}
     * @memberof ThreadMetrics
     */
    mcpServers: Array<McpServerUse>;
    /**
     * 
     * @type {Array<StageFigures>}
     * @memberof ThreadMetrics
     */
    stages: Array<StageFigures>;
    /**
     * one row per caller and callee, most calls first
     * @type {Array<MemberCall>}
     * @memberof ThreadMetrics
     */
    calls: Array<MemberCall>;
}
/**
 * 
 * @export
 * @interface ThreadOutcome
 */
export interface ThreadOutcome {
    /**
     * 
     * @type {ThreadOutcomeKind}
     * @memberof ThreadOutcome
     */
    kind: ThreadOutcomeKind;
    /**
     * 
     * @type {string}
     * @memberof ThreadOutcome
     */
    summary: string | null;
    /**
     * recorded: an agent called record_outcome; goals: derived from how its goals closed
     * @type {string}
     * @memberof ThreadOutcome
     */
    source: ThreadOutcomeSourceEnum;
    /**
     * 
     * @type {number}
     * @memberof ThreadOutcome
     */
    seq: number | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOutcome
     */
    at: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOutcome
     */
    needsYou: string | null;
    /**
     * 
     * @type {AskAction}
     * @memberof ThreadOutcome
     */
    action: AskAction | null;
    /**
     * When every pull request of the thread was seen merged, which ends a needsYou asking to merge; absent until then
     * @type {string}
     * @memberof ThreadOutcome
     */
    mergedAt?: string;
    /**
     * 
     * @type {string}
     * @memberof ThreadOutcome
     */
    mainPage: string | null;
    /**
     * An agent recorded success while a goal not dropped is open or not achieved; false for an outcome derived from the goals
     * @type {boolean}
     * @memberof ThreadOutcome
     */
    divergesFromGoals: boolean;
}


/**
 * @export
 */
export const ThreadOutcomeSourceEnum = {
    Recorded: 'recorded',
    Goals: 'goals'
} as const;
export type ThreadOutcomeSourceEnum = typeof ThreadOutcomeSourceEnum[keyof typeof ThreadOutcomeSourceEnum];

/**
 * 
 * @export
 * @interface ThreadOutcomeCounts
 */
export interface ThreadOutcomeCounts {
    /**
     * 
     * @type {number}
     * @memberof ThreadOutcomeCounts
     */
    success: number;
    /**
     * 
     * @type {number}
     * @memberof ThreadOutcomeCounts
     */
    partial: number;
    /**
     * 
     * @type {number}
     * @memberof ThreadOutcomeCounts
     */
    failed: number;
    /**
     * 
     * @type {number}
     * @memberof ThreadOutcomeCounts
     */
    abandoned: number;
    /**
     * runs whose outcome an agent recorded
     * @type {number}
     * @memberof ThreadOutcomeCounts
     */
    recorded: number;
    /**
     * runs whose outcome is read from their goals
     * @type {number}
     * @memberof ThreadOutcomeCounts
     */
    derived: number;
}

/**
 * 
 * @export
 */
export const ThreadOutcomeKind = {
    Success: 'success',
    Partial: 'partial',
    Failed: 'failed',
    Abandoned: 'abandoned'
} as const;
export type ThreadOutcomeKind = typeof ThreadOutcomeKind[keyof typeof ThreadOutcomeKind];

/**
 * 
 * @export
 * @interface ThreadOverviewDto
 */
export interface ThreadOverviewDto {
    /**
     * 
     * @type {ThreadOverviewDtoState}
     * @memberof ThreadOverviewDto
     */
    state: ThreadOverviewDtoState | null;
    /**
     * 
     * @type {ThreadOverviewDtoTotals}
     * @memberof ThreadOverviewDto
     */
    totals: ThreadOverviewDtoTotals | null;
    /**
     * 
     * @type {ThreadOverviewDtoTimeline}
     * @memberof ThreadOverviewDto
     */
    timeline: ThreadOverviewDtoTimeline | null;
    /**
     * 
     * @type {ThreadOverviewDtoArtifacts}
     * @memberof ThreadOverviewDto
     */
    artifacts: ThreadOverviewDtoArtifacts | null;
    /**
     * 
     * @type {ThreadOverviewDtoAnalysis}
     * @memberof ThreadOverviewDto
     */
    analysis: ThreadOverviewDtoAnalysis | null;
}
/**
 * 
 * @export
 * @interface ThreadOverviewDtoAnalysis
 */
export interface ThreadOverviewDtoAnalysis {
    /**
     * 
     * @type {ThreadOverviewDtoAnalysisAnalysis}
     * @memberof ThreadOverviewDtoAnalysis
     */
    analysis: ThreadOverviewDtoAnalysisAnalysis | null;
}
/**
 * 
 * @export
 * @interface ThreadOverviewDtoAnalysisAnalysis
 */
export interface ThreadOverviewDtoAnalysisAnalysis {
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    id: string;
    /**
     * 
     * @type {RunStatus}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    status: RunStatus;
    /**
     * 
     * @type {RunAwaiting}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    awaiting: RunAwaiting | null;
    /**
     * Units of background work this run is being held for; 0 when the agent itself is working
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    holdingFor: number;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    holdingUnit: ThreadOverviewDtoAnalysisAnalysisHoldingUnitEnum | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    activity: string | null;
    /**
     * Agents of this run waiting on their own calls; 0 when none is waiting
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    awaitingCalls: number;
    /**
     * Trigger members of this team run inside a turn (calls excluded); 0 when a message would be taken now
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    rootsWorking: number;
    /**
     * Detached commands this run still has running; 0 when none are out
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    shellsOpen: number;
    /**
     * Background sub-agents this run still has out; 0 when none are out
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    subagentsOut: number;
    /**
     * Monitors this run has running; 0 when none are
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    monitorsOpen: number;
    /**
     * Monitors the user stopped that their agents have not been told about yet; 0 when there are none
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    monitorsStopped: number;
    /**
     * The geniro tools of the calls an execute script stopped waiting on that still run, oldest first; their results reach the agent later, so the thread waits on them. Empty when none run
     * @type {Array<string>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    scriptWaits: Array<string>;
    /**
     * 
     * @type {RunCallsWait}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    callsWaiting: RunCallsWait | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    newestShellOpenedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    title: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    agentKind: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    teamId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    teamOrigin: ThreadOverviewDtoAnalysisAnalysisTeamOriginEnum | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    teamChild: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    agentId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    workerName: string | null;
    /**
     * Agents that joined this run while it ran, by the chat starting them or by the user; agentId is null for one described in the chat, which no library holds
     * @type {Array<RunDtoJoinedAgentsInner>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    joinedAgents: Array<RunDtoJoinedAgentsInner>;
    /**
     * Calls accepted in this chat that have not begun; waitsFor and hold name what was last found in the way
     * @type {Array<RunDtoPendingAgentCallsInner>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    pendingAgentCalls: Array<RunDtoPendingAgentCallsInner>;
    /**
     * The agents this ordinary chat started since the user last wrote, and those still at work, in start order; empty for a saved team's run and a system chat
     * @type {Array<RunAgentRow>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    agentRows: Array<RunAgentRow>;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    chatTeamSize: number | null;
    /**
     * Member ids removed from a team run's team while it ran — each finishes its running call, then leaves; empty for a chat
     * @type {Array<string>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    departedMembers: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    teamHash: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    leadMemberId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    cwd: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    startSha: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    startDirty: boolean | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    commitAddressTemplate: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    model: string | null;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    approval: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    effort: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    contextWindow: string | null;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    autoCompactPercent: number | null;
    /**
     * Every OTHER model setting this run's next turn asks for, keyed by the CLI's own parameter id; {} when none are set. Sent back verbatim — geniro holds no vocabulary for these
     * @type {{ [key: string]: string; }}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    modelParameters: { [key: string]: string; };
    /**
     * Whether this chat already holds a CLI session its next turn resumes, which freezes every model setting marked fixedPerSession; false for a team run
     * @type {boolean}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    sessionStarted: boolean;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    contextTokens: number | null;
    /**
     * Whether contextTokens is geniro's stand-in for an occupancy the CLI did not state; false when the CLI stated it
     * @type {boolean}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    contextEstimated: boolean;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    contextWindowTokens: number | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    configDir: string | null;
    /**
     * 
     * @type {ConfigDirPin}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    configDirPin: ConfigDirPin | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    groupId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    taskId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    taskIdentifier: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    location: string | null;
    /**
     * 
     * @type {RunMachine}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    machine: RunMachine | null;
    /**
     * A Mac of the user’s started it here, and approves what its cards change there
     * @type {boolean}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    fromMac?: ThreadOverviewDtoAnalysisAnalysisFromMacEnum;
    /**
     * 
     * @type {TaskRunPlace}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    workplace: TaskRunPlace | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    scheduleId: string | null;
    /**
     * The name of the access key this chat was started with; absent for a chat started in Geniro
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    startedWith?: string;
    /**
     * 
     * @type {TriggerSource}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    startedFrom: TriggerSource | null;
    /**
     * 
     * @type {RunProjectRef}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    project: RunProjectRef | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    analysisSourceRunId: string | null;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    analysisSourceSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    analysisTeamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    analysisPurpose: ThreadOverviewDtoAnalysisAnalysisAnalysisPurposeEnum | null;
    /**
     * 
     * @type {SystemChatKind}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    systemKind: SystemChatKind | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    editsTeamSlug: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    editsProjectId: string | null;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    pinnedPosition: number | null;
    /**
     * 
     * @type {RunGroupColor}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    color: RunGroupColor | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    createdAt: string;
    /**
     * The run's last-activity time
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    lastMessage: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    lastActivityAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    bumpedAt: string | null;
    /**
     * Pull requests this run opened, as captured from the agent output, and those its CLI recorded it touching; oldest first
     * @type {Array<DisplayedPullRequest>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    pullRequests: Array<DisplayedPullRequest>;
    /**
     * Calls a usage limit stopped that geniro continues when the window reopens
     * @type {Array<RunResetWake>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    resetWakes: Array<RunResetWake>;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    archivedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    attentionAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    seenAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    lastReadRootSeq: number | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    notes: string | null;
    /**
     * Each agent's own task list as it stands now, folded from the whole transcript
     * @type {Array<RunTaskGroup>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    taskList: Array<RunTaskGroup>;
    /**
     * 
     * @type {StageProgress}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    stages: StageProgress | null;
    /**
     * The run's goals as the goals tool and the user left them, open and closed
     * @type {Array<RunGoal>}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    goals: Array<RunGoal>;
    /**
     * 
     * @type {ThreadOutcome}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    outcome: ThreadOutcome | null;
    /**
     * 
     * @type {UserFlag}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    flag: UserFlag | null;
    /**
     * Whether geniro sends this thread its pull requests' failed checks and conflicts
     * @type {RunPullRequestFix}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    pullRequestFix: RunPullRequestFix;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    workedMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    toolCalls: number | null;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    promptCacheExpiresAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    promptCacheTtlMs: number | null;
    /**
     * 
     * @type {PromptCacheTtlReason}
     * @memberof ThreadOverviewDtoAnalysisAnalysis
     */
    promptCacheTtlReason: PromptCacheTtlReason | null;
}


/**
 * @export
 */
export const ThreadOverviewDtoAnalysisAnalysisHoldingUnitEnum = {
    Subagent: 'subagent',
    Command: 'command'
} as const;
export type ThreadOverviewDtoAnalysisAnalysisHoldingUnitEnum = typeof ThreadOverviewDtoAnalysisAnalysisHoldingUnitEnum[keyof typeof ThreadOverviewDtoAnalysisAnalysisHoldingUnitEnum];

/**
 * @export
 */
export const ThreadOverviewDtoAnalysisAnalysisTeamOriginEnum = {
    Chat: 'chat',
    Agent: 'agent'
} as const;
export type ThreadOverviewDtoAnalysisAnalysisTeamOriginEnum = typeof ThreadOverviewDtoAnalysisAnalysisTeamOriginEnum[keyof typeof ThreadOverviewDtoAnalysisAnalysisTeamOriginEnum];

/**
 * @export
 */
export const ThreadOverviewDtoAnalysisAnalysisFromMacEnum = {
    True: true
} as const;
export type ThreadOverviewDtoAnalysisAnalysisFromMacEnum = typeof ThreadOverviewDtoAnalysisAnalysisFromMacEnum[keyof typeof ThreadOverviewDtoAnalysisAnalysisFromMacEnum];

/**
 * @export
 */
export const ThreadOverviewDtoAnalysisAnalysisAnalysisPurposeEnum = {
    Review: 'review',
    Lessons: 'lessons',
    LessonsCheck: 'lessons_check',
    System: 'system'
} as const;
export type ThreadOverviewDtoAnalysisAnalysisAnalysisPurposeEnum = typeof ThreadOverviewDtoAnalysisAnalysisAnalysisPurposeEnum[keyof typeof ThreadOverviewDtoAnalysisAnalysisAnalysisPurposeEnum];

/**
 * 
 * @export
 * @interface ThreadOverviewDtoArtifacts
 */
export interface ThreadOverviewDtoArtifacts {
    /**
     * 
     * @type {Array<RunArtifact>}
     * @memberof ThreadOverviewDtoArtifacts
     */
    artifacts: Array<RunArtifact>;
}
/**
 * 
 * @export
 * @interface ThreadOverviewDtoState
 */
export interface ThreadOverviewDtoState {
    /**
     * the approval and question cards still waiting for an answer, oldest first
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ThreadOverviewDtoState
     */
    openRequests: Array<ChatHistoryDtoItemsInner>;
    /**
     * every call, in start order
     * @type {Array<RunCallState>}
     * @memberof ThreadOverviewDtoState
     */
    calls: Array<RunCallState>;
    /**
     * every delegate, in launch order
     * @type {Array<RunDelegateState>}
     * @memberof ThreadOverviewDtoState
     */
    delegates: Array<RunDelegateState>;
    /**
     * each dynamic workflow's launching call and reply, and its first and newest announcement
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ThreadOverviewDtoState
     */
    workflowRows: Array<ChatHistoryDtoItemsInner>;
    /**
     * every artifact-tool call and its reply
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ThreadOverviewDtoState
     */
    artifactRows: Array<ChatHistoryDtoItemsInner>;
    /**
     * every DETACHED command still running
     * @type {Array<OpenShell>}
     * @memberof ThreadOverviewDtoState
     */
    shells: Array<OpenShell>;
    /**
     * every conversation's monitors still running, in start order
     * @type {Array<OpenMonitor>}
     * @memberof ThreadOverviewDtoState
     */
    monitors: Array<OpenMonitor>;
    /**
     * the monitors the user stopped that their agents have not been told about yet
     * @type {Array<OwedMonitorStop>}
     * @memberof ThreadOverviewDtoState
     */
    stoppedMonitors: Array<OwedMonitorStop>;
    /**
     * the buttons agents published that can still be pressed, newest first
     * @type {Array<LiveAction>}
     * @memberof ThreadOverviewDtoState
     */
    actions: Array<LiveAction>;
    /**
     * every card agents drew with show_ui, in the order they were placed, with each one's newest version
     * @type {Array<SurfaceIndexEntry>}
     * @memberof ThreadOverviewDtoState
     */
    surfaces: Array<SurfaceIndexEntry>;
    /**
     * the unanswered tool calls of every conversation's open turn — the commands running in the foreground, whatever page a client holds
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ThreadOverviewDtoState
     */
    openToolCalls: Array<ChatHistoryDtoItemsInner>;
    /**
     * the cards still waiting on the user, in seq order: the run's newest recommendations card when no Apply names it, each lessons card with a lesson no outcome names yet, and the outcome rows already written for those lessons cards
     * @type {Array<ChatHistoryDtoItemsInner>}
     * @memberof ThreadOverviewDtoState
     */
    waitingCards: Array<ChatHistoryDtoItemsInner>;
    /**
     * the run's newest seq when this was read: what it says ended, ended — for anything that started at or before it
     * @type {number}
     * @memberof ThreadOverviewDtoState
     */
    throughSeq: number;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoState
     */
    turnStartedAt: string | null;
    /**
     * a 1:1 chat's open turn: how long the holds that have ended kept it waiting on background work it launched
     * @type {number}
     * @memberof ThreadOverviewDtoState
     */
    turnHeldMs: number;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoState
     */
    turnHeldSince: string | null;
    /**
     * a 1:1 chat's open turn: how long the approval and question cards it raised kept it waiting on the user until they were answered
     * @type {number}
     * @memberof ThreadOverviewDtoState
     */
    turnCardHeldMs: number;
}
/**
 * 
 * @export
 * @interface ThreadOverviewDtoTimeline
 */
export interface ThreadOverviewDtoTimeline {
    /**
     * 
     * @type {Array<ChatTimelineMarker>}
     * @memberof ThreadOverviewDtoTimeline
     */
    markers: Array<ChatTimelineMarker>;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoTimeline
     */
    partialReason: string | null;
    /**
     * newest first, at most 200
     * @type {Array<ChatTimelineEvent>}
     * @memberof ThreadOverviewDtoTimeline
     */
    events: Array<ChatTimelineEvent>;
    /**
     * 
     * @type {string}
     * @memberof ThreadOverviewDtoTimeline
     */
    eventsPartialReason: string | null;
}
/**
 * 
 * @export
 * @interface ThreadOverviewDtoTotals
 */
export interface ThreadOverviewDtoTotals {
    /**
     * 
     * @type {ChatTotals}
     * @memberof ThreadOverviewDtoTotals
     */
    totals: ChatTotals;
    /**
     * on a TEAM run, the merged wall-clock stretches in which some agent of it was working, with every `pausedSpans` stretch already cut out — a CLOCK reads their union, where `totals.workedMs` is a sum that runs N times faster while N agents work at once. Always empty for a chat, whose header draws its own clock
     * @type {Array<ActiveSpan>}
     * @memberof ThreadOverviewDtoTotals
     */
    activeSpans: Array<ActiveSpan>;
    /**
     * on a TEAM run, where it waited on the user — an approval or question card open with no background shell or sub-agent running. The header clock stands still through them, the open one included. Always empty for a chat
     * @type {Array<PausedSpan>}
     * @memberof ThreadOverviewDtoTotals
     */
    pausedSpans: Array<PausedSpan>;
    /**
     * 
     * @type {number}
     * @memberof ThreadOverviewDtoTotals
     */
    workingSince: number | null;
}
/**
 * 
 * @export
 * @interface ToldMonitorStopDto
 */
export interface ToldMonitorStopDto {
    /**
     * false when the agent has already been told, so nothing is left to say
     * @type {boolean}
     * @memberof ToldMonitorStopDto
     */
    telling: boolean;
}
/**
 * 
 * @export
 * @interface ToolUsageConfigAckDto
 */
export interface ToolUsageConfigAckDto {
    /**
     * 
     * @type {number}
     * @memberof ToolUsageConfigAckDto
     */
    toolCallLogRetentionDays: number | null;
}
/**
 * 
 * @export
 * @interface ToolUsageConfigDto
 */
export interface ToolUsageConfigDto {
    /**
     * 
     * @type {number}
     * @memberof ToolUsageConfigDto
     */
    toolCallLogRetentionDays: number | null;
}
/**
 * 
 * @export
 * @interface ToolUsageListDto
 */
export interface ToolUsageListDto {
    /**
     * 
     * @type {string}
     * @memberof ToolUsageListDto
     */
    countingSince: string | null;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageListDto
     */
    liveSince: string | null;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageListDto
     */
    originsSince: string | null;
    /**
     * every subject with a call
     * @type {Array<ToolUsageRow>}
     * @memberof ToolUsageListDto
     */
    rows: Array<ToolUsageRow>;
    /**
     * Geniro tools and capabilities this build has, never used
     * @type {Array<ToolUsageRow>}
     * @memberof ToolUsageListDto
     */
    neverCalled: Array<ToolUsageRow>;
}
/**
 * 
 * @export
 * @interface ToolUsageRow
 */
export interface ToolUsageRow {
    /**
     * 
     * @type {string}
     * @memberof ToolUsageRow
     */
    subjectKind: ToolUsageRowSubjectKindEnum;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageRow
     */
    subject: string;
    /**
     * the MCP server a tool came from (geniro for this app's own); empty for a CLI's own tool and for non-tools
     * @type {string}
     * @memberof ToolUsageRow
     */
    source: string;
    /**
     * 
     * @type {number}
     * @memberof ToolUsageRow
     */
    calls: number;
    /**
     * of the calls, made by sub-agents
     * @type {number}
     * @memberof ToolUsageRow
     */
    subagentCalls: number;
    /**
     * of the calls, made inside a Geniro code-mode script (execute)
     * @type {number}
     * @memberof ToolUsageRow
     */
    scriptCalls: number;
    /**
     * of the calls, made inside the CLI's own code mode
     * @type {number}
     * @memberof ToolUsageRow
     */
    cliScriptCalls: number;
    /**
     * the CLIs that called it, the most calls first
     * @type {Array<string>}
     * @memberof ToolUsageRow
     */
    agents: Array<string>;
    /**
     * calls that ended in an error, refused ones included
     * @type {number}
     * @memberof ToolUsageRow
     */
    errors: number;
    /**
     * refusals the daemon attributed: a Geniro tool refused the input, or the user denied the permission; such a call usually also ended as an error, so most refusals are counted in errors too
     * @type {number}
     * @memberof ToolUsageRow
     */
    refused: number;
    /**
     * 
     * @type {number}
     * @memberof ToolUsageRow
     */
    avgDurationMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof ToolUsageRow
     */
    avgResultChars: number | null;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageRow
     */
    firstAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageRow
     */
    lastAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageRow
     */
    firstKnownAt: string | null;
    /**
     * 
     * @type {number}
     * @memberof ToolUsageRow
     */
    offeredSessions: number | null;
    /**
     * 
     * @type {boolean}
     * @memberof ToolUsageRow
     */
    removalEligible: boolean;
}


/**
 * @export
 */
export const ToolUsageRowSubjectKindEnum = {
    Tool: 'tool',
    Capability: 'capability',
    Skill: 'skill',
    Command: 'command'
} as const;
export type ToolUsageRowSubjectKindEnum = typeof ToolUsageRowSubjectKindEnum[keyof typeof ToolUsageRowSubjectKindEnum];

/**
 * 
 * @export
 * @interface ToolUsageSubjectDto
 */
export interface ToolUsageSubjectDto {
    /**
     * 
     * @type {ToolUsageRow}
     * @memberof ToolUsageSubjectDto
     */
    row: ToolUsageRow;
    /**
     * 
     * @type {Array<ToolUsageSubjectDtoByAgentInner>}
     * @memberof ToolUsageSubjectDto
     */
    byAgent: Array<ToolUsageSubjectDtoByAgentInner>;
    /**
     * 
     * @type {Array<ToolUsageSubjectDtoByOriginInner>}
     * @memberof ToolUsageSubjectDto
     */
    byOrigin: Array<ToolUsageSubjectDtoByOriginInner>;
    /**
     * 
     * @type {Array<ToolUsageSubjectDtoByProjectInner>}
     * @memberof ToolUsageSubjectDto
     */
    byProject: Array<ToolUsageSubjectDtoByProjectInner>;
}
/**
 * 
 * @export
 * @interface ToolUsageSubjectDtoByAgentInner
 */
export interface ToolUsageSubjectDtoByAgentInner {
    /**
     * 
     * @type {number}
     * @memberof ToolUsageSubjectDtoByAgentInner
     */
    calls: number;
    /**
     * 
     * @type {number}
     * @memberof ToolUsageSubjectDtoByAgentInner
     */
    errors: number;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageSubjectDtoByAgentInner
     */
    agentKind: string | null;
}
/**
 * 
 * @export
 * @interface ToolUsageSubjectDtoByOriginInner
 */
export interface ToolUsageSubjectDtoByOriginInner {
    /**
     * 
     * @type {number}
     * @memberof ToolUsageSubjectDtoByOriginInner
     */
    calls: number;
    /**
     * 
     * @type {number}
     * @memberof ToolUsageSubjectDtoByOriginInner
     */
    errors: number;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageSubjectDtoByOriginInner
     */
    origin: ToolUsageSubjectDtoByOriginInnerOriginEnum;
}


/**
 * @export
 */
export const ToolUsageSubjectDtoByOriginInnerOriginEnum = {
    Direct: 'direct',
    Subagent: 'subagent',
    Script: 'script',
    CliScript: 'cliScript'
} as const;
export type ToolUsageSubjectDtoByOriginInnerOriginEnum = typeof ToolUsageSubjectDtoByOriginInnerOriginEnum[keyof typeof ToolUsageSubjectDtoByOriginInnerOriginEnum];

/**
 * 
 * @export
 * @interface ToolUsageSubjectDtoByProjectInner
 */
export interface ToolUsageSubjectDtoByProjectInner {
    /**
     * 
     * @type {number}
     * @memberof ToolUsageSubjectDtoByProjectInner
     */
    calls: number;
    /**
     * 
     * @type {number}
     * @memberof ToolUsageSubjectDtoByProjectInner
     */
    errors: number;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageSubjectDtoByProjectInner
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof ToolUsageSubjectDtoByProjectInner
     */
    name: string | null;
}
/**
 * 
 * @export
 * @interface ToolUse
 */
export interface ToolUse {
    /**
     * 
     * @type {string}
     * @memberof ToolUse
     */
    tool: string;
    /**
     * 
     * @type {string}
     * @memberof ToolUse
     */
    mcpServer: string | null;
    /**
     * 
     * @type {number}
     * @memberof ToolUse
     */
    calls: number;
    /**
     * 
     * @type {number}
     * @memberof ToolUse
     */
    errors: number;
    /**
     * 
     * @type {number}
     * @memberof ToolUse
     */
    avgMs: number | null;
    /**
     * 
     * @type {number}
     * @memberof ToolUse
     */
    totalMs: number | null;
}
/**
 * 
 * @export
 * @interface TrackerConnectedDto
 */
export interface TrackerConnectedDto {
    /**
     * The global connection, added or already there
     * @type {string}
     * @memberof TrackerConnectedDto
     */
    name: string;
}
/**
 * 
 * @export
 * @interface TrackerConnection
 */
export interface TrackerConnection {
    /**
     * 
     * @type {TrackerConnectionRef}
     * @memberof TrackerConnection
     */
    ref: TrackerConnectionRef;
    /**
     * 
     * @type {IssueTrackerKind}
     * @memberof TrackerConnection
     */
    kind: IssueTrackerKind;
    /**
     * The tracker, as a person calls it
     * @type {string}
     * @memberof TrackerConnection
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof TrackerConnection
     */
    status: TrackerConnectionStatusEnum;
}


/**
 * @export
 */
export const TrackerConnectionStatusEnum = {
    Ready: 'ready',
    NeedsSignIn: 'needs_sign_in',
    Off: 'off',
    Failed: 'failed',
    NotReady: 'not_ready'
} as const;
export type TrackerConnectionStatusEnum = typeof TrackerConnectionStatusEnum[keyof typeof TrackerConnectionStatusEnum];

/**
 * 
 * @export
 * @interface TrackerConnectionRef
 */
export interface TrackerConnectionRef {
    /**
     * 
     * @type {string}
     * @memberof TrackerConnectionRef
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerConnectionRef
     */
    name: string;
}
/**
 * 
 * @export
 * @interface TrackerConnectionsDto
 */
export interface TrackerConnectionsDto {
    /**
     * 
     * @type {Array<TrackerConnection>}
     * @memberof TrackerConnectionsDto
     */
    connections: Array<TrackerConnection>;
}

/**
 * 
 * @export
 */
export const TrackerFailureCode = {
    TrackerNotReady: 'TRACKER_NOT_READY',
    TrackerToolsChanged: 'TRACKER_TOOLS_CHANGED',
    TrackerRefused: 'TRACKER_REFUSED',
    TrackerBusy: 'TRACKER_BUSY',
    TrackerNoAnswer: 'TRACKER_NO_ANSWER',
    TrackerNoSite: 'TRACKER_NO_SITE',
    TrackerOff: 'TRACKER_OFF',
    TrackerIssueMissing: 'TRACKER_ISSUE_MISSING'
} as const;
export type TrackerFailureCode = typeof TrackerFailureCode[keyof typeof TrackerFailureCode];

/**
 * 
 * @export
 * @interface TrackerIssueCard
 */
export interface TrackerIssueCard {
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueCard
     */
    taskId: string;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueCard
     */
    identifier: string | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueCard
     */
    projectId: string;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueCard
     */
    projectName: string;
    /**
     * False for a card somebody filed from the key by hand
     * @type {boolean}
     * @memberof TrackerIssueCard
     */
    linked: boolean;
}
/**
 * 
 * @export
 * @interface TrackerIssueRow
 */
export interface TrackerIssueRow {
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    key: string;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    url: string | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    title: string;
    /**
     * 
     * @type {TaskTrackerStatus}
     * @memberof TrackerIssueRow
     */
    status: TaskTrackerStatus | null;
    /**
     * 
     * @type {TrackerStage}
     * @memberof TrackerIssueRow
     */
    stage: TrackerStage | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    updatedAt: string | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    site: string | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    description?: string | null;
    /**
     * 
     * @type {TaskPriority}
     * @memberof TrackerIssueRow
     */
    priority?: TaskPriority;
    /**
     * 
     * @type {TaskType}
     * @memberof TrackerIssueRow
     */
    type?: TaskType;
    /**
     * 
     * @type {Array<string>}
     * @memberof TrackerIssueRow
     */
    labels?: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    dueDate?: string | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    project?: string | null;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssueRow
     */
    assignee?: string | null;
    /**
     * The live cards of this issue, on every board
     * @type {Array<TrackerIssueCard>}
     * @memberof TrackerIssueRow
     */
    cards: Array<TrackerIssueCard>;
}


/**
 * 
 * @export
 * @interface TrackerIssuesDto
 */
export interface TrackerIssuesDto {
    /**
     * 
     * @type {Array<TrackerIssueRow>}
     * @memberof TrackerIssuesDto
     */
    issues: Array<TrackerIssueRow>;
    /**
     * The tracker holds more than was read
     * @type {boolean}
     * @memberof TrackerIssuesDto
     */
    more: boolean;
    /**
     * The Jira sites that did not answer
     * @type {Array<string>}
     * @memberof TrackerIssuesDto
     */
    silentSites: Array<string>;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssuesDto
     */
    readAt: string;
}
/**
 * 
 * @export
 * @interface TrackerIssuesRequestDto
 */
export interface TrackerIssuesRequestDto {
    /**
     * 
     * @type {string}
     * @memberof TrackerIssuesRequestDto
     */
    projectId: string;
    /**
     * 
     * @type {TrackerConnectionRef}
     * @memberof TrackerIssuesRequestDto
     */
    connection: TrackerConnectionRef;
    /**
     * 
     * @type {string}
     * @memberof TrackerIssuesRequestDto
     */
    query?: string;
}

/**
 * 
 * @export
 */
export const TrackerStage = {
    Started: 'started',
    Todo: 'todo',
    Backlog: 'backlog',
    Triage: 'triage'
} as const;
export type TrackerStage = typeof TrackerStage[keyof typeof TrackerStage];

/**
 * 
 * @export
 * @interface TranscribeSpeechDto
 */
export interface TranscribeSpeechDto {
    /**
     * 
     * @type {string}
     * @memberof TranscribeSpeechDto
     */
    pcm: string;
    /**
     * 
     * @type {string}
     * @memberof TranscribeSpeechDto
     */
    language: TranscribeSpeechDtoLanguageEnum;
    /**
     * 
     * @type {Array<string>}
     * @memberof TranscribeSpeechDto
     */
    words: Array<string>;
}


/**
 * @export
 */
export const TranscribeSpeechDtoLanguageEnum = {
    Auto: 'auto',
    Ru: 'ru',
    En: 'en'
} as const;
export type TranscribeSpeechDtoLanguageEnum = typeof TranscribeSpeechDtoLanguageEnum[keyof typeof TranscribeSpeechDtoLanguageEnum];

/**
 * 
 * @export
 * @interface Trigger
 */
export interface Trigger {
    /**
     * 
     * @type {string}
     * @memberof Trigger
     */
    id: string;
    /**
     * 
     * @type {TriggerSource}
     * @memberof Trigger
     */
    source: TriggerSource;
    /**
     * The team it belongs to
     * @type {TriggerTeam}
     * @memberof Trigger
     */
    team: TriggerTeam;
    /**
     * 
     * @type {TriggerTeam}
     * @memberof Trigger
     */
    runs: TriggerTeam | null;
    /**
     * 
     * @type {string}
     * @memberof Trigger
     */
    problem: string | null;
    /**
     * 
     * @type {string}
     * @memberof Trigger
     */
    projectId: string;
    /**
     * The channel it listens in, or `direct` for direct messages
     * @type {string}
     * @memberof Trigger
     */
    place: string;
    /**
     * 
     * @type {string}
     * @memberof Trigger
     */
    placeName: string;
    /**
     * 
     * @type {boolean}
     * @memberof Trigger
     */
    enabled: boolean;
    /**
     * 
     * @type {string}
     * @memberof Trigger
     */
    createdAt: string;
}


/**
 * 
 * @export
 * @interface TriggerRunStartedDto
 */
export interface TriggerRunStartedDto {
    /**
     * 
     * @type {string}
     * @memberof TriggerRunStartedDto
     */
    runId: string;
}

/**
 * 
 * @export
 */
export const TriggerSource = {
    Slack: 'slack'
} as const;
export type TriggerSource = typeof TriggerSource[keyof typeof TriggerSource];

/**
 * 
 * @export
 * @interface TriggerStartFailedDto
 */
export interface TriggerStartFailedDto {
    /**
     * 
     * @type {string}
     * @memberof TriggerStartFailedDto
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface TriggerTeam
 */
export interface TriggerTeam {
    /**
     * 
     * @type {string}
     * @memberof TriggerTeam
     */
    slug: string;
    /**
     * 
     * @type {string}
     * @memberof TriggerTeam
     */
    name: string;
}
/**
 * 
 * @export
 * @interface TriggersDto
 */
export interface TriggersDto {
    /**
     * 
     * @type {Array<Trigger>}
     * @memberof TriggersDto
     */
    triggers: Array<Trigger>;
}
/**
 * 
 * @export
 * @interface TrustFolderDto
 */
export interface TrustFolderDto {
    /**
     * the seq of the error row whose folder the agent CLI refused
     * @type {number}
     * @memberof TrustFolderDto
     */
    seq: number;
}
/**
 * 
 * @export
 * @interface UiFreezeAckDto
 */
export interface UiFreezeAckDto {
    /**
     * 
     * @type {boolean}
     * @memberof UiFreezeAckDto
     */
    written: boolean;
}
/**
 * 
 * @export
 * @interface UiFreezeRecordDto
 */
export interface UiFreezeRecordDto {
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDto
     */
    kind: UiFreezeRecordDtoKindEnum;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    ms: number;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDto
     */
    client: UiFreezeRecordDtoClientEnum;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDto
     */
    userAgent: string;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDto
     */
    viewport: string;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDto
     */
    screen: string;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDto
     */
    from?: string;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDto
     */
    control?: string;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    longestBlockMs?: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    domNodes?: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    transcriptRows?: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    fromDomNodes?: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    fromTranscriptRows?: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    sinceLoadMs: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    sinceForegroundMs: number;
    /**
     * 
     * @type {UiFreezeRecordDtoUiFreezeInput}
     * @memberof UiFreezeRecordDto
     */
    lastInput?: UiFreezeRecordDtoUiFreezeInput;
    /**
     * 
     * @type {Array<UiFreezeRecordDtoUiFreezeRequest>}
     * @memberof UiFreezeRecordDto
     */
    requests: Array<UiFreezeRecordDtoUiFreezeRequest>;
    /**
     * 
     * @type {Array<UiFreezeRecordDtoSocketEventsInner>}
     * @memberof UiFreezeRecordDto
     */
    socketEvents: Array<UiFreezeRecordDtoSocketEventsInner>;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDto
     */
    droppedBefore: number;
}


/**
 * @export
 */
export const UiFreezeRecordDtoKindEnum = {
    Stall: 'stall',
    SlowInput: 'slow-input',
    EndedUnresponsive: 'ended-unresponsive'
} as const;
export type UiFreezeRecordDtoKindEnum = typeof UiFreezeRecordDtoKindEnum[keyof typeof UiFreezeRecordDtoKindEnum];

/**
 * @export
 */
export const UiFreezeRecordDtoClientEnum = {
    Desktop: 'desktop',
    PairedDevice: 'paired-device'
} as const;
export type UiFreezeRecordDtoClientEnum = typeof UiFreezeRecordDtoClientEnum[keyof typeof UiFreezeRecordDtoClientEnum];

/**
 * 
 * @export
 * @interface UiFreezeRecordDtoSocketEventsInner
 */
export interface UiFreezeRecordDtoSocketEventsInner {
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDtoSocketEventsInner
     */
    name: string;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDtoSocketEventsInner
     */
    count: number;
}
/**
 * 
 * @export
 * @interface UiFreezeRecordDtoUiFreezeInput
 */
export interface UiFreezeRecordDtoUiFreezeInput {
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDtoUiFreezeInput
     */
    control: string;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDtoUiFreezeInput
     */
    from: string;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDtoUiFreezeInput
     */
    to: string;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDtoUiFreezeInput
     */
    ms: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDtoUiFreezeInput
     */
    msBefore: number;
}
/**
 * 
 * @export
 * @interface UiFreezeRecordDtoUiFreezeRequest
 */
export interface UiFreezeRecordDtoUiFreezeRequest {
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDtoUiFreezeRequest
     */
    method: UiFreezeRecordDtoUiFreezeRequestMethodEnum;
    /**
     * 
     * @type {string}
     * @memberof UiFreezeRecordDtoUiFreezeRequest
     */
    path: string;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDtoUiFreezeRequest
     */
    ms: number;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDtoUiFreezeRequest
     */
    status: number | null;
    /**
     * 
     * @type {number}
     * @memberof UiFreezeRecordDtoUiFreezeRequest
     */
    bytes: number | null;
    /**
     * 
     * @type {boolean}
     * @memberof UiFreezeRecordDtoUiFreezeRequest
     */
    open: boolean;
}


/**
 * @export
 */
export const UiFreezeRecordDtoUiFreezeRequestMethodEnum = {
    Get: 'GET',
    Post: 'POST',
    Put: 'PUT',
    Patch: 'PATCH',
    Delete: 'DELETE',
    Head: 'HEAD',
    Options: 'OPTIONS',
    Other: 'OTHER'
} as const;
export type UiFreezeRecordDtoUiFreezeRequestMethodEnum = typeof UiFreezeRecordDtoUiFreezeRequestMethodEnum[keyof typeof UiFreezeRecordDtoUiFreezeRequestMethodEnum];

/**
 * 
 * @export
 * @interface UiLogDto
 */
export interface UiLogDto {
    /**
     * 
     * @type {DebugLevel}
     * @memberof UiLogDto
     */
    level: DebugLevel;
    /**
     * 
     * @type {string}
     * @memberof UiLogDto
     */
    message: string;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof UiLogDto
     */
    context?: { [key: string]: string; } | null;
}


/**
 * 
 * @export
 * @interface UnendedSignInsDto
 */
export interface UnendedSignInsDto {
    /**
     * 
     * @type {Array<UnendedSignInsDtoSignInsInner>}
     * @memberof UnendedSignInsDto
     */
    signIns: Array<UnendedSignInsDtoSignInsInner>;
}
/**
 * 
 * @export
 * @interface UnendedSignInsDtoSignInsInner
 */
export interface UnendedSignInsDtoSignInsInner {
    /**
     * 
     * @type {string}
     * @memberof UnendedSignInsDtoSignInsInner
     */
    id: string;
    /**
     * What it signs in to
     * @type {string}
     * @memberof UnendedSignInsDtoSignInsInner
     */
    account: string;
    /**
     * 
     * @type {string}
     * @memberof UnendedSignInsDtoSignInsInner
     */
    vendor: string;
    /**
     * 
     * @type {string}
     * @memberof UnendedSignInsDtoSignInsInner
     */
    endUrl: string | null;
    /**
     * Where it is ended by hand, when no address is known
     * @type {string}
     * @memberof UnendedSignInsDtoSignInsInner
     */
    endWhere: string;
    /**
     * When it was erased there
     * @type {string}
     * @memberof UnendedSignInsDtoSignInsInner
     */
    at: string;
}
/**
 * 
 * @export
 * @interface UnlinkCardRequestDto
 */
export interface UnlinkCardRequestDto {
    /**
     * 
     * @type {string}
     * @memberof UnlinkCardRequestDto
     */
    taskId: string;
}
/**
 * 
 * @export
 * @interface UnreadableAgent
 */
export interface UnreadableAgent {
    /**
     * 
     * @type {string}
     * @memberof UnreadableAgent
     */
    id: string;
    /**
     * Absolute path of the file
     * @type {string}
     * @memberof UnreadableAgent
     */
    path: string;
    /**
     * 
     * @type {string}
     * @memberof UnreadableAgent
     */
    reason: string;
}
/**
 * 
 * @export
 * @interface UnreadableTeamDto
 */
export interface UnreadableTeamDto {
    /**
     * Library file name without the .team.yaml suffix
     * @type {string}
     * @memberof UnreadableTeamDto
     */
    slug: string;
    /**
     * The name the file states, or its slug when it states none
     * @type {string}
     * @memberof UnreadableTeamDto
     */
    name: string;
    /**
     * Absolute path of the file
     * @type {string}
     * @memberof UnreadableTeamDto
     */
    path: string;
    /**
     * False for a file whose name cannot be a team slug: nothing is filed under it and only its delete takes it
     * @type {boolean}
     * @memberof UnreadableTeamDto
     */
    nameUsable: boolean;
    /**
     * Why it does not load
     * @type {string}
     * @memberof UnreadableTeamDto
     */
    reason: string;
    /**
     * Last write of the file, ISO-8601
     * @type {string}
     * @memberof UnreadableTeamDto
     */
    updatedAt: string;
    /**
     * 
     * @type {string}
     * @memberof UnreadableTeamDto
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof UnreadableTeamDto
     */
    basedOn: string | null;
}
/**
 * 
 * @export
 * @interface UnrevokedToken
 */
export interface UnrevokedToken {
    /**
     * 
     * @type {string}
     * @memberof UnrevokedToken
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof UnrevokedToken
     */
    host: string;
    /**
     * As the host lists it
     * @type {string}
     * @memberof UnrevokedToken
     */
    name: string;
    /**
     * 
     * @type {string}
     * @memberof UnrevokedToken
     */
    url: string;
}
/**
 * 
 * @export
 * @interface UpdateChatSettingsDto
 */
export interface UpdateChatSettingsDto {
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof UpdateChatSettingsDto
     */
    approval?: ChatApprovalMode;
    /**
     * 
     * @type {string}
     * @memberof UpdateChatSettingsDto
     */
    model?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateChatSettingsDto
     */
    effort?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateChatSettingsDto
     */
    contextWindow?: string | null;
    /**
     * 
     * @type {number}
     * @memberof UpdateChatSettingsDto
     */
    autoCompactPercent?: number | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof UpdateChatSettingsDto
     */
    modelParameters?: { [key: string]: string; } | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateChatSettingsDto
     */
    configDir?: string | null;
}


/**
 * 
 * @export
 * @interface UpdateKnowledgeDto
 */
export interface UpdateKnowledgeDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateKnowledgeDto
     */
    title: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateKnowledgeDto
     */
    whenToRead: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateKnowledgeDto
     */
    body: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateKnowledgeDto
     */
    handle?: string;
    /**
     * 
     * @type {number}
     * @memberof UpdateKnowledgeDto
     */
    rev: number;
}
/**
 * 
 * @export
 * @interface UpdateLabelInstructionDto
 */
export interface UpdateLabelInstructionDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateLabelInstructionDto
     */
    label?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateLabelInstructionDto
     */
    projectId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateLabelInstructionDto
     */
    instructions?: string;
}
/**
 * 
 * @export
 * @interface UpdateLessonRuleDto
 */
export interface UpdateLessonRuleDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateLessonRuleDto
     */
    title?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateLessonRuleDto
     */
    rule?: string;
    /**
     * 
     * @type {Array<string>}
     * @memberof UpdateLessonRuleDto
     */
    notDuplicateOf?: Array<string>;
}
/**
 * 
 * @export
 * @interface UpdateMemoryDto
 */
export interface UpdateMemoryDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateMemoryDto
     */
    status?: UpdateMemoryDtoStatusEnum;
    /**
     * With `status`: the status the entry was shown in. Refused MEMORY_STALE once it stands in another, so a restore never approves an entry that waits for review
     * @type {string}
     * @memberof UpdateMemoryDto
     */
    from?: UpdateMemoryDtoFromEnum;
    /**
     * 
     * @type {number}
     * @memberof UpdateMemoryDto
     */
    rev?: number;
    /**
     * 
     * @type {string}
     * @memberof UpdateMemoryDto
     */
    title?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateMemoryDto
     */
    body?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateMemoryDto
     */
    type?: UpdateMemoryDtoTypeEnum;
    /**
     * 
     * @type {string}
     * @memberof UpdateMemoryDto
     */
    projectId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateMemoryDto
     */
    teamSlug?: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof UpdateMemoryDto
     */
    notDuplicateOf?: Array<string>;
}


/**
 * @export
 */
export const UpdateMemoryDtoStatusEnum = {
    Active: 'active',
    Forgotten: 'forgotten'
} as const;
export type UpdateMemoryDtoStatusEnum = typeof UpdateMemoryDtoStatusEnum[keyof typeof UpdateMemoryDtoStatusEnum];

/**
 * @export
 */
export const UpdateMemoryDtoFromEnum = {
    Active: 'active',
    Pending: 'pending',
    Forgotten: 'forgotten'
} as const;
export type UpdateMemoryDtoFromEnum = typeof UpdateMemoryDtoFromEnum[keyof typeof UpdateMemoryDtoFromEnum];

/**
 * @export
 */
export const UpdateMemoryDtoTypeEnum = {
    User: 'user',
    Feedback: 'feedback',
    Project: 'project',
    Reference: 'reference'
} as const;
export type UpdateMemoryDtoTypeEnum = typeof UpdateMemoryDtoTypeEnum[keyof typeof UpdateMemoryDtoTypeEnum];

/**
 * 
 * @export
 * @interface UpdateProjectDto
 */
export interface UpdateProjectDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    name?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    folder?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    groupId?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    description?: string | null;
    /**
     * 
     * @type {Array<ProjectInstructionBlock>}
     * @memberof UpdateProjectDto
     */
    instructionBlocks?: Array<ProjectInstructionBlock> | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    teamSlug?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    agentId?: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof UpdateProjectDto
     */
    createWorktree?: boolean;
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    location?: string | null;
    /**
     * 
     * @type {LessonOverride}
     * @memberof UpdateProjectDto
     */
    lessons?: LessonOverride | null;
    /**
     * 
     * @type {CommitAttributionMode}
     * @memberof UpdateProjectDto
     */
    commitAttribution?: CommitAttributionMode | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateProjectDto
     */
    githubAccount?: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof UpdateProjectDto
     */
    autopilotEnabled?: boolean;
    /**
     * 
     * @type {UpdateProjectDtoAutopilotIntakeStatus}
     * @memberof UpdateProjectDto
     */
    autopilotIntakeStatus?: UpdateProjectDtoAutopilotIntakeStatus;
    /**
     * 
     * @type {number}
     * @memberof UpdateProjectDto
     */
    autopilotMaxConcurrent?: number;
    /**
     * 
     * @type {number}
     * @memberof UpdateProjectDto
     */
    expectedInstructionsRevision?: number;
}



/**
 * 
 * @export
 */
export const UpdateProjectDtoAutopilotIntakeStatus = {
    Backlog: 'backlog',
    Todo: 'todo',
    InProgress: 'in_progress',
    InReview: 'in_review',
    Failed: 'failed'
} as const;
export type UpdateProjectDtoAutopilotIntakeStatus = typeof UpdateProjectDtoAutopilotIntakeStatus[keyof typeof UpdateProjectDtoAutopilotIntakeStatus];

/**
 * 
 * @export
 * @interface UpdateRunGroupDto
 */
export interface UpdateRunGroupDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateRunGroupDto
     */
    name?: string;
    /**
     * 
     * @type {RunGroupColor}
     * @memberof UpdateRunGroupDto
     */
    color?: RunGroupColor;
    /**
     * 
     * @type {boolean}
     * @memberof UpdateRunGroupDto
     */
    collapsed?: boolean;
    /**
     * 
     * @type {string}
     * @memberof UpdateRunGroupDto
     */
    autoCwd?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateRunGroupDto
     */
    autoTeamId?: string | null;
}


/**
 * 
 * @export
 * @interface UpdateScheduleDto
 */
export interface UpdateScheduleDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateScheduleDto
     */
    projectId?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateScheduleDto
     */
    name?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateScheduleDto
     */
    prompt?: string;
    /**
     * 
     * @type {CreateScheduleDtoTarget}
     * @memberof UpdateScheduleDto
     */
    target?: CreateScheduleDtoTarget;
    /**
     * 
     * @type {ScheduleRepeat}
     * @memberof UpdateScheduleDto
     */
    repeat?: ScheduleRepeat;
    /**
     * 
     * @type {boolean}
     * @memberof UpdateScheduleDto
     */
    enabled?: boolean;
}
/**
 * 
 * @export
 * @interface UpdateTaskDto
 */
export interface UpdateTaskDto {
    /**
     * 
     * @type {TaskType}
     * @memberof UpdateTaskDto
     */
    type?: TaskType;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    parentId?: string | null;
    /**
     * 
     * @type {TaskHandoff}
     * @memberof UpdateTaskDto
     */
    handoff?: TaskHandoff;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    title?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    description?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    expectedDescription?: string | null;
    /**
     * 
     * @type {Array<string>}
     * @memberof UpdateTaskDto
     */
    labels?: Array<string>;
    /**
     * Ids of cards of the same project this card waits on; the autopilot starts it only once all are done
     * @type {Array<string>}
     * @memberof UpdateTaskDto
     */
    blockedBy?: Array<string>;
    /**
     * 
     * @type {TaskPriority}
     * @memberof UpdateTaskDto
     */
    priority?: TaskPriority;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    dueDate?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    folder?: string | null;
    /**
     * 
     * @type {AgentKind}
     * @memberof UpdateTaskDto
     */
    agentKind?: AgentKind | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    model?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    effort?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    contextWindow?: string | null;
    /**
     * 
     * @type {{ [key: string]: string; }}
     * @memberof UpdateTaskDto
     */
    modelParameters?: { [key: string]: string; } | null;
    /**
     * 
     * @type {ChatApprovalMode}
     * @memberof UpdateTaskDto
     */
    approval?: ChatApprovalMode | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    configDir?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    teamSlug?: string | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    agentId?: string | null;
    /**
     * 
     * @type {boolean}
     * @memberof UpdateTaskDto
     */
    createWorktree?: boolean | null;
    /**
     * 
     * @type {string}
     * @memberof UpdateTaskDto
     */
    location?: string | null;
}


/**
 * 
 * @export
 * @interface UpdateTriggerDto
 */
export interface UpdateTriggerDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateTriggerDto
     */
    projectId?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateTriggerDto
     */
    place?: string;
    /**
     * 
     * @type {string}
     * @memberof UpdateTriggerDto
     */
    placeName?: string;
    /**
     * 
     * @type {boolean}
     * @memberof UpdateTriggerDto
     */
    enabled?: boolean;
}
/**
 * 
 * @export
 * @interface UpdateUserItemDto
 */
export interface UpdateUserItemDto {
    /**
     * 
     * @type {string}
     * @memberof UpdateUserItemDto
     */
    text?: string;
    /**
     * True ticks it off; false opens it again
     * @type {boolean}
     * @memberof UpdateUserItemDto
     */
    done?: boolean;
}
/**
 * 
 * @export
 * @interface UploadChatFileDto
 */
export interface UploadChatFileDto {
    /**
     * The file’s own name, which is what the agent sees in the path
     * @type {string}
     * @memberof UploadChatFileDto
     */
    name: string;
    /**
     * The file’s bytes, base64-encoded
     * @type {string}
     * @memberof UploadChatFileDto
     */
    data: string;
    /**
     * What the file goes along with: given again for the same, it is kept once, under one path
     * @type {string}
     * @memberof UploadChatFileDto
     */
    once?: string;
}
/**
 * 
 * @export
 * @interface UploadTaskFileDto
 */
export interface UploadTaskFileDto {
    /**
     * The file’s own name, which is what the card lists
     * @type {string}
     * @memberof UploadTaskFileDto
     */
    name: string;
    /**
     * The file’s bytes, base64-encoded
     * @type {string}
     * @memberof UploadTaskFileDto
     */
    data: string;
}
/**
 * 
 * @export
 * @interface UploadTeamAvatarDto
 */
export interface UploadTeamAvatarDto {
    /**
     * The picture’s bytes, base64-encoded
     * @type {string}
     * @memberof UploadTeamAvatarDto
     */
    data: string;
    /**
     * The id of the proposed picture this one was cropped from, which approving its card saves in its place
     * @type {string}
     * @memberof UploadTeamAvatarDto
     */
    cropOf?: string;
}
/**
 * 
 * @export
 * @interface UsageBucket
 */
export interface UsageBucket {
    /**
     * calendar day, YYYY-MM-DD, in local time
     * @type {string}
     * @memberof UsageBucket
     */
    date: string;
    /**
     * 
     * @type {ChatTotals}
     * @memberof UsageBucket
     */
    totals: ChatTotals;
    /**
     * what the threads did that day — see ActivityTotals
     * @type {ActivityTotals}
     * @memberof UsageBucket
     */
    activity: ActivityTotals;
}
/**
 * 
 * @export
 * @interface UsageGroup
 */
export interface UsageGroup {
    /**
     * 
     * @type {string}
     * @memberof UsageGroup
     */
    key: string | null;
    /**
     * 
     * @type {ChatTotals}
     * @memberof UsageGroup
     */
    totals: ChatTotals;
    /**
     * 
     * @type {string}
     * @memberof UsageGroup
     */
    title?: string | null;
    /**
     * a thread that no longer exists — its spend outlives it
     * @type {boolean}
     * @memberof UsageGroup
     */
    deleted?: boolean;
    /**
     * 
     * @type {ModelPrice}
     * @memberof UsageGroup
     */
    price?: ModelPrice | null;
}
/**
 * 
 * @export
 * @interface UsageStatsDto
 */
export interface UsageStatsDto {
    /**
     * ISO-8601, inclusive
     * @type {string}
     * @memberof UsageStatsDto
     */
    from: string;
    /**
     * ISO-8601, exclusive
     * @type {string}
     * @memberof UsageStatsDto
     */
    to: string;
    /**
     * 
     * @type {ChatTotals}
     * @memberof UsageStatsDto
     */
    totals: ChatTotals;
    /**
     * what the threads did over the period — the same figures the days sum to
     * @type {ActivityTotals}
     * @memberof UsageStatsDto
     */
    activity: ActivityTotals;
    /**
     * every day in the range, including days with no activity
     * @type {Array<UsageBucket>}
     * @memberof UsageStatsDto
     */
    days: Array<UsageBucket>;
    /**
     * 
     * @type {Array<UsageGroup>}
     * @memberof UsageStatsDto
     */
    byAgent: Array<UsageGroup>;
    /**
     * 
     * @type {Array<UsageGroup>}
     * @memberof UsageStatsDto
     */
    byModel: Array<UsageGroup>;
    /**
     * per project folder; a git worktree is filed under its repository
     * @type {Array<UsageGroup>}
     * @memberof UsageStatsDto
     */
    byProject: Array<UsageGroup>;
    /**
     * per thread (run), keyed by run id — chats and team runs
     * @type {Array<UsageGroup>}
     * @memberof UsageStatsDto
     */
    byThread: Array<UsageGroup>;
    /**
     * per team, keyed by slug; a thread with no team is in no row, so a chat is never pooled into one
     * @type {Array<UsageGroup>}
     * @memberof UsageStatsDto
     */
    byTeam: Array<UsageGroup>;
    /**
     * spend the app made for itself, keyed by purpose: `lessons` is the hidden lessons reflections, `cache_warmup` the prompt-cache warm-ups of waiting team leads, `suggested_reply` the drafts of the user's next message, `thread_title` the naming of threads, `memory_question` the questions about memory entries, `plugin` the agent steps of plugins; the user's own work is in no row
     * @type {Array<UsageGroup>}
     * @memberof UsageStatsDto
     */
    byPurpose: Array<UsageGroup>;
    /**
     * the rows of `byPurpose` added up, the prompt-cache warm-ups left out: what Geniro asked the agents for on its own
     * @type {ChatTotals}
     * @memberof UsageStatsDto
     */
    ownRequests: ChatTotals;
    /**
     * the threads started in the period: goals, outcomes, and every tool and MCP server called in it
     * @type {ThreadMetrics}
     * @memberof UsageStatsDto
     */
    metrics: ThreadMetrics;
}
/**
 * 
 * @export
 * @interface UserFlag
 */
export interface UserFlag {
    /**
     * What the agent said the user is needed for
     * @type {string}
     * @memberof UserFlag
     */
    message: string;
    /**
     * The user_flag row that raised it
     * @type {number}
     * @memberof UserFlag
     */
    seq: number;
    /**
     * When it was raised
     * @type {string}
     * @memberof UserFlag
     */
    at: string;
    /**
     * 
     * @type {string}
     * @memberof UserFlag
     */
    memberId: string | null;
    /**
     * 
     * @type {AskAction}
     * @memberof UserFlag
     */
    action: AskAction | null;
}


/**
 * 
 * @export
 * @interface UserItem
 */
export interface UserItem {
    /**
     * 
     * @type {string}
     * @memberof UserItem
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof UserItem
     */
    text: string;
    /**
     * 
     * @type {UserItemAction}
     * @memberof UserItem
     */
    action: UserItemAction | null;
    /**
     * 
     * @type {string}
     * @memberof UserItem
     */
    runId: string | null;
    /**
     * 
     * @type {string}
     * @memberof UserItem
     */
    projectId: string | null;
    /**
     * 
     * @type {string}
     * @memberof UserItem
     */
    prUrl: string | null;
    /**
     * 
     * @type {UserItemAuthor}
     * @memberof UserItem
     */
    createdBy: UserItemAuthor;
    /**
     * 
     * @type {string}
     * @memberof UserItem
     */
    createdAt: string;
    /**
     * 
     * @type {string}
     * @memberof UserItem
     */
    doneAt: string | null;
}



/**
 * 
 * @export
 */
export const UserItemAction = {
    Check: 'check',
    Merge: 'merge'
} as const;
export type UserItemAction = typeof UserItemAction[keyof typeof UserItemAction];


/**
 * 
 * @export
 */
export const UserItemAuthor = {
    User: 'user',
    Manager: 'manager'
} as const;
export type UserItemAuthor = typeof UserItemAuthor[keyof typeof UserItemAuthor];

/**
 * 
 * @export
 * @interface UserItemsDto
 */
export interface UserItemsDto {
    /**
     * The open items, oldest first
     * @type {Array<UserItem>}
     * @memberof UserItemsDto
     */
    items: Array<UserItem>;
}
/**
 * 
 * @export
 * @interface VersionChanges
 */
export interface VersionChanges {
    /**
     * lines the diff adds
     * @type {number}
     * @memberof VersionChanges
     */
    added: number;
    /**
     * lines the diff removes
     * @type {number}
     * @memberof VersionChanges
     */
    removed: number;
    /**
     * unified diff of the two graphs' YAML; empty when they match
     * @type {string}
     * @memberof VersionChanges
     */
    diff: string;
    /**
     * the same change in words: each member, instruction block and stage that moved, with its quoted old and new values
     * @type {VersionTeamDiff}
     * @memberof VersionChanges
     */
    teamDiff: VersionTeamDiff;
}
/**
 * 
 * @export
 * @interface VersionFigures
 */
export interface VersionFigures {
    /**
     * 
     * @type {number}
     * @memberof VersionFigures
     */
    runs: number;
    /**
     * 
     * @type {number}
     * @memberof VersionFigures
     */
    costUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof VersionFigures
     */
    avgCostUsd: number | null;
    /**
     * 
     * @type {number}
     * @memberof VersionFigures
     */
    estimatedCostUsd: number | null;
}
/**
 * 
 * @export
 * @interface VersionTeamDiff
 */
export interface VersionTeamDiff {
    /**
     * 
     * @type {boolean}
     * @memberof VersionTeamDiff
     */
    identical: boolean;
    /**
     * team-level fields, and the order of members, blocks or stages that moved
     * @type {Array<VersionTeamDiffTeamFieldsInner>}
     * @memberof VersionTeamDiff
     */
    teamFields: Array<VersionTeamDiffTeamFieldsInner>;
    /**
     * ids of members the version added
     * @type {Array<string>}
     * @memberof VersionTeamDiff
     */
    addedMembers: Array<string>;
    /**
     * 
     * @type {Array<VersionTeamDiffRemovedMembersInner>}
     * @memberof VersionTeamDiff
     */
    removedMembers: Array<VersionTeamDiffRemovedMembersInner>;
    /**
     * 
     * @type {Array<VersionTeamDiffRemovedMembersInner>}
     * @memberof VersionTeamDiff
     */
    changedMembers: Array<VersionTeamDiffRemovedMembersInner>;
    /**
     * 
     * @type {Array<string>}
     * @memberof VersionTeamDiff
     */
    addedBlocks: Array<string>;
    /**
     * 
     * @type {Array<VersionTeamDiffRemovedMembersInner>}
     * @memberof VersionTeamDiff
     */
    removedBlocks: Array<VersionTeamDiffRemovedMembersInner>;
    /**
     * 
     * @type {Array<VersionTeamDiffRemovedMembersInner>}
     * @memberof VersionTeamDiff
     */
    changedBlocks: Array<VersionTeamDiffRemovedMembersInner>;
    /**
     * 
     * @type {Array<string>}
     * @memberof VersionTeamDiff
     */
    addedStages: Array<string>;
    /**
     * 
     * @type {Array<VersionTeamDiffRemovedMembersInner>}
     * @memberof VersionTeamDiff
     */
    removedStages: Array<VersionTeamDiffRemovedMembersInner>;
    /**
     * 
     * @type {Array<VersionTeamDiffRemovedMembersInner>}
     * @memberof VersionTeamDiff
     */
    changedStages: Array<VersionTeamDiffRemovedMembersInner>;
}
/**
 * 
 * @export
 * @interface VersionTeamDiffRemovedMembersInner
 */
export interface VersionTeamDiffRemovedMembersInner {
    /**
     * 
     * @type {string}
     * @memberof VersionTeamDiffRemovedMembersInner
     */
    id: string;
    /**
     * 
     * @type {Array<VersionTeamDiffTeamFieldsInner>}
     * @memberof VersionTeamDiffRemovedMembersInner
     */
    fields: Array<VersionTeamDiffTeamFieldsInner>;
}
/**
 * 
 * @export
 * @interface VersionTeamDiffTeamFieldsInner
 */
export interface VersionTeamDiffTeamFieldsInner {
    /**
     * 
     * @type {string}
     * @memberof VersionTeamDiffTeamFieldsInner
     */
    field: string;
    /**
     * the old value as JSON, or "(unset)"
     * @type {string}
     * @memberof VersionTeamDiffTeamFieldsInner
     */
    before: string;
    /**
     * the new value as JSON, or "(unset)"
     * @type {string}
     * @memberof VersionTeamDiffTeamFieldsInner
     */
    after: string;
}
/**
 * 
 * @export
 * @interface WaitingMessageDto
 */
export interface WaitingMessageDto {
    /**
     * 
     * @type {string}
     * @memberof WaitingMessageDto
     */
    id: string;
    /**
     * 
     * @type {string}
     * @memberof WaitingMessageDto
     */
    fromRunId: string;
    /**
     * 
     * @type {string}
     * @memberof WaitingMessageDto
     */
    fromTitle: string;
    /**
     * 
     * @type {string}
     * @memberof WaitingMessageDto
     */
    fromMember: string | null;
    /**
     * 
     * @type {string}
     * @memberof WaitingMessageDto
     */
    text: string;
    /**
     * 
     * @type {string}
     * @memberof WaitingMessageDto
     */
    reason: WaitingMessageDtoReasonEnum | null;
    /**
     * 
     * @type {string}
     * @memberof WaitingMessageDto
     */
    createdAt: string;
}


/**
 * @export
 */
export const WaitingMessageDtoReasonEnum = {
    RunningTurn: 'running_turn',
    Stopped: 'stopped',
    Failed: 'failed',
    NotStarted: 'not_started',
    Question: 'question',
    SenderOptedOut: 'sender_opted_out',
    ColdAndLarge: 'cold_and_large',
    WakeLimit: 'wake_limit'
} as const;
export type WaitingMessageDtoReasonEnum = typeof WaitingMessageDtoReasonEnum[keyof typeof WaitingMessageDtoReasonEnum];

/**
 * 
 * @export
 * @interface WorkingThread
 */
export interface WorkingThread {
    /**
     * 
     * @type {string}
     * @memberof WorkingThread
     */
    runId: string;
    /**
     * 
     * @type {string}
     * @memberof WorkingThread
     */
    title: string | null;
    /**
     * 
     * @type {string}
     * @memberof WorkingThread
     */
    taskIdentifier: string | null;
}
/**
 * 
 * @export
 * @interface WriteMcpConfigDto
 */
export interface WriteMcpConfigDto {
    /**
     * 
     * @type {AgentKind}
     * @memberof WriteMcpConfigDto
     */
    agent: AgentKind;
    /**
     * 
     * @type {string}
     * @memberof WriteMcpConfigDto
     */
    configDir?: string;
    /**
     * 
     * @type {{ [key: string]: { [key: string]: any; }; }}
     * @memberof WriteMcpConfigDto
     */
    servers: { [key: string]: { [key: string]: any; }; };
    /**
     * 
     * @type {string}
     * @memberof WriteMcpConfigDto
     */
    version: string | null;
}


