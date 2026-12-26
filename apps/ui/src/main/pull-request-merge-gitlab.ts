import { mergeOfferOf } from '../shared/pull-request-offer';
import type { PullRequestRef } from '../shared/pull-request-ref';
import { objectOf } from './pull-request-fields';
import { parseJson } from './pull-request-files';
import { apiPath } from './pull-request-gitlab-checks';
import {
  checksSentence,
  heldReading,
  type MergeAnswer,
  type MergeReading,
  noAnswer,
  refusedCommand,
  signedOut,
} from './pull-request-merge-reading';
import type { CliResult, ProviderContext } from './pull-requests';
import {
  type FieldSet,
  forgetProjectMerge,
  GITLAB_PROVIDER,
  projectMergeOf,
  readHost,
} from './pull-requests-gitlab';

const MERGE_FIELDS: FieldSet = {
  selection:
    'squashOnMerge squashReadOnly approvedBy { nodes { username } } headPipeline { jobs(statuses: [FAILED], retried: false, first: 20) { nodes { name } } }',
  complexity: 7,
  fields: ['squashOnMerge', 'squashReadOnly', 'approvedBy', 'name'],
};

function failedJobsOf(pipeline: unknown): string[] {
  const jobs = objectOf(objectOf(pipeline)?.jobs)?.nodes;
  return (Array.isArray(jobs) ? jobs : []).flatMap((job) => {
    const name = objectOf(job)?.name;
    return typeof name === 'string' ? [name] : [];
  });
}

function usernamesOf(connection: unknown): string[] {
  const nodes = objectOf(connection)?.nodes;
  return (Array.isArray(nodes) ? nodes : []).flatMap((node) => {
    const name = objectOf(node)?.username;
    return typeof name === 'string' ? [name] : [];
  });
}

/** The project's path as this server's API knows it, or why it cannot be asked. */
export async function gitlabPathOf(
  ref: PullRequestRef,
  run: ProviderContext['run'],
): Promise<{ path: string } | MergeReading> {
  const login = await GITLAB_PROVIDER.followLogin?.(ref.host, { run });
  if (login === undefined || !('subfolder' in login)) {
    return login?.failure === 'host' ? noAnswer('gitlab') : signedOut('glab');
  }
  return { path: apiPath(ref.path, login.subfolder) };
}

export async function readGitlabMerge(
  ref: PullRequestRef,
  run: ProviderContext['run'],
  now: number,
): Promise<MergeReading> {
  const target = await gitlabPathOf(ref, run);
  if (!('path' in target)) {
    return target;
  }
  const { path } = target;
  forgetProjectMerge(ref.host, path);
  const [row] = await readHost(
    ref.host,
    [{ path, number: ref.number }],
    { run },
    [MERGE_FIELDS],
  );
  const info = row?.answer.pullRequest ?? null;
  const entry = row?.entry ?? null;
  if (info === null || entry === null) {
    return row?.answer.access?.reason === 'no-access'
      ? {
          state: 'unread',
          reason: 'no-access',
          why: 'your account can’t see this project on GitLab',
        }
      : noAnswer('gitlab');
  }
  if (entry.state === 'locked') {
    return { state: 'merging' };
  }
  if (mergeOfferOf(info, now) !== 'merge') {
    return heldReading(info, 'gitlab', now);
  }
  const project = await projectMergeOf(ref.host, path, run);
  const { headRefOid: headSha, baseRefName: base } = info;
  if (
    project === null ||
    headSha === undefined ||
    base === undefined ||
    typeof entry.squashOnMerge !== 'boolean'
  ) {
    return noAnswer('gitlab');
  }
  const optionalFailed = info.landing?.checks === 'optional-failed';
  return {
    state: 'ready',
    facts: {
      headSha,
      title: info.title,
      head: info.headRefName,
      base,
      checks:
        info.landing?.checks === 'none'
          ? 'No pipeline ran'
          : info.landing?.checks === 'skipped'
            ? 'The pipeline was skipped'
            : checksSentence(
                'The pipeline passed',
                optionalFailed ? failedJobsOf(entry.headPipeline) : [],
                'job',
              ),
      optionalFailed,
      approvedBy: usernamesOf(entry.approvedBy),
      skipReview: false,
      methods: [],
      method: null,
      project: {
        method: project.method,
        squash: entry.squashOnMerge,
        mayTurnSquashOn:
          !entry.squashOnMerge &&
          entry.squashReadOnly !== true &&
          project.squash !== 'never',
      },
    },
  };
}

/**
 * GitLab ignores `squash=false` and merges by the merge request's own setting,
 * so it is only ever turned on. The commit goes as a raw string: `-F` would
 * make a number of one that is all digits.
 */
export function gitlabMergeArgs(
  ref: PullRequestRef,
  path: string,
  { headSha, squash }: { headSha: string; squash: boolean },
): string[] {
  return [
    'api',
    '--hostname',
    ref.host,
    '--method',
    'PUT',
    `projects/${encodeURIComponent(path)}/merge_requests/${ref.number}/merge`,
    '-f',
    `sha=${headSha}`,
    ...(squash ? ['-F', 'squash=true'] : []),
  ];
}

const HTTP_CODE = /\(HTTP (\d{3})\)/u;

export function gitlabMergeAnswer({
  stdout,
  stderr,
  ended,
}: CliResult): MergeAnswer {
  if (ended === undefined) {
    return { kind: 'sent' };
  }
  const code = Number(HTTP_CODE.exec(stderr)?.[1] ?? 0);
  if (ended === 'cut-off' || code < 400 || code >= 500) {
    return { kind: 'silent' };
  }
  if (code === 401 || code === 403) {
    return {
      kind: 'refused',
      reason: 'no-access',
      text: 'your account can’t merge this on GitLab',
    };
  }
  if (code === 409) {
    return { kind: 'refused', reason: 'head-changed', text: null };
  }
  const said = objectOf(parseJson(stdout))?.message;
  return {
    kind: 'refused',
    reason: 'failed',
    // 405 says no more than its own name: the fresh reading says why.
    text:
      code === 405 || typeof said !== 'string' ? null : refusedCommand(said),
  };
}
