import { useMemo } from 'react';

import { ArtifactShareContext } from './artifact-share';
import { LocalFileReaderContext } from './local-file-reader';
import {
  KnownImageContext,
  LocalImageLoaderContext,
} from './local-image-loader';
import {
  ArtifactAnswersContext,
  ArtifactUrlContext,
} from './published-artifact';
import type { ThreadContextReader } from './thread-question-context';

/**
 * Binds a page's URL, its pictures, its files and its answers to the THREAD's
 * run — the run a question asks from, not the run the card is drawn in, whose
 * pictures already read are kept by path and so are left out too. Share is off: a page
 * shown on a question card is not shared from it.
 */
export function ThreadRunBindings({
  reader,
  threadRunId,
  children,
}: {
  reader: ThreadContextReader;
  threadRunId: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const artifactUrl = useMemo(
    () => reader.artifactUrl(threadRunId),
    [reader, threadRunId],
  );
  const loadImage = useMemo(
    () => reader.loadImage(threadRunId),
    [reader, threadRunId],
  );
  const readFile = useMemo(
    () => reader.readFile(threadRunId),
    [reader, threadRunId],
  );
  const answers = useMemo(
    () => reader.answers(threadRunId),
    [reader, threadRunId],
  );
  return (
    <LocalImageLoaderContext.Provider value={loadImage}>
      <KnownImageContext.Provider value={null}>
        <LocalFileReaderContext.Provider value={readFile}>
          <ArtifactUrlContext.Provider value={artifactUrl}>
            <ArtifactShareContext.Provider value={null}>
              <ArtifactAnswersContext.Provider value={answers}>
                {children}
              </ArtifactAnswersContext.Provider>
            </ArtifactShareContext.Provider>
          </ArtifactUrlContext.Provider>
        </LocalFileReaderContext.Provider>
      </KnownImageContext.Provider>
    </LocalImageLoaderContext.Provider>
  );
}
