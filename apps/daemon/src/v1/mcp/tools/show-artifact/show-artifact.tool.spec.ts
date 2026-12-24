import { describe, expect, it, vi } from 'vitest';

import type { ArtifactBroker } from '../../../agents/services/artifact.broker';
import type { ArtifactPreviewService } from '../../../agents/services/artifact-preview.service';
import type { AttachmentStoreService } from '../../../agents/services/attachment-store.service';
import type { ShareService } from '../../../shares/services/share.service';
import { CALL } from '../__tests__/knowledge-tool-fixtures';
import { ShowArtifactTool } from './show-artifact.tool';

const SHOT = {
  theme: 'light' as const,
  png: 'cG5n',
  height: 320,
  clipped: false,
  findings: [],
  more: 0,
  unscored: { count: 0, examples: [] },
};

describe('ShowArtifactTool preview', () => {
  it('ends the drawing and saves no picture when the call’s connection drops while the window draws', async () => {
    const gone = new AbortController();
    let given: AbortSignal | undefined;
    const preview = vi.fn(
      (
        _runId: string,
        _member: string,
        _artifact: unknown,
        signal?: AbortSignal,
      ) => {
        given = signal;
        gone.abort();
        return Promise.resolve({
          status: 'previewed' as const,
          page: { artifactId: null, title: 'T', kind: null, markup: null },
          shots: [SHOT],
        });
      },
    );
    const saveDownloaded = vi.fn();
    const tool = new ShowArtifactTool(
      {} as ArtifactBroker,
      {} as ShareService,
      { preview } as unknown as ArtifactPreviewService,
      { saveDownloaded } as unknown as AttachmentStoreService,
    );

    const result = await tool.call(
      'show_artifact',
      { title: 'T', html: '<p>x</p>', preview: true },
      { ...CALL, gone: gone.signal },
    );

    expect(given?.aborted).toBe(true);
    expect(saveDownloaded).not.toHaveBeenCalled();
    expect(result.content[0]).not.toHaveProperty('data');
    expect(result.images).toBeUndefined();
  });
});
