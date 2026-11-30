import { Globe } from 'lucide-react';

import { AvatarStack } from '../components/member-avatar';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import { cn } from '../components/ui/utils';
import { GLOBAL_PLACE, type KnowledgePlace } from './knowledge-text';

const MAX_AVATARS = 3;

/** The glyph alone: a globe for Global, the project's colour dot, or the team's avatars. */
export function KnowledgePlaceGlyph({
  placeKey,
  place,
}: {
  placeKey: string;
  place: KnowledgePlace | undefined;
}): React.JSX.Element | null {
  const kind =
    place?.kind ??
    (placeKey === GLOBAL_PLACE
      ? 'global'
      : placeKey.startsWith('team:')
        ? 'team'
        : 'project');
  if (kind === 'global') {
    return <Globe aria-hidden="true" className="size-[12px] shrink-0" />;
  }
  if (kind === 'team') {
    return place?.portrait !== undefined && place.portrait.length > 0 ? (
      <AvatarStack
        size={20}
        max={MAX_AVATARS}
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
        'size-[6px] shrink-0 rounded-full',
        place?.color === undefined ? 'bg-hint' : PALETTE_DOT_CLASS[place.color],
      )}
    />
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
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}
