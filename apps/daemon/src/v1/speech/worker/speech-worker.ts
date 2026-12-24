import type { ResidentWorkerMessage } from '../../../utils/resident-worker';
import type { SpeechProgress, SpeechWorkerRequest } from '../speech.types';
import { Transcriber } from './transcriber';

/**
 * The speech child: holds Whisper and the speech detector, and answers the
 * daemon over the IPC channel. Nothing here may run in the daemon process: a
 * native crash ends only this one. It never prints what it heard.
 */
class SpeechWorker {
  private loading: Promise<Transcriber> | null = null;
  private loadedDir: string | null = null;
  private current: AbortController | null = null;

  async handle(
    request: SpeechWorkerRequest,
    onProgress: (progress: SpeechProgress) => void,
  ): Promise<unknown> {
    switch (request.op) {
      case 'load':
        (await this.transcriber(request.modelDir)).newRecording();
        return null;
      case 'cancel':
        this.current?.abort();
        return null;
      case 'transcribe':
      case 'partial': {
        const controller = new AbortController();
        this.current = controller;
        try {
          const transcriber = await this.transcriber(request.modelDir);
          controller.signal.throwIfAborted();
          return await transcriber[request.op](
            request.pcm,
            request.language,
            request.words,
            controller.signal,
            onProgress,
          );
        } finally {
          if (this.current === controller) {
            this.current = null;
          }
        }
      }
    }
  }

  private async transcriber(modelDir: string): Promise<Transcriber> {
    if (this.loading !== null && this.loadedDir === modelDir) {
      return this.loading;
    }
    const previous = this.loading;
    this.loadedDir = modelDir;
    this.loading = (async () => {
      (await previous?.catch(() => null))?.dispose();
      return Transcriber.load(modelDir);
    })();
    this.loading.catch(() => {
      this.loading = null;
    });
    return this.loading;
  }
}

function main(): void {
  if (!process.send) {
    process.stderr.write(
      'the speech worker runs only as a child with an IPC channel\n',
    );
    process.exit(1);
  }
  const reply = (message: ResidentWorkerMessage): void => {
    process.send?.(message);
  };
  const worker = new SpeechWorker();
  process.on('message', (message: SpeechWorkerRequest & { id: number }) => {
    const { id, ...request } = message;
    const onProgress = (progress: SpeechProgress): void =>
      reply({ id, progress });
    worker.handle(request, onProgress).then(
      (result) => reply({ id, ok: true, result }),
      (err: unknown) =>
        reply({
          id,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
    );
  });
  process.on('disconnect', () => process.exit(0));
}

main();
