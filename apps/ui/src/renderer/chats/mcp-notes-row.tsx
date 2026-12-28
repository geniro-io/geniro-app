import { TriangleAlert } from 'lucide-react';

import { Row } from '../components/ui/row';
import { formatRoute } from '../routing';
import { ChatLink } from './browser/chat-link';
import type { McpNoteProject, McpNotesSummary } from './system-payload';

const LINK_CLASS =
  'rounded-sm text-primary underline decoration-primary/40 underline-offset-2 transition-colors is-hover:decoration-primary focus-outline';

/**
 * The daemon's line about the Geniro MCP servers left out of a turn, or kept
 * beside the CLI's own copy, as a compact service row: one line per list, the
 * project's own or the global one, each ending in the link to it — a project's
 * Tools page, or the Connections page. A row whose notes name no server
 * draws the daemon's own line.
 */
export function McpNotesRow({
  message,
  notes,
}: {
  message: string;
  notes: McpNotesSummary;
}): React.JSX.Element {
  return (
    <Row
      data-slot="mcp-notes-row"
      className="min-h-[24px] items-start text-[12.5px] leading-[18px] text-muted-foreground">
      <span className="flex h-[18px] shrink-0 items-center text-hint [&_svg]:size-[14px]">
        <TriangleAlert aria-hidden="true" className="text-warning" />
      </span>
      <span className="min-w-0 flex-1 break-words">
        {notes.places.length === 0 ? (
          message
        ) : (
          <>
            <span className="block">Not working in this reply:</span>
            {notes.places.map(({ project, servers }) => (
              <span
                key={project?.id ?? ''}
                data-slot="mcp-notes-place"
                className="block">
                {project === null ? 'Every project' : `${project.name} project`}
                : {servers.join(', ')}. <PlaceLink project={project} />
              </span>
            ))}
            {notes.kept.length === 0 ? null : (
              <span className="block">
                The agent app’s own copy stays on for {notes.kept.join(', ')}.
              </span>
            )}
          </>
        )}
      </span>
    </Row>
  );
}

function PlaceLink({
  project,
}: {
  project: McpNoteProject | null;
}): React.JSX.Element {
  return (
    <ChatLink
      href={
        project === null
          ? formatRoute({ view: 'mcp', projectId: null })
          : formatRoute({
              view: 'projects',
              projectId: project.id,
              section: 'tools',
            })
      }
      className={LINK_CLASS}>
      Open {project === null ? 'Connections' : `${project.name}’s connections`}
    </ChatLink>
  );
}
