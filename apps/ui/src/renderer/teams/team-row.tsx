import {
  FileWarning,
  FolderX,
  Globe,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { memo, useContext } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import { AgentIdentityContext, agentShortName } from '../agent-identity';
import { plainPreview } from '../chats/brief-text';
import { AvatarStack } from '../components/member-avatar';
import { NavListItem } from '../components/nav-list-item';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { PRACTICE_SAMPLE_TAG } from '../practice/practice-content';
import { PracticeSampleContext } from '../practice/practice-sample-context';
import { differenceWords } from './difference-words';
import { formatUpdated } from './format-updated';
import type { TeamRowPlan } from './library-bands';
import { isUnreadable, type LibraryEntry } from './library-order';
import { ProjectDot } from './project-mark';
import { TeamDeleteMenu } from './team-delete';
import type { LibraryHealth } from './use-team-health';

/** What a row says of its team: its description, what differs from the team it follows, or why its file does not load. */
interface RowWords {
  text: string;
  tone: 'description' | 'difference' | 'error';
}

function useRowWords(entry: LibraryEntry): RowWords {
  const identities = useContext(AgentIdentityContext);
  if (isUnreadable(entry)) {
    const what = entry.nameUsable
      ? 'Could not read its file'
      : 'Its file needs another name';
    return { text: `${what} · ${entry.reason}`, tone: 'error' };
  }
  return entry.differences === null
    ? { text: plainPreview(entry.description ?? ''), tone: 'description' }
    : {
        text: differenceWords(entry.differences, (kind) =>
          agentShortName(identities, kind),
        ),
        tone: 'difference',
      };
}

function RowGlyph({
  plan: { entry, kind, projectId },
  projectGone,
  color,
}: {
  plan: TeamRowPlan;
  projectGone: boolean;
  color: ProfileColor | undefined;
}): React.JSX.Element {
  const icon = 'size-[15px]';
  if (isUnreadable(entry)) {
    return (
      <FileWarning
        aria-hidden="true"
        className={cn(icon, 'text-destructive')}
      />
    );
  }
  if (kind === 'team') {
    return (
      <AvatarStack
        size={20}
        max={3}
        total={entry.memberCount}
        people={entry.portrait.map(({ id, name, avatar }) => ({
          key: id,
          name,
          avatar,
        }))}
      />
    );
  }
  if (projectGone) {
    return <FolderX aria-hidden="true" className={icon} />;
  }
  if (projectId !== null) {
    return <ProjectDot color={color} />;
  }
  return kind === 'everywhere' ? (
    <Globe aria-hidden="true" className={icon} />
  ) : (
    <Users aria-hidden="true" className={icon} />
  );
}

/** "1 needs sign-in", "2 need setup": how many things a team's agents wait for. */
function SetupMark({
  health: { count, signIns, blocking, mcpCheckedAt },
}: {
  health: LibraryHealth;
}): React.JSX.Element {
  return (
    <span
      data-slot="team-row-setup"
      data-blocking={blocking || undefined}
      title={
        mcpCheckedAt === null
          ? 'Connections not checked yet'
          : `Connections last checked ${formatUpdated(mcpCheckedAt)}`
      }
      className={cn(
        'flex shrink-0 items-center gap-[6px] whitespace-nowrap',
        blocking ? 'text-destructive' : 'text-attention',
      )}>
      <TriangleAlert aria-hidden="true" className="size-[12px] shrink-0" />
      {`${count} need${count === 1 ? 's' : ''} ${signIns ? 'sign-in' : 'setup'}`}
    </span>
  );
}

/**
 * One line of the team library: a team, the project it differs in, or the team
 * as it is everywhere. The whole row opens it. A phone draws the words under
 * the name and leaves the actions to the team's own page.
 */
export const TeamRow = memo(function TeamRow({
  plan,
  color,
  projectGone = false,
  indented,
  health,
  onOpen,
  onDelete,
  deleteAsking = false,
  onDeleteDropped,
}: {
  plan: TeamRowPlan;
  color?: ProfileColor;
  /** The project it belongs to is no longer there. */
  projectGone?: boolean;
  /** It stands under a band. */
  indented: boolean;
  /** Undefined until the daemon has checked. */
  health?: LibraryHealth;
  onOpen: (slug: string) => void;
  /** Asks to delete this team: the page confirms in a modal first. */
  onDelete: (entry: LibraryEntry) => void;
  /** The delete question is being read: the menu stays open on it. */
  deleteAsking?: boolean;
  onDeleteDropped?: () => void;
}): React.JSX.Element {
  const { entry, kind, name, aside } = plan;
  const phone = useNarrowViewport();
  const words = useRowWords(entry);
  const sample = useContext(PracticeSampleContext).teamSlug === entry.slug;
  const faces = kind === 'team' && !isUnreadable(entry);
  const title = (
    <>
      <span
        className={cn(
          'flex shrink-0 items-center text-muted-foreground',
          faces ? 'w-[62px]' : 'w-[15px] justify-center',
          phone && 'h-[22px]',
        )}>
        <RowGlyph plan={plan} projectGone={projectGone} color={color} />
      </span>
      <span
        className={
          phone
            ? 'flex min-w-0 flex-1 flex-wrap items-center gap-x-[10px]'
            : 'contents'
        }>
        <span
          title={name}
          className={cn(
            'min-w-0',
            phone ? 'wrap-anywhere' : 'truncate',
            !phone &&
              kind === 'project' &&
              aside !== null &&
              'max-w-[55%] shrink-0',
          )}
          data-slot="team-row-name">
          {name}
        </span>
        {aside === null ? null : (
          <span
            title={aside}
            className={cn(
              'flex items-center gap-[6px] text-muted-foreground',
              !phone && kind === 'team'
                ? 'min-w-[40px] shrink-[9999]'
                : 'min-w-0',
            )}>
            {kind === 'team' ? <ProjectDot color={color} /> : null}
            <span
              className={cn('min-w-0', phone ? 'wrap-anywhere' : 'truncate')}>
              {aside}
            </span>
          </span>
        )}
        {sample ? (
          <Tag data-slot="practice-sample">{PRACTICE_SAMPLE_TAG}</Tag>
        ) : null}
      </span>
    </>
  );
  const setup =
    health !== undefined && health.count > 0 ? (
      <SetupMark health={health} />
    ) : null;
  const row = {
    active: false,
    activateLabel: `Open ${entry.name}`,
    onActivate: () => onOpen(entry.slug),
    data: { 'data-slot': 'team-row' },
    activateClassName: 'focus-outline-inset focus-visible:ring-0',
  } as const;
  const wordsClass =
    words.tone === 'error' ? 'text-destructive' : 'text-muted-foreground';
  if (phone) {
    return (
      <NavListItem
        {...row}
        className="min-h-[60px] min-w-0 justify-center rounded-none px-[16px] py-[9px] is-hover:bg-accent/55">
        <span className="flex min-h-[22px] min-w-0 items-start gap-[10px] text-[15px] leading-[22px]">
          <span className="flex min-w-0 flex-1 items-start gap-[10px]">
            {title}
          </span>
          <span className="shrink-0 text-[13px] empty:hidden">{setup}</span>
        </span>
        {words.text === '' ? null : (
          <span
            data-slot="team-row-words"
            className={cn(
              'text-[13px] leading-[18px] wrap-anywhere',
              faces ? 'pl-[72px]' : 'pl-[25px]',
              words.tone !== 'difference' && 'line-clamp-2',
              wordsClass,
            )}>
            {words.text}
          </span>
        )}
      </NavListItem>
    );
  }
  return (
    <NavListItem
      {...row}
      className="group/row min-h-[40px] min-w-0 justify-center rounded-control p-0 is-hover:bg-accent/55"
      contentClassName={cn(
        'grid grid-cols-[minmax(240px,5fr)_minmax(0,16fr)_28px] items-center gap-x-[16px] pr-[6px] text-[13px]',
        indented ? 'pl-[34px]' : 'pl-[12px]',
      )}>
      <span className="flex min-w-0 items-center gap-[10px]">{title}</span>
      <span className="flex min-w-0 items-center gap-[16px]">
        <span
          data-slot="team-row-words"
          title={words.text}
          className={cn('min-w-0 flex-1 truncate', wordsClass)}>
          {words.text}
        </span>
        {setup}
      </span>
      <span className="flex opacity-0 transition-opacity duration-fast ease-standard group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        <TeamDeleteMenu
          label={`Actions for ${entry.name}`}
          follows={entry.basedOn !== null}
          asking={deleteAsking}
          onDelete={() => onDelete(entry)}
          onDropped={onDeleteDropped}
        />
      </span>
    </NavListItem>
  );
});
