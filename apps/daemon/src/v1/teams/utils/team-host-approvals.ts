import { isHostAboutCallsCall } from '../../agents/utils/host-agent-calls';
import { isHostArtifactAnswersCall } from '../../agents/utils/host-artifact';
import { isHostBrowserCall } from '../../agents/utils/host-browser';
import { isHostEpicCall } from '../../agents/utils/host-epic';
import { isHostExecuteCall } from '../../agents/utils/host-execute';
import { isHostFlagIssueCall } from '../../agents/utils/host-flag-issue';
import { isHostKnowledgeCall } from '../../agents/utils/host-knowledge';
import { isHostMcpServersCall } from '../../agents/utils/host-mcp-servers';
import { isHostMemoryCall } from '../../agents/utils/host-memory';
import { isHostMilestoneCall } from '../../agents/utils/host-milestone';
import { isHostNotifyCall } from '../../agents/utils/host-notify';
import { isHostPostReplyCall } from '../../agents/utils/host-post-reply';
import { isHostProjectInstructionsCall } from '../../agents/utils/host-project-instructions';
import { isHostQuestionCall } from '../../agents/utils/host-question';
import { isHostResourceCall } from '../../agents/utils/host-resource-card';
import { isHostAnswerReviewCommentCall } from '../../agents/utils/host-review-comments';
import { isHostRunRecordCall } from '../../agents/utils/host-run-records';
import { isHostScheduleCall } from '../../agents/utils/host-schedules';
import { isHostTaskLinkCall } from '../../agents/utils/host-task-link';
import { isHostTeamProposalCall } from '../../agents/utils/host-teams';

/**
 * The geniro tools a team member calls at every approval level, as a chat
 * does: the shared memory and the knowledge store, whose limits live in their
 * services (`isHostMemoryCall`, `isHostKnowledgeCall`); reading back the run's
 * own page answers (`isHostArtifactAnswersCall`); a step, which writes only
 * its own row (`isHostMilestoneCall`); the run's own outcome, goals and team
 * notes (`isHostRunRecordCall`); the lead's `notify_user`, which writes
 * only its own flag row (`isHostNotifyCall`); the lead's `propose_team`,
 * `save_project_instructions`, `propose_schedule` and resource tools, whose
 * own card is the gate, and its `list_schedules`; an answer where the user
 * asked, which its last message reaches as well (`isHostPostReplyCall`);
 * reading Geniro's MCP list and checking an approved server
 * (`isHostMcpServersCall`); linking a card to a thread or unlinking it, called
 * only on the user's words (`isHostTaskLinkCall`); and `execute`, whose every
 * call is held to this rule on its own; and what reads the saved agents or acts
 * on a call the user already allowed (`isHostAboutCallsCall`).
 */
export function teamApprovesHostTool(
  serverName: string,
  toolName: string,
): boolean {
  return (
    isHostAboutCallsCall(serverName, toolName) ||
    isHostMemoryCall(serverName, toolName) ||
    isHostFlagIssueCall(serverName, toolName) ||
    isHostQuestionCall(serverName, toolName) ||
    isHostPostReplyCall(serverName, toolName) ||
    isHostKnowledgeCall(serverName, toolName) ||
    isHostArtifactAnswersCall(serverName, toolName) ||
    isHostAnswerReviewCommentCall(serverName, toolName) ||
    isHostBrowserCall(serverName, toolName) ||
    isHostMilestoneCall(serverName, toolName) ||
    isHostRunRecordCall(serverName, toolName) ||
    isHostNotifyCall(serverName, toolName) ||
    isHostTeamProposalCall(serverName, toolName) ||
    isHostScheduleCall(serverName, toolName) ||
    isHostProjectInstructionsCall(serverName, toolName) ||
    isHostResourceCall(serverName, toolName) ||
    isHostMcpServersCall(serverName, toolName) ||
    isHostTaskLinkCall(serverName, toolName) ||
    isHostEpicCall(serverName, toolName) ||
    isHostExecuteCall(serverName, toolName)
  );
}
