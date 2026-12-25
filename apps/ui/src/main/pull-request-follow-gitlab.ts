import type { PullRequestRef } from '../shared/pull-request-ref';
import { objectOf, timeOrUndefined } from './pull-request-fields';
import { parseJson } from './pull-request-files';
import type {
  FollowedAnswer,
  FollowedCheck,
  FollowFailure,
} from './pull-request-follow-reader';
import {
  apiPath,
  gitlabConflict,
  gitlabJobState,
  gitlabPipelineFinished,
  gitlabUnchecked,
  MERGE_REQUEST_STATES,
  startMergeCheck,
} from './pull-request-gitlab-checks';
import type { ProviderContext } from './pull-requests';

/** A pipeline with more jobs than this many pages is read as cut short. */
const MAX_PAGES = 10;

const RATE_LIMITED = /\b429\b|too many requests|rate limit|retry later/iu;

const WHY_MAX = 500;

const FOLLOW_QUERY =
  'query($p: ID!, $i: String!, $after: String) { currentUser { username } project(fullPath: $p) { mergeRequest(iid: $i) { state draft createdAt updatedAt diffHeadSha targetBranch conflicts detailedMergeStatus author { username } headPipeline { id status path jobs(first: 100, after: $after, retried: false) { pageInfo { hasNextPage endCursor } nodes { id name status allowFailure webPath } } } } } }';

const unread = (why: string, failure: FollowFailure): FollowedAnswer => ({
  reading: null,
  why: why.slice(0, WHY_MAX),
  failure,
});

function refusalOf(stdout: string, stderr: string): FollowedAnswer {
  const body = objectOf(parseJson(stdout));
  const errors: unknown[] = Array.isArray(body?.errors) ? body.errors : [];
  const message = body?.message ?? body?.error;
  const said = [
    ...errors.map((error) => objectOf(error)?.message),
    message,
    stderr.trim(),
  ]
    .filter((part) => typeof part === 'string' && part !== '')
    .join('; ');
  if (RATE_LIMITED.test(`${said} ${body === null ? stdout : ''}`)) {
    return unread(said || 'GitLab rate limit', 'rate-limit');
  }
  if (typeof message === 'string' && message.startsWith('401')) {
    return unread(said, 'unavailable');
  }
  if (
    errors.length > 0 ||
    (typeof message === 'string' && /^4/u.test(message))
  ) {
    return unread(said, 'pull-request');
  }
  return unread(said || 'glab gave no answer', 'host');
}

function checkOf(node: unknown, host: string): FollowedCheck[] {
  const job = objectOf(node);
  if (job === null) {
    return [];
  }
  const allowFailure = job.allowFailure === true;
  return [
    {
      id: typeof job.id === 'string' ? job.id : '',
      name: typeof job.name === 'string' ? job.name : '',
      url: webUrl(host, job.webPath),
      required: !allowFailure,
      state: gitlabJobState(job.status, allowFailure),
    },
  ];
}

function webUrl(host: string, path: unknown): string | null {
  return typeof path === 'string' && path.startsWith('/')
    ? `https://${host}${path}`
    : null;
}

interface Head {
  mergeRequest: Record<string, unknown>;
  viewer: string;
  pipeline: Record<string, unknown> | null;
}

export async function readGitlabFollowed(
  ref: PullRequestRef,
  { run }: ProviderContext,
  subfolder: string,
): Promise<FollowedAnswer> {
  const path = apiPath(ref.path, subfolder);
  const jobs: unknown[] = [];
  let after: string | null = null;
  let complete = false;
  let head: Head | null = null;
  for (let page = 0; page < MAX_PAGES && !complete; page++) {
    const { stdout, stderr } = await run([
      'api',
      '--hostname',
      ref.host,
      'graphql',
      '-f',
      `query=${FOLLOW_QUERY}`,
      '-f',
      `p=${path}`,
      '-f',
      `i=${ref.number}`,
      ...(after === null ? [] : ['-f', `after=${after}`]),
    ]);
    const data = objectOf(objectOf(parseJson(stdout))?.data);
    if (data === null) {
      return refusalOf(stdout, stderr);
    }
    const project = objectOf(data.project);
    const mergeRequest = objectOf(project?.mergeRequest);
    if (mergeRequest === null) {
      return unread(
        project === null
          ? 'this account cannot see the project'
          : 'GitLab has no such merge request',
        'pull-request',
      );
    }
    const viewer = objectOf(data.currentUser)?.username;
    if (typeof viewer !== 'string') {
      return unread('GitLab named no signed-in account', 'unavailable');
    }
    const pipeline = objectOf(mergeRequest.headPipeline);
    if (head !== null && head.pipeline?.id !== pipeline?.id) {
      return unread('the pipeline changed while it was read', 'pull-request');
    }
    head ??= { mergeRequest, viewer, pipeline };
    const listed = objectOf(pipeline?.jobs);
    jobs.push(
      ...(Array.isArray(listed?.nodes) ? (listed.nodes as unknown[]) : []),
    );
    const info = objectOf(listed?.pageInfo);
    complete = info?.hasNextPage !== true;
    after = typeof info?.endCursor === 'string' ? info.endCursor : null;
  }
  if (head === null) {
    return unread('glab gave no answer', 'host');
  }
  if (gitlabUnchecked(head.mergeRequest)) {
    await startMergeCheck(run, ref.host, path, ref.number);
  }
  return readingOf(head, ref.host, jobs, complete);
}

function readingOf(
  { mergeRequest, viewer, pipeline }: Head,
  host: string,
  jobs: readonly unknown[],
  complete: boolean,
): FollowedAnswer {
  const state = MERGE_REQUEST_STATES[String(mergeRequest.state)];
  const createdAt = timeOrUndefined(mergeRequest.createdAt);
  const updatedAt = timeOrUndefined(mergeRequest.updatedAt);
  const { diffHeadSha, targetBranch, draft } = mergeRequest;
  if (
    state === undefined ||
    createdAt === undefined ||
    updatedAt === undefined ||
    typeof diffHeadSha !== 'string' ||
    typeof targetBranch !== 'string' ||
    typeof draft !== 'boolean'
  ) {
    return unread(
      'GitLab answered with a merge request that cannot be read',
      'pull-request',
    );
  }
  const list = jobs.flatMap((job) => checkOf(job, host));
  const failedRequired = list.some((check) => check.state === 'failed');
  const status = pipeline?.status;
  if (pipeline !== null && status === 'FAILED' && !failedRequired) {
    list.push({
      id: typeof pipeline.id === 'string' ? pipeline.id : '',
      name: 'Pipeline',
      url: webUrl(host, pipeline.path),
      required: true,
      state: 'failed',
    });
  }
  const author = objectOf(mergeRequest.author)?.username;
  return {
    reading: {
      host: 'gitlab',
      state,
      draft,
      author: typeof author === 'string' ? author : '',
      viewer,
      createdAt,
      updatedAt,
      headSha: diffHeadSha,
      base: targetBranch,
      checks: {
        finished:
          pipeline === null || gitlabPipelineFinished(status, failedRequired),
        complete,
        run: typeof pipeline?.id === 'string' ? pipeline.id : null,
        list,
        waitsForPress: status === 'MANUAL',
        cancelled:
          status === 'CANCELED' ||
          list.some((check) => check.state === 'cancelled'),
      },
      conflict: gitlabConflict(mergeRequest),
    },
  };
}
