import {
  COMMIT_TRAILER_MAX_LENGTH,
  type CommitAttributionSettings,
  commitIdentity,
  commitLineLength,
  type CommitMemberFacts,
} from '../../shared/commit-identity';
import { SettingsGroup } from '../components/settings-group';
import { SettingsPanel } from '../components/settings-panel';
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
      <code className="min-w-0 flex-1 type-mono break-all whitespace-pre-wrap text-foreground">
        {text}
      </code>
      {counted ? (
        <span
          data-slot="commit-preview-length"
          title={over ? TOO_LONG_TITLE : undefined}
          className={cn(
            'shrink-0 type-meta tabular-nums',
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
  const who = `${facts.memberName}, ${facts.teamName}`;
  return (
    <SettingsGroup
      title="Preview"
      note={example ? `${who} · example` : who}
      help="The lines a member of one of your teams would write into a commit under the settings above.">
      <SettingsPanel>
        <div
          data-slot="commit-preview"
          className="flex min-w-0 flex-col gap-[8px] px-[14px] py-[12px]">
          {identity === null ? (
            <p className="m-0 type-description text-muted-foreground">
              Marking is off, so nothing is added. A project or a team that
              turns it on signs with the name and address above.
            </p>
          ) : (
            <ul className="m-0 flex min-w-0 list-none flex-col gap-[6px] p-0">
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
          <p className="m-0 type-description text-muted-foreground">
            Applies to team runs started after the change. The team name becomes
            part of your repository history.
          </p>
        </div>
      </SettingsPanel>
    </SettingsGroup>
  );
}
