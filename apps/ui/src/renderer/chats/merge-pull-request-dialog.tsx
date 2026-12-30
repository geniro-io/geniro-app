import {
  Check,
  CircleX,
  Clock,
  type LucideIcon,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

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
  /** The press was refused: it is read again before the next one. */
  | { state: 'refused'; why: string }
  | { state: 'held'; why: string };

const READING: Reading = { state: 'reading' };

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

/** The bar is always drawn: without it cut words read as the end of them. */
const SCROLLER = 'scroll-y-visible overflow-y-auto';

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
  scrolls = false,
  children,
}: {
  failed?: boolean;
  /** Takes the room that is left, and scrolls words longer than it. */
  scrolls?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const Icon = failed ? CircleX : TriangleAlert;
  return (
    <div
      data-slot="merge-callout"
      role={failed ? 'alert' : undefined}
      className={cn(
        'flex min-h-0 items-start gap-[8px] rounded-lg px-[10px] py-[8px] text-foreground',
        !scrolls && 'shrink-0',
        failed ? 'bg-destructive-soft' : 'bg-attention-soft',
      )}>
      <Icon
        aria-hidden="true"
        className={cn(
          'mt-[2px] size-[14px] shrink-0',
          failed ? 'text-destructive' : 'text-attention',
        )}
      />
      <span
        className={cn(
          'min-w-0 wrap-anywhere',
          scrolls && [SCROLLER, 'self-stretch'],
        )}>
        {children}
      </span>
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

/** What the dialog says of one reading: it scrolls when longer than the room it is given, above the choices. */
function MergeBody({
  pullRequest,
  info,
  reading,
  skipReview,
  working,
  method,
  onMethod,
  squash,
  onSquash,
  busy,
  onOpen,
  onCheckAgain,
}: {
  pullRequest: PullRequestRef;
  info: PullRequestInfo;
  reading: Reading;
  skipReview: boolean;
  working: boolean;
  method: PullRequestMergeMethod | null;
  onMethod: (method: PullRequestMergeMethod | null) => void;
  squash: boolean;
  onSquash: (squash: boolean) => void;
  busy: boolean;
  onOpen: () => void;
  onCheckAgain: () => void;
}): React.JSX.Element {
  const host = hostNameOf(pullRequest);
  const facts = reading.state === 'ready' ? reading.facts : null;
  const project = facts?.project ?? null;
  const stopped = reading.state === 'held' || reading.state === 'refused';
  const base = facts?.base ?? info.baseRefName ?? 'the base branch';
  const headSha = stopped ? undefined : (facts?.headSha ?? info.headRefOid);
  const account = facts === null ? (info.account ?? null) : facts.account;
  return (
    <div className="flex h-full flex-col gap-[10px]">
      <div className={cn('flex min-h-0 flex-1 flex-col gap-[10px]', SCROLLER)}>
        <div className="flex min-w-0 shrink-0 flex-col gap-[4px]">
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
          {stopped || account === null ? null : (
            <p data-slot="merge-account" className="m-0 wrap-anywhere">
              Merging as <span className="text-foreground">{account}</span>
            </p>
          )}
        </div>
        {reading.state === 'refused' ? (
          <Callout failed scrolls>
            {host} refused: {reading.why}.
          </Callout>
        ) : reading.state === 'held' ? (
          <Callout scrolls>{reading.why}</Callout>
        ) : (
          <ul className="m-0 flex shrink-0 list-none flex-col gap-[4px] p-0 text-foreground">
            {facts === null ? (
              <Unread
                className="w-[128px]"
                long={info.landing?.checks === 'optional-failed'}
                role="status"
                aria-label={`Reading ${pullRequestLabel(pullRequest)} from ${host}`}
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
                The agent is still working in this chat
              </Fact>
            ) : null}
          </ul>
        )}
        {skipReview && !stopped ? (
          <Callout>
            {base} asks for an approving review, and{' '}
            {facts === null || facts.approvedBy.length === 0
              ? 'there is none'
              : 'it does not have enough'}
            . GitHub lets your account skip this rule.
          </Callout>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col gap-[10px]">
        {stopped ? (
          <div className="flex min-h-[39px] items-center border-t border-border pt-[10px] max-sm:min-h-[45px]">
            {reading.state === 'refused' ? (
              <Button type="button" variant="secondary" onClick={onCheckAgain}>
                Check again
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={onOpen}>
                Open on {host}
              </Button>
            )}
          </div>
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
            {method !== null && facts.methods.length > 1 ? (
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
                value={method}
                onValueChange={(value) =>
                  onMethod(
                    facts.methods.find((allowed) => allowed === value) ?? null,
                  )
                }
              />
            ) : (
              <span className="text-muted-foreground">
                {method === null ? null : METHODS[method]}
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
                  onValueChange={(value) => onSquash(value === 'yes')}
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
    </div>
  );
}

/**
 * The one place a merge starts from. It reads the host afresh as it opens and
 * states what will be merged and how; the press sends the commit it showed. A
 * refusal keeps it open, to read the host again and ask anew. An unseen copy of
 * its loading state sets its height, so nothing the host says moves a control.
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
  const [method, setMethod] = useState<PullRequestMergeMethod | null>(null);
  const [squash, setSquash] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the row offered. The other of the two merges is never put under a press meant for this one.
  const [skipReview] = useState(
    () => mergeOfferOf(info, Date.now()) === 'skip-review',
  );
  const [workedAtOpen] = useState(working);
  const bodyBox = useRef<HTMLDivElement>(null);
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

  const label = pullRequestLabel(pullRequest);
  const facts = reading.state === 'ready' ? reading.facts : null;
  const picked =
    facts?.methods.find((allowed) => allowed === method) ??
    facts?.method ??
    null;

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
    const result = await merge({
      account: facts.account,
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
    setReading({ state: 'refused', why: result.text });
  };

  const checkAgain = (): void => {
    bodyBox.current?.focus();
    setReading(READING);
    setAsked((n) => n + 1);
  };

  const body = {
    pullRequest,
    info,
    skipReview,
    method: picked,
    onMethod: setMethod,
    squash,
    onSquash: setSquash,
    busy,
    onOpen: openOnHost,
    onCheckAgain: checkAgain,
  };
  return (
    <ConfirmDialog
      open
      busy={busy}
      title={
        skipReview ? `Merge ${label} without a review?` : `Merge ${label}?`
      }
      asks={JSON.stringify([reading.state, facts?.headSha])}
      className="max-w-[440px]"
      confirmVariant="default"
      confirmLabel={skipReview ? 'Merge without review' : 'Merge'}
      busyLabel="Merging…"
      confirmDisabled={facts === null}
      note={
        <>
          <span className="max-sm:hidden">Can’t be undone from Geniro</span>
          <span className="sm:hidden">Can’t be undone</span>
        </>
      }
      onCancel={onClose}
      onConfirm={() => void press()}>
      <div className="relative">
        <div className="invisible" inert aria-hidden="true">
          <MergeBody {...body} reading={READING} working={workedAtOpen} />
        </div>
        <div
          ref={bodyBox}
          tabIndex={-1}
          className="absolute inset-0 outline-none">
          <MergeBody {...body} reading={reading} working={working} />
        </div>
      </div>
    </ConfirmDialog>
  );
}
