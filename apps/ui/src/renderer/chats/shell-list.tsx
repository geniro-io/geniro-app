import { SquareTerminal } from 'lucide-react';

import { ConfirmActionButton } from '../components/confirm-action-button';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { BlockStateMark, type BlockStatus, WorkRow } from './block-shell';
import { formatElapsed, useSecondsTick } from './live-row';
import type { ShellRun, ShellStatus } from './shell-activity';

/**
 * The shells an agent has running, rendered — the panel's answer to "what is
 * this thing doing to my machine right now".
 *
 * Every row is LIVE by construction: `groupRunningShells` hands over only the
 * shells nothing has settled, and the transcript is where a finished command
 * and its output already live. So there is no settled variant of this list and
 * no fold over one — the section simply disappears when the last command comes
 * back, which is the honest reading of an empty answer.
 */

/**
 * How tall the list may get before it scrolls itself.
 *
 * The same bound, and the same reason, as the task list beside it: the panel
 * has ONE scroller over every agent card, so a fan-out running eight commands
 * at once would not overflow anything — it would make its own card that tall
 * and push the next agent a screen down. 12rem is about six rows.
 */
const PANEL_LIST_MAX_HEIGHT = 'max-h-48';

/** The glyph that marks a shell, wherever one is summarized. */
export function ShellIcon({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <SquareTerminal
      aria-hidden="true"
      className={cn('size-3 shrink-0', className)}
    />
  );
}

/**
 * One running command, on ONE LINE: what it is, whether it outlives the turn,
 * and how long it has been going.
 *
 * The row carries the TERMINAL GLYPH rather than a spinner, and that is what
 * pays for the heading this list no longer has (see {@link ShellRows}): a
 * reader scanning the panel's three bands has to be able to tell commands from
 * tasks without a caption over them, and a monospace string alone does not say
 * it. The spinner it replaced said only "running", which is true of every row
 * here by construction and was therefore the same mark repeated N times — while
 * the clock beside it is already moving, so nothing about liveness is lost.
 *
 * It owns that clock — see {@link useSecondsTick}. Handed an elapsed number
 * from above, every tick would re-render the whole panel, and the panel holds
 * every agent of the run.
 */
/** A command's state as the work block draws every state: a shell's words. */
const BLOCK_STATUS_OF_SHELL: Record<ShellStatus, BlockStatus> = {
  running: 'running',
  completed: 'done',
  failed: 'error',
  killed: 'stopped',
};

function ShellRow({
  shell,
  agentName = null,
  leftRunning = null,
  onOpen,
  onKill,
}: {
  shell: ShellRun;
  /**
   * The sentence saying this detached command outlived the call that started
   * it, or null while that call is still going (or there is none). It is the
   * row's detail word, `left running`, and its tooltip.
   */
  leftRunning?: string | null;
  /**
   * WHOSE command this is, when the list mixes several agents' — a team's.
   *
   * Null everywhere the answer is already known: the agents panel draws this
   * band inside one agent's card, and a 1:1 chat has one agent.
   */
  agentName?: string | null;
  onOpen?: (shell: ShellRun) => void;
  onKill?: (shell: ShellRun) => void | Promise<void>;
}): React.JSX.Element {
  useSecondsTick();
  const started = Date.parse(shell.startedAt);
  // A timestamp that will not parse is not a duration of zero: the clock is
  // withheld, and the row still says what is running.
  const elapsed = Number.isNaN(started)
    ? null
    : formatElapsed(Date.now() - started);
  const time = [
    shell.status === 'failed' && shell.exitCode !== null
      ? `exit ${shell.exitCode}`
      : null,
    elapsed,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  const note = [leftRunning, shell.description]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <WorkRow
      data-slot="shell-row"
      data-shell-background={shell.background}
      data-shell-left-running={leftRunning !== null}
      leading={<ShellIcon className="-translate-y-px text-muted-foreground" />}
      title={
        <span
          className="font-mono text-[12px]"
          title={
            shell.description === null
              ? shell.command
              : `${shell.command}\n\n${shell.description}`
          }>
          {shell.command}
        </span>
      }
      detail={
        agentName === null && note === '' ? undefined : (
          <span className="flex min-w-0 items-center gap-[6px]">
            {agentName === null ? null : (
              <span
                data-slot="shell-agent"
                className="shrink-0 font-medium text-foreground/80"
                title={`Started by ${agentName}`}>
                {agentName}
              </span>
            )}
            {note === '' ? null : (
              <span className="min-w-0 truncate" title={note}>
                {note}
              </span>
            )}
          </span>
        )
      }
      state={
        <BlockStateMark
          status={BLOCK_STATUS_OF_SHELL[shell.status]}
          time={time === '' ? null : <span>{time}</span>}
        />
      }
      actions={
        <>
          {onOpen === undefined ? null : (
            <Button
              type="button"
              data-slot="shell-output"
              variant="ghost"
              size="sm"
              className="shrink-0 text-muted-foreground"
              title={`Show what this command has printed — ${shell.command}`}
              onClick={() => onOpen(shell)}>
              Output
            </Button>
          )}
          {onKill === undefined || shell.status !== 'running' ? null : (
            <ConfirmActionButton
              data-slot="shell-kill"
              variant="ghost"
              size="sm"
              className="shrink-0 text-destructive hover:bg-destructive-soft hover:text-destructive"
              title={`Stop this command (${shell.command})`}
              aria-label={`Stop ${shell.command}`}
              question="Stop this command?"
              description={
                <span className="flex flex-col gap-2">
                  <code className="font-mono text-xs break-all text-foreground">
                    {shell.command}
                  </code>
                  It is killed with everything it started. This cannot be
                  undone.
                </span>
              }
              confirmLabel="Stop"
              busyLabel="Stopping…"
              onConfirm={() => onKill(shell)}>
              Stop
            </ConfirmActionButton>
          )}
        </>
      }
    />
  );
}

/**
 * Every shell an agent is running, bounded and scrolling itself.
 *
 * There is NO heading over these rows, and that is the fix for the reported
 * "not in one line". The panel's band used to caption them `1 shell running`,
 * so the commonest case — one command — spent two lines saying one thing, the
 * second of them a count of the single row beneath it. Nothing was lost by
 * cutting it: with the finished commands deliberately absent there was never a
 * `done/total` to state, and every row now says on its own line what the
 * caption used to say about all of them together.
 *
 * The empty case is a SENTENCE rather than an empty box, on the same rule the
 * header's sub-agent list follows: the counter beside it is drawn at zero, and
 * a popover with nothing in it reads as a readout that failed to load. The
 * panel's own section never reaches this — it draws nothing at all when there
 * is nothing running, because there the heading would be the empty box.
 */
export function ShellRows({
  shells,
  className,
  agentNameOf,
  leftRunningOf,
  onOpen,
  onKill,
}: {
  shells: readonly ShellRun[];
  className?: string;
  /**
   * Which agent each command belongs to, keyed by shell id — see
   * {@link ShellRow}'s `agentName`. Absent leaves every row unlabelled, which
   * is right for a list that is already about one agent.
   */
  agentNameOf?: ReadonlyMap<string, string>;
  /**
   * The detached commands whose call has finished, keyed by shell id, each to
   * the sentence saying so — see {@link ShellRow}'s `leftRunning`.
   */
  leftRunningOf?: ReadonlyMap<string, string>;
  /**
   * Open one command's own output. Absent leaves the rows as plain text — the
   * list never invents a surface it was not given, the same rule the panel's
   * sub-agent rows follow.
   */
  onOpen?: (shell: ShellRun) => void;
  /**
   * Stop one command — ASKED FOR as "i wanna have an ability to kill
   * terminals". Absent leaves the rows as readings, on the same rule `onOpen`
   * follows: this list never invents a control it was not handed, and a run
   * with no daemon behind it (a story, a spec) has nothing that could act on
   * one.
   */
  onKill?: (shell: ShellRun) => void | Promise<void>;
}): React.JSX.Element {
  if (shells.length === 0) {
    return (
      <p className="text-[11px] text-muted-foreground">
        Nothing running — this thread&rsquo;s agents have no shell open.
      </p>
    );
  }
  return (
    <div
      data-slot="shell-rows"
      className={cn(
        'overflow-y-auto overscroll-contain',
        PANEL_LIST_MAX_HEIGHT,
      )}>
      <ul className={cn('m-0 flex list-none flex-col gap-1 p-0', className)}>
        {shells.map((shell) => (
          <ShellRow
            key={shell.id}
            shell={shell}
            agentName={agentNameOf?.get(shell.id) ?? null}
            leftRunning={leftRunningOf?.get(shell.id) ?? null}
            onOpen={onOpen}
            onKill={onKill}
          />
        ))}
      </ul>
    </div>
  );
}
