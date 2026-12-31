import {
  HOST_ARTIFACT_TOOL,
  type HostArtifact,
} from '../../../agents/chat.types';
import type { ArtifactBroker } from '../../../agents/services/artifact.broker';
import type { ArtifactPreviewService } from '../../../agents/services/artifact-preview.service';
import type { AttachmentStoreService } from '../../../agents/services/attachment-store.service';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type { ShareService } from '../../../shares/services/share.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import type { AsksHome } from '../home-gate';
import { showArtifactInstructions } from './show-artifact.instructions';
import {
  artifactPreviewResultText,
  hostArtifactResultText,
  readHostArtifact,
  readPreviewRequested,
  readShareRequested,
} from './show-artifact.reader';
import { showArtifactSchema } from './show-artifact.schema';

/** `show_artifact` — publish a page the agent wrote, revisable in place. */
export class ShowArtifactTool extends BaseMcpTool {
  readonly name = HOST_ARTIFACT_TOOL;

  constructor(
    private readonly artifacts: ArtifactBroker,
    private readonly shares: ShareService,
    private readonly previews: ArtifactPreviewService,
    private readonly attachments: AttachmentStoreService,
    private readonly home?: AsksHome,
  ) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.artifacts.canPublish(runId, memberId);
  }

  protected instructions({ runId }: McpListContext): string {
    return showArtifactInstructions(
      this.artifacts.inTeamRun(runId),
      this.shares.agentsMayShare(runId),
      this.home?.isAway(runId) === true,
    );
  }

  protected inputSchema({ runId }: McpListContext): Record<string, unknown> {
    return showArtifactSchema(this.shares.agentsMayShare(runId));
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId, caller, conversationId } = context;
    const read = readHostArtifact(args);
    if (!read.ok) {
      return this.invalidArgs(read.reason);
    }
    const { artifact } = read;
    if (readPreviewRequested(args)) {
      return this.preview(artifact, context);
    }
    const outcome = await this.artifacts.publish(
      runId,
      memberId,
      artifact,
      caller,
      rowOriginOf(context),
    );
    // Shared only AFTER the page is published, and a failed share never
    // fails the publish: the page is on the user's screen either way, and
    // the receipt says why there is no link. The share service re-checks the
    // user's switch itself, because a kept CLI may still hold a description
    // listed while it was on.
    const share =
      outcome.status === 'published' && readShareRequested(args)
        ? await this.shares.shareForAgent(
            {
              runId,
              artifactId: outcome.artifactId,
              title: outcome.title,
              // Woken with the link if the share has to wait for the user
              // to sign in.
              asker: {
                runId,
                memberId,
                conversationId,
                caller,
                target: this.artifacts.inTeamRun(runId) ? 'team' : 'chat',
              },
            },
            context.remote,
          )
        : null;
    // A page the store refuses is the agent's own input refused, an error it
    // fixes by editing the page; a missing channel and a failure inside geniro
    // stay outcomes, the latter carrying its mark.
    return this.answerTo(
      outcome,
      hostArtifactResultText(outcome, share),
      outcome.status === 'rejected' && outcome.failure === undefined,
    );
  }

  /**
   * The page drawn as a reader would see it and handed back as pictures, one per
   * theme, with the texts that read badly; nothing is published or written but
   * the pictures, saved as the run's attachments.
   */
  private async preview(
    artifact: HostArtifact,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId, gone } = context;
    let given: AbortSignal | undefined;
    const outcome = await context.whileCancellable((cancel) => {
      given = gone === undefined ? cancel : AbortSignal.any([cancel, gone]);
      return this.previews.preview(runId, memberId, artifact, given);
    });
    if (given?.aborted) {
      return this.text(
        'The preview was cancelled: nothing was published and no picture was saved.',
      );
    }
    if (outcome.status !== 'previewed') {
      return this.answerTo(
        outcome,
        artifactPreviewResultText(outcome, []),
        (outcome.status === 'rejected' && outcome.failure === undefined) ||
          outcome.failure === 'timeout',
      );
    }
    let saved: string[];
    try {
      saved = outcome.shots.map((shot) =>
        this.attachments.saveDownloaded(
          runId,
          'image/png',
          Buffer.from(shot.png, 'base64'),
        ),
      );
    } catch (error) {
      return this.failedInGeniro(
        `The preview pictures could not be saved: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return this.withImages(
      this.text(artifactPreviewResultText(outcome, saved)),
      outcome.shots.map((shot) => ({ data: shot.png, mimeType: 'image/png' })),
    );
  }
}
