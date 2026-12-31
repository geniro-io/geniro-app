import { Globe } from 'lucide-react';

import { AvatarStack } from '../components/member-avatar';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import { cn } from '../components/ui/utils';
import {
  DELETED_MARK,
  GLOBAL_PLACE,
  type KnowledgePlace,
} from './knowledge-text';

const MAX_AVATARS = 3;

/** The glyph alone: a globe for Global, the project's colour dot, or the team's avatars. */
export function KnowledgePlaceGlyph({
  placeKey,
  place,
  band = false,
}: {
  placeKey: string;
  place: KnowledgePlace | undefined;
  /** On a group's band, whose glyphs are larger. */
  band?: boolean;
}): React.JSX.Element | null {
  const kind =
    place?.kind ??
    (placeKey === GLOBAL_PLACE
      ? 'global'
      : placeKey.startsWith('team:')
        ? 'team'
        : 'project');
  if (kind === 'global') {
    return (
      <Globe
        aria-hidden="true"
        className={cn('shrink-0', band ? 'size-[15px]' : 'size-[12px]')}
      />
    );
  }
  if (kind === 'team') {
    return place?.portrait !== undefined && place.portrait.length > 0 ? (
      <AvatarStack
        size={20}
        max={MAX_AVATARS}
        ringClassName={band ? 'ring-muted' : undefined}
        restClassName={band ? 'bg-background' : undefined}
        total={place.portrait.length}
        people={place.portrait.map((member) => ({
          key: member.id,
          name: member.name,
          avatar: member.avatar,
        }))}
      />
    ) : null;
  }
  return (
    <span
      aria-hidden="true"
      data-slot="project-dot"
      className={cn(
        'shrink-0 rounded-full',
        band ? 'size-[8px]' : 'size-[6px]',
        place?.color === undefined ? 'bg-hint' : PALETTE_DOT_CLASS[place.color],
      )}
    />
  );
}

/** A deleted place's name, cut before its mark is. */
export function DeletedPlaceName({
  name,
}: {
  name: string;
}): React.JSX.Element {
  return (
    <span className="flex min-w-0">
      <span className="min-w-0 truncate">{name}</span>
      <span data-slot="deleted-mark" className="shrink-0 whitespace-pre">
        {DELETED_MARK}
      </span>
    </span>
  );
}

/** Where a document is filed: its glyph and the place's name. */
export function KnowledgePlaceMark({
  placeKey,
  place,
  name,
  className,
}: {
  placeKey: string;
  place: KnowledgePlace | undefined;
  name: string;
  className?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="knowledge-place"
      className={cn(
        'inline-flex min-w-0 items-center gap-[5px] whitespace-nowrap',
        className,
      )}>
      <KnowledgePlaceGlyph placeKey={placeKey} place={place} />
      {place?.deletedName === undefined ? (
        <span className="min-w-0 truncate">{name}</span>
      ) : (
        <DeletedPlaceName name={place.deletedName} />
      )}
    </span>
  );
}
