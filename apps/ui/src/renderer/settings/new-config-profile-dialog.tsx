import { LogIn } from 'lucide-react';
import { useContext, useEffect, useState } from 'react';

import { type CliKind, MAX_CONFIG_PROFILE_NAME } from '../../shared/contracts';
import { AgentIdentityContext, agentShortName } from '../agent-identity';
import { Field } from '../components/field';
import { HelpHint } from '../components/help-hint';
import { LiveInput } from '../components/live-text-fields';
import {
  type LiveValue,
  useLiveValueFact,
  useOwnLiveValue,
} from '../components/live-value';
import { isTypedText } from '../components/typed-text';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { OptionList } from '../components/ui/option-list';
import { Spinner } from '../components/ui/spinner';
import {
  collectMcpServerChoices,
  type McpServerChoice,
  type McpSource,
  type McpSourceDocument,
} from './new-config-profile';

export interface NewConfigProfileRequest {
  name: string;
  servers: readonly McpServerChoice[];
}

type ServerListing =
  | { state: 'loading' }
  | {
      state: 'ready';
      choices: McpServerChoice[];
      unreadable: string[];
      shared: boolean;
    };

/**
 * Names a new configuration of one CLI, offers the MCP servers its other
 * configurations define, and hands both to `onCreate`, which makes the folder
 * and starts that CLI's sign-in in it.
 */
export function NewConfigProfileDialog({
  agent,
  open,
  sources,
  readSource,
  onCreate,
  onClose,
}: {
  agent: CliKind;
  open: boolean;
  /** The configurations to offer servers from, the CLI's default first. */
  sources: readonly McpSource[];
  readSource: (source: McpSource) => Promise<McpSourceDocument>;
  onCreate: (request: NewConfigProfileRequest) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  const agentName = agentShortName(useContext(AgentIdentityContext), agent);
  const name = useOwnLiveValue('');
  const [listing, setListing] = useState<ServerListing>({ state: 'loading' });
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    name.set('');
    setPicked([]);
    setError(null);
    setCreating(false);
    setListing({ state: 'loading' });
    let live = true;
    void collectMcpServerChoices(sources, readSource).then((result) => {
      if (live) {
        setListing({ state: 'ready', ...result });
      }
    });
    return () => {
      live = false;
    };
  }, [open, sources, readSource, name]);

  const choices = listing.state === 'ready' ? listing.choices : [];

  const submit = async (): Promise<void> => {
    const trimmed = name.get().trim();
    if (trimmed === '' || creating) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      await onCreate({
        name: trimmed,
        servers: choices.filter((choice) => picked.includes(choice.name)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setCreating(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      closeHeld={creating}
      holdsText={() => isTypedText(name.get())}
      title={`Add a ${agentName} account`}
      className="max-w-lg">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}>
        <p className="text-sm text-muted-foreground">
          You sign in in your browser. Geniro keeps this account in a folder of
          its own, apart from your others.
        </p>
        <Field
          label="Name"
          htmlFor="new-config-profile-name"
          help="You see it when you pick the account for a chat. You can rename it later.">
          <LiveInput
            id="new-config-profile-name"
            text={name}
            maxLength={MAX_CONFIG_PROFILE_NAME}
            placeholder="Work, Personal, Client…"
          />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-sm font-medium">
            Connections to bring along
            <HelpHint subject="Connections to bring along">
              <p>
                Connections are services {agentName} can use, set up in its own
                settings. A new account starts without any of them.
              </p>
              <p className="text-muted-foreground">
                Ticked ones are copied from your other {agentName} accounts. One
                the new account already has is never overwritten. Some carry
                secret keys, and those are copied too.
              </p>
            </HelpHint>
          </span>
          {listing.state === 'loading' ? (
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Spinner className="size-3.5 text-current" />
              Reading your other accounts…
            </span>
          ) : listing.state === 'ready' && listing.shared ? (
            <span
              data-slot="mcp-servers-shared"
              className="text-sm text-muted-foreground">
              All {agentName} accounts share their connections, so the new one
              has them already.
            </span>
          ) : choices.length === 0 ? (
            <span
              data-slot="no-mcp-servers"
              className="text-sm text-muted-foreground">
              Your other {agentName} accounts have no connections.
            </span>
          ) : (
            <OptionList
              label="Connections"
              arity="many"
              options={choices.map((choice) => choice.name)}
              details={choices.map((choice) =>
                choice.carriesKeys
                  ? `From ${choice.from} · copies its keys too`
                  : `From ${choice.from}`,
              )}
              selected={picked}
              disabled={creating}
              onPick={(server) =>
                setPicked((prev) =>
                  prev.includes(server)
                    ? prev.filter((entry) => entry !== server)
                    : [...prev, server],
                )
              }
            />
          )}
          {listing.state === 'ready' && listing.unreadable.length > 0 ? (
            <span className="text-xs text-muted-foreground">
              Could not read {listing.unreadable.join(', ')}.
            </span>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div data-keyboard-actions="" className="flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={creating}
            title="Closes this without creating anything."
            onClick={onClose}>
            Cancel
          </Button>
          <CreateButton agentName={agentName} name={name} creating={creating} />
        </div>
      </form>
    </Dialog>
  );
}

function CreateButton({
  agentName,
  name,
  creating,
}: {
  agentName: string;
  name: LiveValue<string>;
  creating: boolean;
}): React.JSX.Element {
  const empty = useLiveValueFact(name, (text) => text.trim() === '');
  return (
    <Button
      type="submit"
      busy={creating}
      disabled={!creating && empty}
      title={`Copies the ticked connections, then opens the ${agentName} sign-in in your browser.`}>
      <LogIn aria-hidden="true" className="size-3.5" />
      Create and sign in
    </Button>
  );
}
