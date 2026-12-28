import {
  COMMIT_TRAILER_MAX_LENGTH,
  type CommitAttributionSettings,
  commitIdentity,
  commitLineLength,
  type CommitMemberFacts,
} from '../../shared/commit-identity';
import { cn } from '../components/ui/utils';

const TOO_LONG_TITLE =
  'Longer than the 100 bytes commit checks usually allow in a footer line.';

function CommitLine({
  text,
  counted = false,
}: {
  text: string;
  counted?: boolean;
}): React.JSX.Element {
  const length = commitLineLength(text);
  const over = counted && length > COMMIT_TRAILER_MAX_LENGTH;
  return (
    <li
      data-slot="commit-preview-line"
      data-over={over || undefined}
      className="flex min-w-0 items-baseline gap-[12px]">
      <code className="min-w-0 flex-1 type-mono break-all whitespace-pre-wrap text-foreground max-sm:text-[13px]">
        {text}
      </code>
      {counted ? (
        <span
          data-slot="commit-preview-length"
          title={over ? TOO_LONG_TITLE : undefined}
          className={cn(
            'shrink-0 type-meta tabular-nums max-sm:text-[13px]',
            over ? 'text-destructive' : 'text-hint',
          )}>
          {length}/{COMMIT_TRAILER_MAX_LENGTH}
          {over ? ' · too long' : ''}
        </span>
      ) : null}
    </li>
  );
}

/**
 * The exact lines one member's commits would carry under these settings: the
 * builder's own output, so the preview can never word them differently.
 */
export function GitCommitPreview({
  settings,
  facts,
  example,
}: {
  settings: CommitAttributionSettings;
  facts: CommitMemberFacts;
  example: boolean;
}): React.JSX.Element {
  const identity = commitIdentity(settings, facts);
  return (
    <div
      data-slot="commit-preview"
      className="flex min-w-0 flex-col gap-[6px] px-[14px] py-[10px]">
      <p className="m-0 text-[12.5px] text-muted-foreground max-sm:text-[13px]">
        {example ? 'Example: ' : 'Looks like this for '}
        {facts.memberName}, {facts.teamName}
      </p>
      {identity === null ? (
        <p className="m-0 text-[12.5px] text-muted-foreground max-sm:text-[13px]">
          Nothing is added. A project or a team that names its agents uses the
          name and email below.
        </p>
      ) : (
        <ul className="m-0 flex min-w-0 list-none flex-col gap-[4px] rounded-control bg-accent px-[10px] py-[8px]">
          {identity.authorName === null ? null : (
            <>
              <CommitLine
                text={`Author: ${identity.name} <${identity.address}>`}
              />
              <CommitLine text="Committer: you" />
            </>
          )}
          {identity.trailers.map((line) => (
            <CommitLine key={line} text={line} counted />
          ))}
        </ul>
      )}
      <p className="m-0 text-[12.5px] text-muted-foreground max-sm:text-[13px]">
        For chats started after the change. These names stay in the repository’s
        history.
      </p>
    </div>
  );
}
