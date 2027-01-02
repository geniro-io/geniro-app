import { ChevronDown, Plus, TerminalIcon, X } from 'lucide-react';
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import { primaryKeys } from '../../shared/shortcuts';
import { ColorRenameMenu } from '../components/color-rename-menu';
import { InlineRenameInput } from '../components/inline-rename-input';
import { PanelResizeHandle, usePanelWidth } from '../components/panel-resize';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useElementSize } from '../components/use-element-size';
import {
  MAX_TERMINAL_TAB_NAME,
  type TerminalTab,
  terminalTabLabel,
  type TerminalTabs,
} from './use-terminal-tabs';

const ROOM_ABOVE_PX = 260;

// Split out: xterm and its stylesheet are only worth loading once somebody
// actually opens a terminal.
const TerminalView = lazy(() => import('./terminal-view'));

/**
 * The app's own terminal, one tab per shell: a drawer at the foot of the open
 * chat, and across the bottom of the window on any other view.
 *
 * HIDDEN rather than unmounted while closed: unmounting would end every shell
 * and lose its scrollback, and hiding a panel is not a request to do either.
 */
export function TerminalPanel({
  terminals,
  onNewTab,
  column = null,
  below = null,
}: {
  terminals: TerminalTabs;
  /** Where "+" opens: the shell decides, since it knows the open chat. */
  onNewTab: () => void;
  /** The column the panel stands at the foot of. */
  column?: HTMLElement | null;
  /** What stands under the panel in that column, sharing its height. */
  below?: HTMLElement | null;
}): React.JSX.Element | null {
  const { tabs, activeKey, open } = terminals;
  const [measureColumn, room] = useElementSize<HTMLElement>();
  const [measureBelow, under] = useElementSize<HTMLElement>();
  useLayoutEffect(() => {
    measureColumn(column);
    measureBelow(below);
  }, [column, below, measureColumn, measureBelow]);
  const {
    width: height,
    minWidth,
    maxWidth,
    startResize,
    resizeTo,
  } = usePanelWidth({
    storageKey: 'terminal.panelHeight',
    defaultWidth: 240,
    minWidth: 96,
    maxWidth: 900,
    handleEdge: 'top',
    room:
      room.height === 0
        ? undefined
        : room.height - under.height - ROOM_ABOVE_PX,
  });

  // Nothing until the first tab, and after that HIDDEN rather than unmounted.
  if (tabs.length === 0) {
    return null;
  }

  return (
    <aside
      className={cn(
        'relative flex shrink-0 flex-col border-t border-border bg-background',
        !open && 'hidden',
      )}
      style={{ height }}
      aria-label="Terminal">
      <PanelResizeHandle
        edge="top"
        label="Resize terminal panel"
        onMouseDown={startResize}
        value={height}
        min={minWidth}
        max={maxWidth}
        onResize={resizeTo}
      />
      <div
        data-slot="terminal-body"
        className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-[34px] shrink-0 items-center gap-[4px] px-[8px]">
          <div
            role="group"
            aria-label="Terminals"
            className="flex min-w-0 flex-1 items-center gap-[2px] overflow-x-auto [scrollbar-width:none]">
            {tabs.map((tab) => (
              <TerminalTabButton
                key={tab.key}
                tab={tab}
                active={tab.key === activeKey}
                alone={tabs.length === 1}
                onSelect={() => terminals.selectTab(tab.key)}
                onClose={() => terminals.closeTab(tab.key)}
                onRename={(name) => terminals.renameTab(tab.key, name)}
                onRecolor={(color) => terminals.setTabColor(tab.key, color)}
              />
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="New terminal"
            title="New terminal"
            onClick={onNewTab}>
            <Plus className="size-[14px] shrink-0" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="Hide the terminal panel"
            title={`Hide — the shells keep running (${primaryKeys('terminal')})`}
            onClick={() => terminals.hide()}>
            <ChevronDown className="size-[14px] shrink-0" />
          </Button>
        </div>
        <Suspense fallback={null}>
          {tabs.map((tab) => (
            <TerminalView
              key={tab.key}
              cwd={tab.cwd}
              machineId={tab.machine?.id ?? null}
              shown={open && tab.key === activeKey}
              onEnded={(ending) => {
                // A shell the user worked in closes its tab whatever its code: a
                // bare `exit` or ⌃D returns the LAST command's status. A kill, a
                // shell that never started, or one that died before any input — a
                // broken login rc — keeps the tab, so what went wrong stays readable.
                if (
                  ending.kind === 'exited' &&
                  ending.signal === null &&
                  ending.used
                ) {
                  terminals.closeTab(tab.key);
                } else {
                  terminals.markExited(
                    tab.key,
                    ending.kind === 'exited' ? ending.exitCode : 1,
                  );
                }
              }}
            />
          ))}
        </Suspense>
      </div>
    </aside>
  );
}

/**
 * One tab: its options control, its name, and its close button — siblings
 * rather than nested, since a button inside a button is invalid and a press on
 * the × would select the tab too.
 *
 * The leading control IS the colour, so it is what changes it — the sidebar
 * groups' arrangement — and the same menu carries Rename for a keyboard user;
 * double-clicking the name is the quick path to the same field.
 */
function TerminalTabButton({
  tab,
  active,
  alone,
  onSelect,
  onClose,
  onRename,
  onRecolor,
}: {
  tab: TerminalTab;
  active: boolean;
  /** The only shell: it reads as the panel's title, not as a tab. */
  alone: boolean;
  onSelect: () => void;
  onClose: () => void;
  onRename: (name: string) => void;
  onRecolor: (color: ProfileColor | null) => void;
}): React.JSX.Element {
  const label = terminalTabLabel(tab);
  const [editing, setEditing] = useState(false);
  const nameRef = useRef<HTMLButtonElement | null>(null);

  return (
    <div
      className={cn(
        'group flex h-[26px] shrink-0 items-center gap-[7px] rounded-control pr-[4px] pl-[9px] text-[12px] whitespace-nowrap',
        alone && 'pl-[4px] text-muted-foreground',
        !alone && active && 'bg-accent text-foreground',
        !alone &&
          !active &&
          'text-muted-foreground is-hover:bg-accent/50 is-hover:text-foreground',
      )}>
      <ColorRenameMenu
        color={tab.color}
        onRecolor={onRecolor}
        onRename={() => setEditing(true)}
        ariaLabel={`Options for terminal ${label}`}
        emptyIcon={
          <TerminalIcon aria-hidden="true" className="size-[14px] shrink-0" />
        }
        side="top"
        dotSlot="terminal-tab-color"
      />
      {alone ? (
        <span className="font-semibold text-foreground">Terminal</span>
      ) : null}
      {editing ? (
        <InlineRenameInput
          value={label}
          maxLength={MAX_TERMINAL_TAB_NAME}
          ariaLabel={`Rename terminal ${label}`}
          className="h-[22px] w-32 px-[4px] text-[12px]"
          returnFocus={() => nameRef.current}
          onCommit={(name) => {
            setEditing(false);
            onRename(name);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <button
          ref={nameRef}
          type="button"
          aria-pressed={active}
          title={`${tab.cwd ?? 'Home folder'}${tab.machine === null ? '' : ` on ${tab.machine.name}`} — double-click to rename`}
          onClick={onSelect}
          onDoubleClick={() => setEditing(true)}
          className="flex h-full min-w-0 items-center text-[12px] font-normal outline-none focus-outline">
          <span
            className={cn(
              'max-w-[160px] truncate',
              tab.exitCode !== null && 'line-through',
            )}>
            {label}
          </span>
        </button>
      )}
      <button
        type="button"
        aria-label={`Close terminal ${label}`}
        title="Close — ends this shell"
        onClick={onClose}
        className={cn(
          'flex size-[16px] shrink-0 items-center justify-center rounded-sm text-[12px] font-normal text-muted-foreground is-hover:bg-accent is-hover:text-foreground',
          !active &&
            'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}>
        <X className="size-[12px] shrink-0" />
      </button>
    </div>
  );
}
