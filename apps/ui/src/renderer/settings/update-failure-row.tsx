import type { UpdateEnvironment, UpdateFailure } from '../../shared/contracts';
import {
  manualDownloadUrl,
  updateFailureAdvice,
  updateFailureDetails,
  updateFailureHeadline,
} from '../../shared/update-failure';
import { formatDateTime } from '../chats/relative-time';
import { CopyButton } from '../components/copy-button';
import { SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { redactSecrets } from '../redact-secrets';

function localTime(iso: string): string {
  return formatDateTime(iso) || iso;
}

/**
 * The last update attempt that failed: which step, why, what to do, and the
 * four ways out — Retry, Download manually, Copy details, Open update log.
 */
export function UpdateFailureRow({
  failure,
  environment,
  busy = false,
  remote = false,
  onRetry,
  onOpenLog,
}: {
  failure: UpdateFailure;
  environment: UpdateEnvironment;
  /** An update is running: Retry would only be refused. */
  busy?: boolean;
  /** A paired phone: it can read and copy, but not act on the Mac. */
  remote?: boolean;
  onRetry: () => void;
  onOpenLog: () => void;
}): React.JSX.Element {
  const version =
    failure.toVersion === null
      ? failure.fromVersion
      : `${failure.fromVersion} → ${failure.toVersion}`;
  return (
    <SettingsPanelRow
      label="Last update attempt"
      layout="block"
      description={
        <span data-slot="update-failure-headline" className="text-destructive">
          {updateFailureHeadline(failure)}
        </span>
      }>
      <div className="flex min-w-0 flex-col gap-[6px]">
        <p
          data-slot="update-failure-advice"
          className="m-0 text-[12.5px] leading-[1.45] text-foreground">
          {updateFailureAdvice(failure)}
        </p>
        <p
          data-slot="update-failure-error"
          className="m-0 font-mono text-[11.5px] leading-[1.45] break-words text-muted-foreground">
          {failure.code && !failure.error.includes(failure.code)
            ? `${failure.error} (${failure.code})`
            : failure.error}
        </p>
        <p className="m-0 text-[12px] leading-[1.45] break-words text-muted-foreground">
          {localTime(failure.at)} · Geniro {version} · Log:{' '}
          {environment.logPath}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-[8px]">
        {remote ? null : (
          <Button
            type="button"
            variant="default"
            size="sm"
            busy={busy}
            title="Run the failed step again"
            onClick={onRetry}>
            Retry
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          title="Open the release page with the installer in your browser"
          onClick={() =>
            window.open(
              manualDownloadUrl(failure.toVersion),
              '_blank',
              'noopener',
            )
          }>
          Download manually
        </Button>
        <CopyButton
          text={redactSecrets(updateFailureDetails(failure, environment))}
          label="Copy details"
          showLabel
        />
        {remote ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={environment.logPath}
            onClick={onOpenLog}>
            Open update log
          </Button>
        )}
      </div>
    </SettingsPanelRow>
  );
}
