import { SquareTerminal } from 'lucide-react';

import { ConfirmActionButton } from '../components/confirm-action-button';
import { ShowAllButton, useShowAll } from '../components/show-all';
import { Button } from '../components/ui/button';
import { Row, RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { useSecondNow } from '../components/use-second-tick';
import { BlockStateMark, type BlockStatus } from './block-shell';
import { formatElapsed } from './live-row';
import { CommandStopLines, ProcessPlaceLines } from './process-place';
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
 * How many commands show before the rest fold behind Show N more. The panel
 * has ONE scroller over every agent card, so a fan-out running eight commands
 * would otherwise make its card that tall; a box scrolling inside the card cut
 * its last row in half instead.
 */
const SHELL_ROWS_SHOWN = 3;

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
 * One running command: the command and its clock on the first line, so the
 * command keeps the row's width; what it is for and its Output and Stop on a
 * second line under it.
 *
 * The row carries the TERMINAL GLYPH rather than a spinner, and that is what
 * pays for the heading this list no longer has (see {@link ShellRows}): a
 * reader scanning the panel's three bands has to be able to tell commands from
 * tasks without a caption over them, and a monospace string alone does not say
 * it. The spinner it replaced said only "running", which is true of every row
 * here by construction and was therefore the same mark repeated N times — while
 * the clock beside it is already moving, so nothing about liveness is lost.
 *
 * It owns that clock — see {@link useSecondNow}. Handed an elapsed number
 * from above, every tick would re-render the whole panel, and the panel holds
 * every agent of the run.
 */
/** A command's state as the work block draws every state: a shell's words. */
const BLOCK_STATUS_OF_SHELL: Record<ShellStatus, BlockStatus> = {
  running: 'running',
  completed: 'done',
  failed: 'error',
  killed: 'stopped',
  ended: 'done',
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
  const now = useSecondNow(true);
  const started = Date.parse(shell.startedAt);
  // A timestamp that will not parse is not a duration of zero: the clock is
  // withheld, and the row still says what is running.
  const elapsed = Number.isNaN(started) ? null : formatElapsed(now - started);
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
  const processUnknown = shell.byProcess === null;
  const named =
    processUnknown && shell.description !== null
      ? `${shell.command}: ${shell.description}`
      : shell.command;
  const runningFor = elapsed === null ? null : `running for ${elapsed}`;
  const actions =
    onOpen === undefined &&
    (onKill === undefined || shell.status !== 'running') ? null : (
      <Row gap={1} className="shrink-0">
        {onOpen === undefined ? null : (
          <Button
            type="button"
            data-slot="shell-output"
            variant="ghost"
            size="sm"
            className="h-[24px] shrink-0 px-[6px] text-[12px] text-muted-foreground max-sm:h-touch max-sm:min-w-touch max-sm:text-[13px]"
            title={`Show what this command has printed — ${named}`}
            onClick={() => onOpen(shell)}>
            Output
          </Button>
        )}
        {onKill === undefined || shell.status !== 'running' ? null : (
          <ConfirmActionButton
            data-slot="shell-kill"
            variant="ghost"
            size="sm"
            className="h-[24px] shrink-0 px-[6px] text-[12px] text-destructive hover:bg-destructive-soft hover:text-destructive max-sm:h-touch max-sm:min-w-touch max-sm:text-[13px]"
            title={`Stop this command (${named})`}
            aria-label={`Stop ${named}`}
            question="Stop this command?"
            description={
              <span className="flex flex-col gap-2">
                {shell.stops === undefined ? (
                  <code className="font-mono text-xs max-sm:text-[13px] break-all text-foreground">
                    {shell.command}
                  </code>
                ) : (
                  <>
                    <span
                      data-slot="shell-stop-target"
                      className="text-foreground [overflow-wrap:anywhere]">
                      {[
                        agentName,
                        shell.description ?? 'No description',
                        runningFor,
                      ]
                        .filter((part) => part !== null)
                        .join(' · ')}
                    </span>
                    <CommandStopLines stops={shell.stops} />
                  </>
                )}
                It is killed with everything it started. This cannot be undone.
              </span>
            }
            confirmLabel="Stop"
            busyLabel="Stopping…"
            onConfirm={() => onKill(shell)}>
            Stop
          </ConfirmActionButton>
        )}
      </Row>
    );
  const hasDetail = agentName !== null || (note !== '' && !processUnknown);
  return (
    <li
      data-slot="shell-row"
      data-shell-background={shell.background}
      data-shell-left-running={leftRunning !== null}
      className="flex min-w-0 flex-col gap-[2px] rounded-lg px-[8px] py-[6px] text-[12px]">
      <Row gap={2}>
        <ShellIcon className="size-[12px] -translate-y-px text-muted-foreground" />
        <RowText
          data-slot="shell-command"
          className="flex-1 font-mono text-[12px] text-foreground"
          title={
            shell.description === null
              ? shell.command
              : `${shell.command}\n\n${shell.description}`
          }>
          {shell.byProcess?.programs ?? shell.command}
        </RowText>
        <BlockStateMark
          status={BLOCK_STATUS_OF_SHELL[shell.status]}
          time={time === '' ? null : <span>{time}</span>}
          className="shrink-0"
        />
      </Row>
      {shell.byProcess ? (
        <ProcessPlaceLines place={shell.byProcess} className="pl-[20px]" />
      ) : null}
      {processUnknown && note !== '' ? (
        <p
          data-slot="shell-note"
          className="m-0 pl-[20px] [overflow-wrap:anywhere] text-muted-foreground max-sm:text-[13px]">
          {note}
        </p>
      ) : null}
      {hasDetail || actions !== null ? (
        <Row gap={2} className="min-h-[24px] pl-[20px]">
          <Row gap={1.5} className="flex-1 text-muted-foreground">
            {agentName === null ? null : (
              <span
                data-slot="shell-agent"
                className="shrink-0 font-medium text-foreground/80"
                title={`Started by ${agentName}`}>
                {agentName}
              </span>
            )}
            {note === '' || processUnknown ? null : (
              <RowText data-slot="shell-note" title={note}>
                {note}
              </RowText>
            )}
          </Row>
          {actions}
        </Row>
      ) : null}
    </li>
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
  whole = false,
}: {
  shells: readonly ShellRun[];
  className?: string;
  /** On a page of their own every command is listed at once. */
  whole?: boolean;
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
  const limit = whole ? shells.length : SHELL_ROWS_SHOWN;
  const { shown, expanded, setExpanded } = useShowAll(shells, limit);
  if (shells.length === 0) {
    return (
      <p className="text-[12px] max-sm:text-[13px] text-muted-foreground">
        No commands run now.
      </p>
    );
  }
  return (
    <div data-slot="shell-rows" className="flex flex-col gap-[2px]">
      <ul
        className={cn('m-0 flex list-none flex-col gap-[2px] p-0', className)}>
        {shown.map((shell) => (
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
      <ShowAllButton
        total={shells.length}
        limit={limit}
        expanded={expanded}
        onToggle={() => setExpanded(!expanded)}
        noun="commands"
        label={expanded ? 'Show fewer' : `Show ${shells.length - limit} more`}
        className="h-[22px] px-[8px] text-[12px]"
      />
    </div>
  );
}
