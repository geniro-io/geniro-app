import { Check, ShieldAlert } from 'lucide-react';
import { useContext, useId, useMemo, useState } from 'react';

import type { CommitEntry } from '../../shared/contracts';
import { CopyButton } from '../components/copy-button';
import { EmptyState } from '../components/empty-state';
import { DataState, LoadFailed, LoadingState } from '../components/load-state';
import { MemberAvatar } from '../components/member-avatar';
import { QuickFilters } from '../components/quick-filters';
import { FoldChevron } from '../components/ui/fold-chevron';
import { Row, RowText } from '../components/ui/row';
import { Tag } from '../components/ui/tag';
import { AgentsApiContext } from './agents-api-context';
import { formatAgo, formatDateTime } from './relative-time';
import {
  type CommitLine,
  commitLines,
  commitSeatOf,
  type RunCommitMembers,
  useRunCommitMembersContext,
} from './run-commit-members';
import {
  type CommitReading,
  type CommitSource,
  useCommitReading,
} from './use-commit-list';
import { useMinuteNow } from './use-minute-clock';
import { useSeatWords } from './use-seat-words';

const EVERYONE = 'everyone';
const SHORT_SHA_LENGTH = 7;

function SignatureMark({
  signature,
}: {
  signature: CommitEntry['signature'];
}): React.JSX.Element | null {
  if (signature === 'good') {
    return (
      <Tag
        data-slot="commit-signature"
        data-signature="good"
        title="Its signature checks out"
        icon={<Check />}>
        Signed
      </Tag>
    );
  }
  if (signature === 'bad') {
    return (
      <Tag
        data-slot="commit-signature"
        data-signature="bad"
        variant="kind"
        hue="crimson"
        title="Git reports its signature as bad"
        icon={<ShieldAlert />}>
        Bad signature
      </Tag>
    );
  }
  return null;
}

function CommitRow({ line }: { line: CommitLine }): React.JSX.Element {
  const { commit, member } = line;
  const seat =
    member === null
      ? { agent: null, model: null }
      : commitSeatOf(member, commit.agentLine);
  const seatWords = useSeatWords(
    useContext(AgentsApiContext),
    seat.agent,
    seat.model,
  );
  const name = member === null ? commit.authorName : member.memberName;
  const seatText = member === null || seatWords === '' ? '' : ` · ${seatWords}`;
  const label = `${name}${seatText}`;
  const now = useMinuteNow();
  const ago = formatAgo(commit.committedAt, now);
  return (
    <li
      data-slot="commit-row"
      data-sha={commit.sha}
      data-member={member?.memberId ?? ''}
      className="flex items-start gap-[10px] px-3 py-[8px]">
      {member === null ? (
        <MemberAvatar
          name={commit.authorName}
          colorKey={commit.authorEmail}
          size={24}
        />
      ) : (
        <MemberAvatar
          name={member.memberName}
          avatar={member.avatar}
          colorKey={member.memberId}
          size={24}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
        <Row className="min-h-[24px]">
          <span
            data-commit-part="label"
            title={label}
            className="type-body flex min-w-0 items-center font-medium">
            <RowText data-commit-part="name">{name}</RowText>
            {seatText === '' ? null : (
              <span data-commit-part="seat" className="shrink-0 whitespace-pre">
                {seatText}
              </span>
            )}
          </span>
          <time
            dateTime={commit.committedAt}
            title={formatDateTime(commit.committedAt)}
            className="type-meta ml-auto shrink-0 text-hint tabular-nums">
            {ago}
          </time>
        </Row>
        <Row stackOnPhone>
          <RowText
            data-commit-part="subject"
            className="type-body flex-1 text-muted-foreground"
            title={commit.subject}>
            {commit.subject}
          </RowText>
          <span className="flex shrink-0 items-center gap-[6px]">
            <code
              data-slot="commit-sha"
              title={commit.sha}
              className="type-mono text-hint">
              {commit.sha.slice(0, SHORT_SHA_LENGTH)}
            </code>
            <CopyButton
              text={commit.sha}
              label="Copy commit id"
              className="size-[24px]"
            />
            <SignatureMark signature={commit.signature} />
          </span>
        </Row>
      </div>
    </li>
  );
}

function CommitList({
  commits,
  truncated,
  total,
  context,
}: {
  commits: readonly CommitEntry[];
  truncated: boolean;
  total?: number;
  context: RunCommitMembers | null;
}): React.JSX.Element {
  const [chosen, setChosen] = useState(EVERYONE);
  const { lines, present } = useMemo(
    () => commitLines(commits, context),
    [commits, context],
  );
  const showFilter =
    present.length > 1 ||
    (present.length === 1 && lines.some((line) => line.member === null));
  const filter =
    showFilter && present.some((member) => member.memberId === chosen)
      ? chosen
      : EVERYONE;
  const shown =
    filter === EVERYONE
      ? lines
      : lines.filter((line) => line.member?.memberId === filter);
  return (
    <div className="flex flex-col">
      {showFilter ? (
        <QuickFilters
          label="Commits by"
          className="px-3 pt-[8px] pb-[4px]"
          value={filter}
          onSelect={setChosen}
          filters={[
            { id: EVERYONE, label: 'Everyone', count: lines.length },
            ...present.map((member) => ({
              id: member.memberId,
              label: member.memberName,
              count: lines.filter(
                (line) => line.member?.memberId === member.memberId,
              ).length,
            })),
          ]}
        />
      ) : null}
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((line) => (
          <CommitRow key={line.commit.sha} line={line} />
        ))}
      </ul>
      {truncated ? (
        <p
          data-slot="commits-truncated"
          className="type-meta px-3 py-[8px] text-hint">
          {total === undefined
            ? `Showing the newest ${commits.length} commits.`
            : `Showing the newest ${commits.length} of ${total} commits.`}
        </p>
      ) : null}
    </div>
  );
}

export function CommitsFold({
  source,
  lazy = false,
  place = null,
  reloadKey = 0,
  open,
  onOpenChange,
}: {
  source: CommitSource;
  lazy?: boolean;
  place?: string | null;
  reloadKey?: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}): React.JSX.Element {
  const context = useRunCommitMembersContext();
  const [asked, setAsked] = useState(!lazy || open === true);
  const reading = useCommitReading(source, asked, reloadKey);
  return (
    <CommitsFoldView
      reading={reading}
      context={context}
      place={place}
      open={open}
      onOpenChange={onOpenChange}
      onOpen={() => setAsked(true)}
    />
  );
}

export function CommitsFoldView({
  reading,
  context,
  place = null,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  onOpen,
}: {
  reading: CommitReading;
  context: RunCommitMembers | null;
  place?: string | null;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpen?: () => void;
}): React.JSX.Element {
  const bodyId = useId();
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const open = openProp ?? ownOpen;
  const count =
    reading.commits === null
      ? ''
      : ` (${reading.commits.length}${reading.truncated ? '+' : ''})`;
  return (
    <section
      data-slot="commits-fold"
      data-state={open ? 'open' : 'closed'}
      className="rounded-card border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex min-h-[36px] w-full cursor-pointer items-center gap-2 rounded-card px-3 py-2 text-left focus-outline"
        onClick={() => {
          onOpen?.();
          setOwnOpen(!open);
          onOpenChange?.(!open);
        }}>
        <FoldChevron open={open} className="size-4 text-muted-foreground" />
        <span className="type-group-title tabular-nums">{`Commits${count}`}</span>
        {place === null ? null : (
          <span className="type-meta min-w-0 truncate text-hint" title={place}>
            {`in ${place}`}
          </span>
        )}
      </button>
      {open ? (
        <div id={bodyId} className="border-t border-border">
          {reading.error !== null && reading.commits !== null ? (
            <LoadFailed
              layout="inline"
              className="px-3 py-[8px]"
              what="the latest commits"
              message={reading.error}
              onRetry={reading.reload}
            />
          ) : null}
          <DataState
            data={reading.commits}
            what="commits"
            error={reading.error}
            loading={
              <LoadingState className="h-auto p-[12px]">
                Reading commits…
              </LoadingState>
            }
            onRetry={reading.reload}
            empty={
              <EmptyState className="p-[12px]">No commits yet.</EmptyState>
            }>
            {(commits) => (
              <CommitList
                commits={commits}
                truncated={reading.truncated}
                total={reading.total}
                context={context}
              />
            )}
          </DataState>
        </div>
      ) : null}
    </section>
  );
}
