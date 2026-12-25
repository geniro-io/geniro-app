import { FolderPlus, Plus } from 'lucide-react';
import { useContext, useEffect, useRef } from 'react';

import {
  type CliAccount,
  type CliDetection,
  type CliKind,
  type ConfigProfile,
  MAX_CONFIG_PROFILE_NAME,
  MAX_CONFIG_PROFILES,
  PROFILE_COLORS,
  type ProfileColor,
} from '../../shared/contracts';
import { AgentIdentityContext, agentShortName } from '../agent-identity';
import { shortenPath } from '../chats/directory-select';
import { AccountButton } from '../components/account-button';
import { AccountCaption } from '../components/account-caption';
import { KeychainUnreadableNote } from '../components/keychain-unreadable-note';
import { LiveInput } from '../components/live-text-fields';
import { useOwnLiveValue } from '../components/live-value';
import { RowActionsMenu } from '../components/row-actions-menu';
import {
  SIGN_IN_AGAIN,
  SIGN_OUT,
  signedInMenu,
} from '../components/signed-in-menu';
import { StatusDot } from '../components/status-dot';
import { Button } from '../components/ui/button';
import { PALETTE_LABEL } from '../components/ui/palette';
import { PaletteDot } from '../components/ui/palette-dot';
import { Select } from '../components/ui/select';
import { cn } from '../components/ui/utils';
import { randomId } from '../random-id';
import { ON_YOUR_MAC } from '../remote/on-your-mac';
import { isRemoteRuntime } from '../remote/remote-session';

/** An edit of one CLI's configurations, made on the list as it is stored when it is written. */
export type ConfigProfileEdit = (
  own: readonly ConfigProfile[],
) => ConfigProfile[];

/** The whole list with one CLI's configurations edited. */
export function withAgentProfiles(
  profiles: readonly ConfigProfile[],
  agent: CliKind,
  edit: ConfigProfileEdit,
): ConfigProfile[] {
  return [
    ...profiles.filter((profile) => profile.agent !== agent),
    ...edit(profiles.filter((profile) => profile.agent === agent)),
  ];
}

/** Whether this Mac has the CLI's program, whatever it answered about its version. */
export function hasCliProgram(
  clis: readonly CliDetection[] | null | undefined,
  kind: CliKind,
): boolean {
  return clis?.some((cli) => cli.kind === kind && cli.path !== null) === true;
}

/**
 * The user's named agent configurations, as a list they can keep in order.
 *
 * A config directory is the profile a CLI runs as — its credentials, its
 * plugins, its history — and until now the app could only ever point a run at
 * one BY PATH. A user with three accounts picked between
 * `/Users/x/.claude-work`, `/Users/x/.claude-personal` and `/Users/x/.claude-lab`
 * by reading their tails. This is where a directory gets a name in the user's
 * own words and a colour that makes it recognisable without reading at all.
 *
 * It is drawn INSIDE each agent's own card in Settings rather than as a
 * section of its own — asked for there ("should be in claude settings menu"),
 * and it is the same rule every other agent-specific switch on a card
 * follows: whatever is true of one CLI lives on that CLI's card, or a reader
 * looking for what they can change about it finds half of it under a heading
 * that names a topic. Rendered on every card whose CLI can actually take a
 * config directory (`GET /v1/capabilities` `configDirs[].unavailableReason
 * === null`) — never allowlisted by name, so a CLI gaining the mechanism gets
 * this list with no edit here.
 *
 * Every edit PERSISTS AT ONCE through `onChange` — there is no Save button and
 * no draft. The card it sits in says "Changes are saved automatically", and a
 * list of four fields is not a form worth a commit step. The NAME is the one
 * field that commits on blur rather than per keystroke, which is what keeps a
 * rename from writing settings.json once per letter.
 */
export function ConfigProfileList({
  agent,
  installed,
  profiles,
  onChange,
  onPickDirectory,
  onSignIn: signIn,
  onSignOut: signOut,
  onCreateNew: createNew,
  signingIn = null,
  busy = false,
  logins = {},
  unreadable = [],
  accounts = {},
  compact = false,
}: {
  /**
   * The CLI this list's rows belong to — stamped onto every profile this list
   * creates, since a profile is offered to its own CLI alone (a claude
   * directory handed to codex as `CODEX_HOME` is a signed-out codex writing
   * its files into the claude profile).
   */
  agent: CliKind;
  /** Whether this Mac has the CLI: without it no row offers to sign in or out. */
  installed: boolean;
  /** Already narrowed to {@link agent}'s own — the caller filters the whole list. */
  /** The short form onboarding draws: the rows alone, its own row carrying Add profile ({@link addConfigProfile}). */
  compact?: boolean;
  profiles: readonly ConfigProfile[];
  /**
   * An edit of the entry `id` names. An EDIT rather than the finished list:
   * the list drawn here may be older than the stored one, and writing it whole
   * would erase what another screen or device added since.
   */
  onChange: (id: string, edit: ConfigProfileEdit) => void;
  /**
   * Open the OS directory picker; resolves to null when the user cancels.
   *
   * The caller's, because it is an IPC round trip and this component is a
   * rendering of a list. Absent is not a case: a profile is a directory, so a
   * list that could not choose one would be unusable, and the caller always has
   * the channel.
   */
  onPickDirectory: () => Promise<string | null>;
  /**
   * Sign this configuration's ACCOUNT in, and out.
   *
   * A config directory is where the CLI keeps its credentials, so an account
   * lapses PER PROFILE — and until these existed the app's only sign-in was the
   * card's own, which passes no directory and therefore always reached the
   * default profile. A user whose second account expired could not repair it
   * from the app at all; the cure was a terminal with `CLAUDE_CONFIG_DIR` set.
   * That is the whole reason this pair is on the ROW rather than being a
   * profile picker beside one global Sign in button: the row already names the
   * account, so the control belongs to it.
   *
   * Omitted where the caller has no daemon to ask — the same rule
   * `AgentConfigList` follows, and it renders nothing rather than a control
   * that could only report its own inability.
   */
  onSignIn?: (dir: string) => void;
  onSignOut?: (dir: string) => void;
  /**
   * Start a configuration geniro makes the folder for, signing in there. Absent
   * where there is no daemon to sign in through.
   */
  onCreateNew?: () => void;
  /**
   * The profile whose sign-in has been ASKED for and not yet answered.
   *
   * The daemon holds that reply until the CLI prints its URL (measured at ~4s),
   * so without this the row sits unchanged while a browser tab opens behind the
   * window — the defect `CliLoginController.starting` exists to cover, reaching
   * one more surface.
   */
  signingIn?: string | null;
  /**
   * Whether ANY sign-in owns this card right now — the starting window above,
   * or a flow the progress panel is already showing.
   *
   * Separate from {@link signingIn} because the two answer different questions:
   * that one says which ROW to spin, this one says that no second sign-in may
   * begin. One sign-in runs at a time by design — two browser challenges are
   * indistinguishable once open, and the second invalidates the first — and a
   * sign-in to the DEFAULT profile carries a null directory, so `signingIn`
   * alone could never disable these rows during it.
   */
  busy?: boolean;
  /**
   * Whether each configuration's account is signed in, keyed by directory —
   * the CLI's own answer (`CliDetection.profileLogins`), `null` or absent when
   * it could not be asked.
   *
   * What lets a row offer ONE verb, rather than Sign in AND Sign out side by
   * side as two near-identical arrow icons that leave the user to guess.
   * An unknown answer offers Sign in: re-authenticating a signed-in account is
   * harmless, while offering only Sign out to a lapsed one leaves no cure.
   */
  logins?: Readonly<Record<string, boolean | null>>;
  /** The directories whose saved login macOS did not give (`CliDetection.unreadableProfiles`). */
  unreadable?: readonly string[];
  /** Which account each signed-in configuration holds, keyed by directory (`CliDetection.profileAccounts`). */
  accounts?: Readonly<Record<string, CliAccount | null>>;
}): React.JSX.Element {
  const onSignIn = installed ? signIn : undefined;
  const onSignOut = installed ? signOut : undefined;
  const onCreateNew = installed ? createNew : undefined;
  const replace = (id: string, patch: Partial<ConfigProfile>): void => {
    onChange(id, (own) =>
      own.map((profile) =>
        profile.id === id ? { ...profile, ...patch } : profile,
      ),
    );
  };

  const add = (): Promise<void> =>
    addConfigProfile(agent, profiles, onPickDirectory, onChange);
  const agentName = agentShortName(useContext(AgentIdentityContext), agent);
  const macOnly = isRemoteRuntime();

  return (
    <div data-slot="config-profiles" className="flex flex-col gap-[8px]">
      {profiles.length === 0 ? null : (
        <ul className="m-0 flex list-none flex-col p-0">
          {profiles.map((profile) => {
            const loggedIn = logins[profile.dir] ?? null;
            const refused = unreadable.includes(profile.dir);
            const problem = refused
              ? 'Sign-in unavailable'
              : loggedIn === false
                ? 'Not signed in'
                : null;
            const menu = [
              ...(loggedIn === true
                ? signedInMenu({
                    name: agent,
                    busy,
                    canSignIn: onSignIn !== undefined,
                    canSignOut: onSignOut !== undefined,
                  })
                : []),
              {
                value: 'remove',
                label: 'Remove',
                tone: 'destructive' as const,
                disabled: busy,
              },
            ];
            return (
              <li
                key={profile.id}
                data-slot="config-profile-row"
                className="flex min-w-0 flex-col first:border-t-0 border-t border-border">
                {/* One centre line on every width: the directory gives way with an
                    ellipsis, the identity at its start (the name) and its state at
                    its end stay whole. */}
                <div className="flex min-h-[40px] min-w-0 items-center gap-[9px] text-[12.5px]">
                  {/* The app's ONE dropdown — never a native `<select>`, whose OS
                    menu ignores every token and cannot draw a swatch at all. The
                    dot is the colour; its NAME rides the menu and the label the
                    screen reader hears. A fixed cell, so the names after it line
                    up on every row. */}
                  <Select
                    aria-label={`Colour for ${profile.name} (${PALETTE_LABEL[profile.color]})`}
                    title="The colour that marks this configuration wherever it is picked."
                    value={profile.color}
                    variant="ghost"
                    className="w-[24px] shrink-0 justify-start px-0"
                    leadingIcon={<PaletteDot color={profile.color} size="sm" />}
                    triggerLabel=""
                    groups={[
                      {
                        label: 'Colour',
                        items: PROFILE_COLORS.map((color) => ({
                          value: color,
                          label: PALETTE_LABEL[color],
                          icon: <PaletteDot color={color} size="lg" />,
                        })),
                      },
                    ]}
                    onValueChange={(color) =>
                      replace(profile.id, { color: color as ProfileColor })
                    }
                  />
                  <ProfileNameField
                    profile={profile}
                    onRename={(name) => replace(profile.id, { name })}
                  />
                  {/* The path is the identity and cannot be typed — a hand-edited
                    one is a directory that may not exist, and the picker is the
                    only thing that can answer that. Pressing it re-picks, on the
                    Mac; a paired phone only reads it. */}
                  {macOnly ? (
                    <span className={PATH_CLASS} title={profile.dir}>
                      <DirectoryPath path={shortenPath(profile.dir, 2)} />
                    </span>
                  ) : (
                    <button
                      type="button"
                      title={`${profile.dir} — press to point this configuration somewhere else`}
                      aria-label={`Change the directory for ${profile.name}`}
                      className={cn(
                        PATH_CLASS,
                        'rounded-md is-hover:bg-accent is-hover:text-muted-foreground',
                      )}
                      onClick={() => {
                        void onPickDirectory().then((dir) => {
                          if (
                            dir !== null &&
                            !isListed(profiles, dir, profile.id)
                          ) {
                            replace(profile.id, { dir });
                          }
                        });
                      }}>
                      <DirectoryPath path={shortenPath(profile.dir, 2)} />
                    </button>
                  )}
                  {problem !== null ? (
                    <span
                      data-slot="config-login-state"
                      className="shrink-0 max-sm:hidden">
                      <StatusDot tone="warn" word={problem} />
                    </span>
                  ) : null}
                  {/* A new sign-in would be saved in the same Keychain and fail the same way. */}
                  {loggedIn === true || refused ? null : (
                    <AccountButton
                      account={profile.name}
                      loggedIn={loggedIn}
                      signingIn={signingIn === profile.dir}
                      busy={busy}
                      onSignIn={
                        onSignIn ? () => onSignIn(profile.dir) : undefined
                      }
                    />
                  )}
                  <RowActionsMenu
                    label={`Actions for ${profile.name}`}
                    items={menu}
                    onSelect={(value) => {
                      if (value === SIGN_IN_AGAIN) {
                        onSignIn?.(profile.dir);
                        return;
                      }
                      if (value === SIGN_OUT) {
                        onSignOut?.(profile.dir);
                        return;
                      }
                      onChange(profile.id, (own) =>
                        own.filter((row) => row.id !== profile.id),
                      );
                    }}
                  />
                </div>
                {loggedIn === true ? (
                  <AccountCaption
                    account={accounts[profile.dir]}
                    className="-mt-[6px] pb-[6px] pl-[39px]"
                  />
                ) : null}
                {/* A phone has no room for the state on the row's line. */}
                {problem !== null ? (
                  <span
                    data-slot="config-login-state-caption"
                    className="-mt-[6px] pb-[6px] pl-[39px] sm:hidden">
                    <StatusDot tone="warn" word={problem} />
                  </span>
                ) : null}
                {refused ? (
                  <KeychainUnreadableNote
                    agent={agentName}
                    className="pb-[6px] pl-[39px]"
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Withheld at the cap rather than failing on press: the write would be
          refused by the schema and the user would be told nothing. */}
      {!compact && profiles.length < MAX_CONFIG_PROFILES ? (
        <div className="-ml-[8px] flex flex-wrap gap-[4px]">
          {onCreateNew ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-fit max-sm:h-touch"
              disabled={busy}
              title={`Makes a new folder for ${agentName} in Geniro's data folder and opens the ${agentName} sign-in there, in your browser.`}
              onClick={onCreateNew}>
              <Plus className="size-[14px] shrink-0" />
              Sign in to a new configuration
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-fit max-sm:h-touch"
            disabled={macOnly}
            caption={macOnly ? ON_YOUR_MAC : undefined}
            title={
              macOnly
                ? undefined
                : `Choose a folder ${agentName} already uses as a configuration and add it to this list.`
            }
            onClick={() => void add()}>
            <FolderPlus className="size-[14px] shrink-0" />
            {onCreateNew ? 'Add existing folder' : 'Add configuration'}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Whether some OTHER entry already stands for this directory.
 *
 * The DIRECTORY is the identity, so the same one twice would be two names for
 * one account with nothing able to say which a run was using. Both ways of
 * setting one go through this — adding a new entry and re-pointing an
 * existing one — because an invariant enforced on one of two paths is not an
 * invariant. `exceptId` is what lets a row be re-picked onto the folder it is
 * already on without refusing itself. Silently ignoring the pick is the right
 * refusal: the list is already showing that folder.
 */
function isListed(
  profiles: readonly ConfigProfile[],
  dir: string,
  exceptId?: string,
): boolean {
  return profiles.some(
    (profile) => profile.dir === dir && profile.id !== exceptId,
  );
}

/**
 * Picks a folder and adds it to {@link profiles} as a new entry, unless it is
 * already listed or the list is full. The folder's own last segment names it
 * (`.claude-work` → `claude-work`): a blank name would fail the schema's
 * `min(1)` on the very next write.
 */
export async function addConfigProfile(
  agent: CliKind,
  profiles: readonly ConfigProfile[],
  onPickDirectory: () => Promise<string | null>,
  onChange: (id: string, edit: ConfigProfileEdit) => void,
): Promise<void> {
  const dir = await onPickDirectory();
  if (
    dir === null ||
    isListed(profiles, dir) ||
    profiles.length >= MAX_CONFIG_PROFILES
  ) {
    return;
  }
  const added = newConfigProfile(agent, defaultName(dir), dir, profiles.length);
  onChange(added.id, (own) =>
    isListed(own, dir) ? [...own] : [...own, added],
  );
}

/**
 * A new list entry. The colour is cycled by how many the CLI already has, so
 * three added in a row are told apart without touching the colour picker.
 */
export function newConfigProfile(
  agent: CliKind,
  name: string,
  dir: string,
  existingOfAgent: number,
): ConfigProfile {
  return {
    id: randomId(),
    agent,
    name,
    dir,
    color: PROFILE_COLORS[existingOfAgent % PROFILE_COLORS.length]!,
  };
}

/**
 * The name a freshly added configuration opens on — the directory's own last
 * segment, with a leading dot dropped.
 *
 * `.claude-work` is a hidden folder and `claude-work` is what the user calls
 * it; the dot is a filesystem convention, not part of the name. A path that
 * ends in a separator (or is one) has no segment to take, and falls back to a
 * word rather than to the empty string the schema would refuse.
 */
export function defaultName(dir: string): string {
  const leaf = dir.split('/').filter(Boolean).at(-1) ?? '';
  const trimmed = leaf.startsWith('.') ? leaf.slice(1) : leaf;
  return (trimmed === '' ? 'Configuration' : trimmed).slice(
    0,
    MAX_CONFIG_PROFILE_NAME,
  );
}

const PATH_CLASS =
  'type-mono flex min-w-0 flex-1 items-center gap-[6px] px-[6px] py-[2px] text-left text-hint';

/**
 * A configuration's folder with its last segment always whole: the head gives
 * way with an ellipsis, so the end that says which folder it is stays shown.
 */
function DirectoryPath({ path }: { path: string }): React.JSX.Element {
  const cut = path.lastIndexOf('/');
  const head = cut > 0 ? path.slice(0, cut) : '';
  const tail = cut > 0 ? path.slice(cut) : path;
  return (
    <span data-slot="config-dir" className="flex min-w-0">
      <span className="min-w-0 shrink-[1000] truncate">{head}</span>
      <span className="min-w-0 truncate">{tail}</span>
    </span>
  );
}

function ProfileNameField({
  profile,
  onRename,
}: {
  profile: ConfigProfile;
  onRename: (name: string) => void;
}): React.JSX.Element {
  const text = useOwnLiveValue(profile.name);
  const shown = useRef(profile.name);
  useEffect(() => {
    if (shown.current !== profile.name) {
      shown.current = profile.name;
      text.set(profile.name);
    }
  }, [profile.name, text]);
  return (
    <LiveInput
      aria-label={`Name for ${shortenPath(profile.dir)}`}
      title="The name shown when you pick this configuration for a chat. Saved when you leave the field."
      className="h-[26px] w-[112px] shrink-0 truncate border-transparent bg-transparent px-[6px] text-[12.5px] font-medium shadow-none hover:bg-accent max-sm:w-[104px]"
      maxLength={MAX_CONFIG_PROFILE_NAME}
      text={text}
      onBlur={() => {
        const typed = text.get().trim();
        // An emptied name is a REVERT, not a save: the schema refuses
        // one, so writing it would fail the whole patch and lose the
        // rest of the list with it.
        if (typed === '') {
          text.set(profile.name);
          return;
        }
        text.set(typed);
        if (typed !== profile.name) {
          onRename(typed);
        }
      }}
    />
  );
}
