import { type ComponentProps, useState } from 'react';

import { ErrorText } from '../components/error-text';
import { McpDialogButton } from '../components/mcp-dialog-button';
import { NoteBox } from '../components/note-box';
import { ValueRowControl, ValueRows } from '../components/ui/value-row';
import {
  McpAllowListControl,
  type McpAllowListControlProps,
} from './mcp-allow-list-control';
import { type MemberRegistry, withNodeSwitches } from './node-mcp-switches';
import type { NodeMcpState } from './use-node-mcp';

type DialogActions = Pick<
  ComponentProps<typeof McpDialogButton>,
  | 'onSetEnabled'
  | 'onSignIn'
  | 'signingIn'
  | 'loginServer'
  | 'loginPanel'
  | 'configActions'
>;

/**
 * A member's MCP row: the servers its profile loads with its own switches laid
 * over them, or the daemon's refusal of its config directory.
 */
export function MemberMcpRow({
  title,
  mcp,
  mcpDisabled,
  registry,
  hint,
  configDir,
  configDirUnavailableReason,
  allowList,
  subject = 'member',
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
  ...actions
}: {
  /** What the servers belong to, as the row and its note name it. */
  subject?: 'member' | 'agent';
  title: string;
  mcp: NodeMcpState;
  mcpDisabled: readonly string[] | undefined;
  /** The member's Geniro servers; absent where the member has none to switch. */
  registry?: MemberRegistry;
  hint: string;
  configDir: string | null;
  configDirUnavailableReason: string | null | undefined;
  /** Drawn only with the CLI's capability; omitted, the member has no allow list to edit. */
  allowList?: Pick<
    McpAllowListControlProps,
    'allowed' | 'capability' | 'onChange'
  >;
  /** The window's open state, held by a screen that opens it from outside; omitted, the row holds its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} & DialogActions): React.JSX.Element {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const setOpen = onControlledOpenChange ?? setOwnOpen;
  return (
    <>
      {mcp.invalidConfigDir === null ? (
        <ValueRows>
          <ValueRowControl label="Connections">
            <McpDialogButton
              variant="chip"
              chipNamesItself={false}
              title={title}
              open={open}
              onOpenChange={setOpen}
              listing={withNodeSwitches(
                mcp.listing,
                mcpDisabled,
                registry?.movedNames,
              )}
              registry={registry}
              loading={mcp.loading}
              hint={hint}
              onRefresh={mcp.refresh}
              {...actions}
            />
          </ValueRowControl>
          {allowList ? (
            <McpAllowListControl
              ariaLabel={`Servers this ${subject} loads`}
              listing={mcp.listing}
              disabled={mcpDisabled}
              {...allowList}
            />
          ) : null}
        </ValueRows>
      ) : (
        <ErrorText id="member-config-dir-error" className="text-xs break-words">
          {mcp.invalidConfigDir}
        </ErrorText>
      )}
      {configDir && configDirUnavailableReason ? (
        <NoteBox aria-label="Config directory" className="text-xs">
          <span className="block">{configDirUnavailableReason}</span>
          <span className="block text-warning">
            This {subject} names {configDir}, which will be ignored when it
            runs.
          </span>
        </NoteBox>
      ) : null}
    </>
  );
}
