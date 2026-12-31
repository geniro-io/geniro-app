import { Download } from 'lucide-react';
import { useContext, useRef, useState } from 'react';

import { downloadInBrowser } from '../browser-download';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { isRemoteRuntime } from '../remote/remote-session';
import { type StripFailure, stripFailureOf } from '../strip-failure';
import { artifactFileName, buildArtifactFile } from './artifact-export';
import {
  ArtifactUrlContext,
  type PublishedArtifact,
} from './published-artifact';

/** The control a save was started from: the Save button, or a failed save's Try again. */
export type ArtifactSaveOrigin = 'save' | 'retry';

export interface ArtifactSaver {
  /** False where no page URL can be built. */
  canSave: boolean;
  save: (artifact: PublishedArtifact, from?: ArtifactSaveOrigin) => void;
  /** The control whose save is in flight — the document being fetched or the panel open — or null. */
  savingFrom: ArtifactSaveOrigin | null;
  /** The last failure in words, or null; it stays on screen until the next save answers. A CANCEL is not one. */
  failure: StripFailure | null;
  /** Puts the failure away. */
  dismiss: () => void;
}

/**
 * Saving one published page as a file the user can send somebody.
 *
 * A hook rather than a component, because a card draws the control TWICE — in
 * the transcript heading and again in the full-screen dialog's title slot —
 * and both presses are the same act on the same document. Two components each
 * owning their own state would give one card two independent "saving…" flags
 * and two places for a failure to be reported.
 *
 * A CANCELLED save panel leaves no trace: `saved: false` is the commonest
 * outcome of opening one, and it earns silence rather than an error line (see
 * `FileSaveResult`). Only a document that could not be read, or a write that
 * genuinely failed, reaches {@link ArtifactSaver.failure}.
 */
export function useArtifactSaver(): ArtifactSaver {
  const urlFor = useContext(ArtifactUrlContext);
  const canSave = urlFor !== null;
  const [savingFrom, setSavingFrom] = useState<ArtifactSaveOrigin | null>(null);
  const [failure, setFailure] = useState<StripFailure | null>(null);
  const saving = useRef(false);

  const save = useLatestCallback(
    (artifact: PublishedArtifact, from: ArtifactSaveOrigin = 'save') => {
      if (urlFor === null || saving.current) {
        return;
      }
      saving.current = true;
      setSavingFrom(from);
      // The RAW reading: what the agent wrote, without this app's frame
      // wrapper — see `artifact-export.ts`.
      void buildArtifactFile(urlFor(artifact, { raw: true }))
        .then(async (html) => {
          if (isRemoteRuntime()) {
            downloadInBrowser(
              `${artifactFileName(artifact)}.html`,
              html,
              'text/html',
            );
          } else {
            await window.geniro.saveArtifact({
              suggestedName: artifactFileName(artifact),
              html,
            });
          }
          setFailure(null);
        })
        .catch((err: unknown) => {
          setFailure(
            stripFailureOf(err, {
              action: isRemoteRuntime()
                ? 'download the artifact'
                : 'save the artifact',
            }),
          );
        })
        .finally(() => {
          saving.current = false;
          setSavingFrom(null);
        });
    },
    [urlFor],
  );

  const dismiss = useLatestCallback(() => setFailure(null), []);

  return { canSave, save, savingFrom, failure, dismiss };
}

/**
 * The control itself — an icon button, drawn wherever a page can be reached.
 *
 * It renders NOTHING where {@link ArtifactSaver.canSave} is false: a press there
 * would have no page to fetch. A paired browser downloads the file itself.
 */
export function ArtifactSaveButton({
  artifact,
  saver,
  className,
}: {
  artifact: PublishedArtifact;
  saver: ArtifactSaver;
  className?: string;
}): React.JSX.Element | null {
  if (!saver.canSave) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      busy={saver.savingFrom === 'save'}
      disabled={saver.savingFrom === 'retry'}
      className={cn(
        'shrink-0 text-muted-foreground',
        className ?? 'max-sm:size-touch',
      )}
      aria-label={`Save ${artifact.title} as an HTML file`}
      onClick={() => saver.save(artifact)}>
      <Download className="size-3" />
    </Button>
  );
}
