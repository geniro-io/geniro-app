import {
  Check,
  CircleX,
  Clock,
  type LucideIcon,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import type {
  PullRequestInfo,
  PullRequestMergeFacts,
  PullRequestMergeMethod,
  PullRequestMergeRequest,
  PullRequestMergeResult,
  PullRequestRef,
} from '../../shared/contracts';
import { mergeOfferOf } from '../../shared/pull-request-offer';
import { pullRequestLabel } from '../../shared/pull-request-ref';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/select';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { useBrowserPane } from './browser/browser-pane-context';
import { openInChatBrowserByDefault } from './browser/chat-link';
import { hostNameOf } from './use-changes-source';

const METHODS: Record<PullRequestMergeMethod, string> = {
  squash: 'Squash and merge',
  merge: 'Merge commit',
  rebase: 'Rebase and merge',
};

const PROJECT_METHODS: Record<
  NonNullable<PullRequestMergeFacts['project']>['method'],
  string
> = {
  merge: 'Merge commit, set by the project',
  rebase_merge: 'Semi-linear merge commit, set by the project',
  ff: 'Fast-forward, set by the project',
};

const SQUASHES = [
  {
    items: [
      { value: 'no', label: 'No' },
      { value: 'yes', label: 'Yes' },
    ],
  },
];

const SHORT_SHA_CHARS = 7;

type Reading =
  | { state: 'reading' }
  | { state: 'ready'; facts: PullRequestMergeFacts }
  | { state: 'held'; why: string };

function Fact({
  icon = Check,
  tone = 'text-success',
  children,
}: {
  icon?: LucideIcon;
  tone?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <li className="flex min-w-0 items-start gap-[8px]">
      <Icon
        aria-hidden="true"
        className={cn('mt-[2px] size-[14px] shrink-0', tone)}
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </li>
  );
}

/** A fact on its way, in the height of a read one; `long` is one that names what failed. */
function Unread({
  className,
  long = false,
  ...props
}: React.ComponentProps<'li'> & { long?: boolean }): React.JSX.Element {
  return (
    <li
      {...props}
      className={cn(
        'flex h-[19.5px] items-center gap-[8px]',
        long && 'mb-[19.5px]',
      )}>
      <Skeleton className="size-[14px]" />
      <Skeleton className={className} />
    </li>
  );
}

function Callout({
  failed = false,
  children,
}: {
  failed?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const Icon = failed ? CircleX : TriangleAlert;
  return (
    <div
      data-slot="merge-callout"
      role={failed ? 'alert' : undefined}
      className={cn(
        'flex items-start gap-[8px] rounded-lg px-[10px] py-[8px] text-foreground',
        failed ? 'bg-destructive-soft' : 'bg-attention-soft',
      )}>
      <Icon
        aria-hidden="true"
        className={cn(
          'mt-[2px] size-[14px] shrink-0',
          failed ? 'text-destructive' : 'text-attention',
        )}
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </div>
  );
}

function Choice({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-h-[39px] items-center justify-between gap-[12px] border-t border-border pt-[10px] text-foreground max-sm:min-h-[45px]">
      <span className="shrink-0">{name}</span>
      <span className="flex min-w-0 justify-end">{children}</span>
    </div>
  );
}

function Branch({ children }: { children: string }): React.JSX.Element {
  return (
    <code className="rounded-sm bg-accent px-[5px] py-[1px] font-mono text-[11.5px] wrap-anywhere">
      {children}
    </code>
  );
}

const listed = (names: readonly string[]): string =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;

/**
 * The one place a merge starts from. It reads the host afresh as it opens and
 * states what will be merged and how; the press sends the commit it showed, and
 * a refusal keeps it open, reads again and asks anew.
 */
export function MergePullRequestDialog({
  pullRequest,
  info,
  working,
  merge,
  onHeld,
  onClose,
}: {
  pullRequest: PullRequestRef;
  /** The row's own reading, shown while the fresh one is on its way. */
  info: PullRequestInfo;
  /** The thread's agent is in a turn. */
  working: boolean;
  /** Carries the press out; the dialog stays for a refusal alone. */
  merge: (
    request: Omit<PullRequestMergeRequest, 'ref' | 'runId'>,
  ) => Promise<PullRequestMergeResult>;
  /** The host allows no such merge now, so the row that offered it is out of date. */
  onHeld: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const [reading, setReading] = useState<Reading>({ state: 'reading' });
  const [asked, setAsked] = useState(0);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [method, setMethod] = useState<PullRequestMergeMethod | null>(null);
  const [squash, setSquash] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the row offered. The other of the two merges is never put under a press meant for this one.
  const [skipReview] = useState(
    () => mergeOfferOf(info, Date.now()) === 'skip-review',
  );
  const pane = useBrowserPane();
  const outdated = useLatestCallback(onHeld, [onHeld]);

  useEffect(() => {
    let live = true;
    void window.geniro
      .readPullRequestMerge(pullRequest)
      .then(
        (answer): Reading =>
          'unavailable' in answer
            ? { state: 'held', why: answer.unavailable }
            : answer.skipReview === skipReview
              ? { state: 'ready', facts: answer }
              : {
                  state: 'held',
                  why: answer.skipReview
                    ? 'It needs an approving review now, check it again.'
                    : 'It no longer needs a review, check it again.',
                },
        (): Reading => ({ state: 'held', why: 'Your Mac did not answer.' }),
      )
      .then((next) => {
        if (live) {
          setReading(next);
          if (next.state === 'held') {
            outdated();
          }
        }
      });
    return () => {
      live = false;
    };
  }, [pullRequest, asked, skipReview, outdated]);

  const host = hostNameOf(pullRequest);
  const label = pullRequestLabel(pullRequest);
  const facts = reading.state === 'ready' ? reading.facts : null;
  const base = facts?.base ?? info.baseRefName ?? 'the base branch';
  const headSha =
    reading.state === 'held' ? undefined : (facts?.headSha ?? info.headRefOid);
  const picked =
    facts?.methods.find((allowed) => allowed === method) ??
    facts?.method ??
    null;
  const held = reading.state === 'held' ? reading.why : null;

  const openOnHost = (): void => {
    if (!openInChatBrowserByDefault(pane, info.url)) {
      window.open(info.url, '_blank', 'noopener');
    }
    onClose();
  };

  const press = async (): Promise<void> => {
    if (facts === null) {
      return;
    }
    setBusy(true);
    setRefusal(null);
    const result = await merge({
      headSha: facts.headSha,
      base: facts.base,
      choice:
        picked === null
          ? { squash: squash || facts.project?.squash === true }
          : { method: picked },
      skipReview: facts.skipReview,
    });
    setBusy(false);
    if (result.status !== 'refused') {
      onClose();
      return;
    }
    setRefusal(result.text);
    setReading({ state: 'reading' });
    setAsked((n) => n + 1);
  };

  const project = facts?.project ?? null;
  return (
    <ConfirmDialog
      open
      busy={busy}
      title={
        skipReview ? `Merge ${label} without a review?` : `Merge ${label}?`
      }
      asks={JSON.stringify([reading.state, headSha])}
      className="max-w-[440px]"
      confirmVariant="default"
      confirmLabel={skipReview ? 'Merge without review' : 'Merge'}
      busyLabel="Merging…"
      confirmDisabled={facts === null}
      holdActions
      note={
        <>
          <span className="max-sm:hidden">Can’t be undone from Geniro</span>
          <span className="sm:hidden">Can’t be undone</span>
        </>
      }
      onCancel={onClose}
      onConfirm={() => void press()}>
      <div className="flex flex-col gap-[10px]">
        <div className="flex min-w-0 flex-col gap-[4px]">
          <p className="m-0 font-medium wrap-anywhere text-foreground">
            {facts?.title ?? info.title}
          </p>
          <p className="m-0 flex flex-wrap items-center gap-x-[6px] gap-y-[4px]">
            <Branch>{facts?.head ?? info.headRefName}</Branch>
            into
            <Branch>{base}</Branch>
            {headSha === undefined ? null : (
              <span
                className="font-mono text-[11.5px] text-hint"
                title="The commit that is merged">
                {headSha.slice(0, SHORT_SHA_CHARS)}
              </span>
            )}
          </p>
        </div>
        {held !== null ? null : (
          <ul className="m-0 flex list-none flex-col gap-[4px] p-0 text-foreground">
            {facts === null ? (
              <Unread
                className="w-[128px]"
                long={info.landing?.checks === 'optional-failed'}
                role="status"
                aria-label={`Reading ${label} from ${host}`}
              />
            ) : facts.optionalFailed ? (
              <Fact icon={TriangleAlert} tone="text-attention">
                {facts.checks}
              </Fact>
            ) : (
              <Fact>{facts.checks}</Fact>
            )}
            <Fact>No conflict with {base}</Fact>
            {facts === null ? (
              <Unread className="w-[96px]" />
            ) : facts.approvedBy.length === 0 ? (
              <Fact icon={Users} tone="text-hint">
                No approvals
              </Fact>
            ) : (
              <Fact>Approved by {listed(facts.approvedBy)}</Fact>
            )}
            {working ? (
              <Fact icon={Clock} tone="text-hint">
                The agent is still working in this thread
              </Fact>
            ) : null}
          </ul>
        )}
        {skipReview && held === null ? (
          <Callout>
            {base} asks for an approving review, and{' '}
            {facts === null || facts.approvedBy.length === 0
              ? 'there is none'
              : 'it does not have enough'}
            . GitHub lets your account skip this rule.
          </Callout>
        ) : null}
        {refusal !== null ? (
          <Callout failed>
            {host} refused: {refusal}.
            {held === null || sameWords(held, refusal) ? null : ` ${held}`}
          </Callout>
        ) : held !== null ? (
          <Callout>{held}</Callout>
        ) : null}
        {held !== null ? (
          <Button
            type="button"
            variant="secondary"
            className="self-start max-sm:h-touch"
            onClick={openOnHost}>
            Open on {host}
          </Button>
        ) : facts === null ? (
          <>
            <Choice name="Method">
              <Skeleton variant="button" className="w-[136px]" />
            </Choice>
            {host === 'GitLab' ? (
              <Choice name="Squash commits">
                <Skeleton variant="button" className="w-[64px]" />
              </Choice>
            ) : null}
          </>
        ) : project === null ? (
          <Choice name="Method">
            {picked !== null && facts.methods.length > 1 ? (
              <Select
                className="w-auto"
                aria-label="Method"
                align="end"
                disabled={busy}
                groups={[
                  {
                    items: facts.methods.map((value) => ({
                      value,
                      label: METHODS[value],
                    })),
                  },
                ]}
                value={picked}
                onValueChange={(value) =>
                  setMethod(
                    facts.methods.find((allowed) => allowed === value) ?? null,
                  )
                }
              />
            ) : (
              <span className="text-muted-foreground">
                {picked === null ? null : METHODS[picked]}
              </span>
            )}
          </Choice>
        ) : (
          <>
            <Choice name="Method">
              <span className="text-right text-muted-foreground">
                {PROJECT_METHODS[project.method]}
              </span>
            </Choice>
            <Choice name="Squash commits">
              {project.mayTurnSquashOn ? (
                <Select
                  className="w-auto"
                  aria-label="Squash commits"
                  align="end"
                  disabled={busy}
                  groups={SQUASHES}
                  value={squash ? 'yes' : 'no'}
                  onValueChange={(value) => setSquash(value === 'yes')}
                />
              ) : (
                <span className="text-right text-muted-foreground">
                  {project.squash
                    ? 'Yes, set in the merge request'
                    : 'No, set by the project'}
                </span>
              )}
            </Choice>
          </>
        )}
      </div>
    </ConfirmDialog>
  );
}

/** Whether the fresh reading only repeats the refusal. */
function sameWords(held: string, refusal: string): boolean {
  return held.toLowerCase() === `${refusal}.`.toLowerCase();
}
