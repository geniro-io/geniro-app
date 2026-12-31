import { KeyRound, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  ACCESS_KEY_NAME_MAX,
  type AccessKeyInfo,
  type AccessKeyRight,
  type AccessKeysState,
  type CreatedAccessKey,
} from '../../shared/access-keys';
import { formatRelativeTime } from '../chats/relative-time';
import { ConfirmDialog } from '../components/confirm-dialog';
import { CopyButton } from '../components/copy-button';
import { EmptyState } from '../components/empty-state';
import { FormErrorSlot } from '../components/form-error-slot';
import { LiveInput } from '../components/live-text-fields';
import { useLiveValueFact, useOwnLiveValue } from '../components/live-value';
import { DataState } from '../components/load-state';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import {
  SettingsList,
  SettingsPanel,
  SettingsPanelRow,
} from '../components/settings-panel';
import { isTypedText } from '../components/typed-text';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { Label } from '../components/ui/label';
import { Row, RowText } from '../components/ui/row';
import { SegmentedControl } from '../components/ui/segmented-control';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';
import { isGuestDevice } from '../remote/remote-session';
import { ACCESS_KEYS_HELP, ACCESS_KEYS_SETTINGS } from './catalog/access-keys';
import { settingRow } from './settings-catalog';

const RIGHT_WORDS: Record<AccessKeyRight, string> = {
  read: 'Read',
  run: 'Run chats',
};
const RIGHTS = (['read', 'run'] as const).map((id) => ({
  id,
  label: RIGHT_WORDS[id],
}));
const RIGHT_NOTES: Record<AccessKeyRight, string> = {
  read: 'It sees every chat here and what is said in it, and changes nothing.',
  run: 'It can run commands on this Mac through your agents. Give it only to a program you trust as yourself.',
};

/**
 * Settings → Access keys: what programs of the user's own hold
 * to use chats here. A paired phone lists and revokes, and makes none.
 */
export function AccessKeys({
  guest = isGuestDevice(),
}: {
  guest?: boolean;
}): React.JSX.Element {
  const [state, setState] = useState<AccessKeysState | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<AccessKeyInfo | null>(null);

  const read = useLatestCallback((): void => {
    window.geniro.getAccessKeys().then(
      (next) => {
        setState(next);
        setReadError(null);
      },
      (failure: unknown) => setReadError(describeDaemonError(failure)),
    );
  }, []);
  useEffect(() => {
    read();
    // When a key was last used changes without a press here.
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [read]);

  const newKey = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => setCreating(true)}>
      <Plus aria-hidden="true" className="size-[14px] shrink-0" />
      New key
    </Button>
  );

  return (
    <SettingsGroups>
      <SettingsGroup
        title={ACCESS_KEYS_SETTINGS.keys.label}
        settingId={ACCESS_KEYS_SETTINGS.keys.id}
        help={ACCESS_KEYS_HELP.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
        actions={
          !guest && state !== null && state.keys.length > 0 ? newKey : undefined
        }>
        <DataState
          what="access keys"
          data={state}
          error={readError}
          loading="Loading access keys…"
          onRetry={read}>
          {({ keys }) =>
            keys.length === 0 ? (
              <SettingsPanel>
                <EmptyState
                  icon={<KeyRound className="size-[18px]" />}
                  heading="No access keys yet"
                  actions={guest ? undefined : newKey}>
                  Your own programs and scripts use chats here with a key.
                </EmptyState>
              </SettingsPanel>
            ) : (
              <SettingsList aria-label="Access keys">
                {keys.map((key) => (
                  <KeyRow
                    key={key.id}
                    accessKey={key}
                    onRevoke={() => setRevoking(key)}
                  />
                ))}
              </SettingsList>
            )
          }
        </DataState>
        {guest && state !== null ? (
          <p className="m-0 px-[14px] text-[12.5px] leading-[1.45] text-muted-foreground max-sm:text-[13px]">
            New keys are made in Geniro on your Mac.
          </p>
        ) : null}
      </SettingsGroup>
      {guest || state === null || state.keys.length === 0 ? null : (
        <ForPrograms state={state} />
      )}
      {creating ? (
        <NewKeyDialog onCreated={setState} onClose={() => setCreating(false)} />
      ) : null}
      {revoking === null ? null : (
        <RevokeKey
          accessKey={revoking}
          onRevoked={(next) => {
            setState(next);
            setRevoking(null);
          }}
          onClose={() => setRevoking(null)}
        />
      )}
    </SettingsGroups>
  );
}

/** Where a program finds this Geniro, and the line that puts the command in a terminal. */
function ForPrograms({
  state: { url, problem, commandFolder },
}: {
  state: AccessKeysState;
}): React.JSX.Element | null {
  if (url === null && problem === null) {
    return null;
  }
  return (
    <SettingsGroup title="For your programs">
      <SettingsPanel>
        <SettingsPanelRow
          {...settingRow(ACCESS_KEYS_SETTINGS.address)}
          layout="block"
          error={problem ?? undefined}>
          {url === null ? null : <Code text={url} label="Copy the address" />}
        </SettingsPanelRow>
        {commandFolder === null ? null : (
          <SettingsPanelRow
            {...settingRow(ACCESS_KEYS_SETTINGS.command)}
            layout="block">
            <Code
              text={`export PATH="$PATH:${commandFolder}"`}
              label="Copy the line"
            />
          </SettingsPanelRow>
        )}
      </SettingsPanel>
    </SettingsGroup>
  );
}

function KeyRow({
  accessKey: { name, right, lastUsedAt },
  onRevoke,
}: {
  accessKey: AccessKeyInfo;
  onRevoke: () => void;
}): React.JSX.Element {
  return (
    <li data-slot="access-key-row">
      <Row
        gap={3}
        className="min-h-[54px] px-[14px] py-[8px] max-sm:min-h-[60px]">
        <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <RowText
            wrapOnPhone
            title={name}
            className="block text-[13px] font-medium max-sm:text-[15px]">
            {name}
          </RowText>
          <RowText className="block text-[12.5px] text-muted-foreground max-sm:text-[13px]">
            {RIGHT_WORDS[right]} ·{' '}
            {lastUsedAt === null
              ? 'never used'
              : `used ${formatRelativeTime(lastUsedAt)}`}
          </RowText>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="shrink-0 max-sm:h-touch"
          aria-label={`Revoke ${name}`}
          onClick={onRevoke}>
          Revoke
        </Button>
      </Row>
    </li>
  );
}

function Code({
  text,
  label,
}: {
  text: string;
  label: string;
}): React.JSX.Element {
  return (
    <span className="flex w-full min-w-0 items-center gap-[6px] rounded-md bg-accent py-[4px] pr-[4px] pl-[10px]">
      <code title={text} className="type-mono min-w-0 flex-1 truncate">
        {text}
      </code>
      <CopyButton text={text} label={label} />
    </span>
  );
}

function NewKeyDialog({
  onCreated,
  onClose,
}: {
  onCreated: (state: AccessKeysState) => void;
  onClose: () => void;
}): React.JSX.Element {
  const name = useOwnLiveValue('');
  const [right, setRight] = useState<AccessKeyRight>('read');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAccessKey | null>(null);
  const ready = useLiveValueFact(name, (text) => text.trim() !== '');

  const create = async (): Promise<void> => {
    setBusy(true);
    setFailure(null);
    try {
      const made = await window.geniro.createAccessKey(
        name.get().trim(),
        right,
      );
      setCreated(made);
      onCreated(made.state);
    } catch (error) {
      setFailure(describeDaemonError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      closeHeld={busy}
      holdsText={() => created === null && isTypedText(name.get())}
      title={created === null ? 'New access key' : 'Copy the key now'}
      className="max-w-[400px]">
      {created === null ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !busy) {
              void create();
            }
          }}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="access-key-name">Name</Label>
            <LiveInput
              id="access-key-name"
              text={name}
              maxLength={ACCESS_KEY_NAME_MAX}
              placeholder="Nightly script"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <SegmentedControl
              ariaLabel="What the key allows"
              options={RIGHTS}
              value={right}
              onSelect={setRight}
            />
            <p className="min-h-[34px] text-[12px] leading-[17px] text-muted-foreground">
              {RIGHT_NOTES[right]}
            </p>
          </div>
          <FormErrorSlot>{failure}</FormErrorSlot>
          <div
            data-keyboard-actions=""
            className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready} busy={busy}>
              Create key
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] leading-[1.5] text-muted-foreground">
            Geniro keeps only its fingerprint and cannot show it again.
          </p>
          <Code text={created.secret} label="Copy the key" />
          <div className="flex justify-end border-t border-border pt-3">
            <Button type="button" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function RevokeKey({
  accessKey,
  onRevoked,
  onClose,
}: {
  accessKey: AccessKeyInfo;
  onRevoked: (state: AccessKeysState) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open
      busy={busy}
      error={error}
      title={`Revoke ${accessKey.name}?`}
      confirmLabel="Revoke"
      busyLabel="Revoking…"
      onCancel={onClose}
      onConfirm={() => {
        setBusy(true);
        window.geniro
          .revokeAccessKey(accessKey.id)
          .then(onRevoked, (failure: unknown) => {
            setError(describeDaemonError(failure));
            setBusy(false);
          });
      }}>
      Every program that uses it loses these chats at once, and the key cannot
      be brought back. The chats it started stay.
    </ConfirmDialog>
  );
}
