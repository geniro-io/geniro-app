import { useContext, useEffect, useRef, useState } from 'react';

import type { CommitEntry, PullRequestRef } from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { useWhenBack } from '../components/use-retried-read';
import { describeMainError } from '../daemon-api';
import { type FolderHost, FolderHostContext } from '../folder-host';
import { RemoteChannelDeniedError } from '../remote/install-remote-bridge';

export type CommitSource =
  | { kind: 'folder'; runId: string; folder: string; baseSha: string }
  | { kind: 'pull-request'; ref: PullRequestRef };

export interface CommitReading {
  commits: readonly CommitEntry[] | null;
  truncated: boolean;
  total?: number;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

interface Answer {
  commits: readonly CommitEntry[];
  truncated: boolean;
  total?: number;
  unavailableReason: string | null;
}

interface Held {
  key: string;
  commits: readonly CommitEntry[] | null;
  truncated: boolean;
  total?: number;
  error: string | null;
  loading: boolean;
}

const NO_HOST_ANSWER = 'The host gave no answer.';
const NOT_THIS_CHATS = 'This folder is no longer one of the chat’s.';

function sourceKey(source: CommitSource): string {
  return source.kind === 'folder'
    ? `folder\0${source.runId}\0${source.folder}\0${source.baseSha}`
    : `pull-request\0${source.ref.url}`;
}

function ask(source: CommitSource, host: FolderHost): Promise<Answer> {
  if (source.kind === 'folder') {
    return host.listCommits(source.folder, source.baseSha, source.runId);
  }
  return window.geniro.getPullRequestCommits([source.ref]).then(
    ([answer]) =>
      answer ?? {
        commits: [],
        truncated: false,
        unavailableReason: NO_HOST_ANSWER,
      },
  );
}

export function useCommitReading(
  source: CommitSource,
  enabled: boolean,
  reloadKey = 0,
): CommitReading {
  const host = useContext(FolderHostContext);
  const key = sourceKey(source);
  const [held, setHeld] = useState<Held>({
    key,
    commits: null,
    truncated: false,
    error: null,
    loading: false,
  });
  const issued = useRef(0);
  const unread = useRef(false);

  const read = useLatestCallback((): void => {
    const mine = (issued.current += 1);
    unread.current = true;
    setHeld((was) => ({
      ...(was.key === key
        ? was
        : { key, commits: null, truncated: false, error: null }),
      loading: true,
    }));
    ask(source, host).then(
      (answer) => {
        if (issued.current !== mine) {
          return;
        }
        unread.current = false;
        setHeld((was) =>
          answer.unavailableReason === null
            ? {
                key,
                commits: answer.commits,
                truncated: answer.truncated,
                total: answer.total,
                error: null,
                loading: false,
              }
            : { ...was, error: answer.unavailableReason, loading: false },
        );
      },
      (error: unknown) => {
        if (issued.current === mine) {
          setHeld((was) => ({
            ...was,
            error:
              error instanceof RemoteChannelDeniedError
                ? NOT_THIS_CHATS
                : describeMainError(error),
            loading: false,
          }));
        }
      },
    );
  }, [key]);

  useEffect(() => {
    if (enabled) {
      read();
    }
  }, [enabled, read, reloadKey]);
  useWhenBack(() => enabled && unread.current, read);

  const current = held.key === key;
  return {
    commits: current ? held.commits : null,
    truncated: current && held.truncated,
    total: current ? held.total : undefined,
    error: current ? held.error : null,
    loading: current && held.loading,
    reload: read,
  };
}
