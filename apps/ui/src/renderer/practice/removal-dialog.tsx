import {
  Check,
  Folder,
  FolderClosed,
  Info,
  KanbanSquare,
  type LucideIcon,
  MessageSquare,
  Settings2,
  TriangleAlert,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import { AttentionBar } from '../components/attention-bar';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Expand } from '../components/ui/expand';
import { FoldChevron } from '../components/ui/fold-chevron';
import { Row, RowText, rowVariants } from '../components/ui/row';
import { Spinner } from '../components/ui/spinner';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { describeDaemonError } from '../daemon-api';
import { plural } from '../plural';
import {
  REMOVAL_BLOCK_OF,
  type RemovalBlockId,
  type RemovalPlan,
  type RemovalStepId,
  removalSteps,
  type RemovalStepState,
} from './sample-items';
import type { PracticeController } from './use-practice';

export interface RemovalDetail {
  key: string;
  icon: LucideIcon;
  label: string;
  note: string | null;
}

export interface RemovalBlockView {
  id: RemovalBlockId;
  icon: LucideIcon;
  name: string;
  /** One line under the name: what goes with it, or why it stays. */
  line: string;
  /** The full text behind a line the block cuts, such as a folder's path. */
  lineTitle: string | null;
  details: RemovalDetail[];
  /** Nothing of the block goes: an item of the user's needs it. */
  stays: boolean;
}

export type RemovalBlockState =
  'pending' | 'running' | 'done' | 'failed' | 'stays';

type Phase = 'confirm' | 'changed' | 'running' | 'failed' | 'done';

type StepStates = Partial<Record<RemovalStepId, RemovalStepState>>;

function some(count: number, one: string, many: string): string {
  return count === 1 ? `a ${one}` : `${count} ${many}`;
}

function capitalised(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function pathTail(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join('/')}`;
}

/** The plan as the dialog's blocks, in the order a person thinks of them. */
export function removalBlocks(plan: RemovalPlan): RemovalBlockView[] {
  const blocks: RemovalBlockView[] = [];
  const { project } = plan;
  if (project !== null) {
    const parts = [
      project.cards === 0
        ? 'its board'
        : `its board and ${plural(project.cards, 'card', 'cards')}`,
    ];
    if (plan.configs.length > 0) {
      parts.push(some(plan.configs.length, 'saved setup', 'saved setups'));
    }
    if (plan.projectTeams.length > 0) {
      parts.push(
        some(plan.projectTeams.length, 'team of its own', 'teams of its own'),
      );
    }
    blocks.push({
      id: 'project',
      icon: KanbanSquare,
      name: project.name,
      line: capitalised(parts.join(', ')),
      lineTitle: null,
      stays: false,
      details: [
        {
          key: 'board',
          icon: KanbanSquare,
          label: 'Board',
          note:
            project.cards === 0
              ? 'empty'
              : plural(project.cards, 'card', 'cards'),
        },
        ...plan.configs.map((config) => ({
          key: `config-${config.id}`,
          icon: Settings2,
          label: `Saved setup “${config.name}”`,
          note: null,
        })),
        ...plan.projectTeams.map((team) => ({
          key: `team-${team.slug}`,
          icon: Users,
          label: `Team “${team.name}” made for this project`,
          note: null,
        })),
      ],
    });
  }
  const { team } = plan;
  if (team !== null) {
    blocks.push({
      id: 'team',
      icon: Users,
      name: team.name,
      line: team.keptForOtherProjects
        ? 'One of your projects uses it'
        : 'Made by the practice for step 6',
      lineTitle: null,
      stays: team.keptForOtherProjects,
      details: [],
    });
  }
  const goingGroups = plan.groups.filter((group) => !group.keptForRealThreads);
  const keptGroups = plan.groups.filter((group) => group.keptForRealThreads);
  if (plan.threads.length > 0 || plan.groups.length > 0) {
    const [firstGoing] = goingGroups;
    const [firstKept] = keptGroups;
    const name =
      plan.threads.length > 0
        ? plural(plan.threads.length, 'sample thread', 'sample threads')
        : plan.groups.length === 1 && plan.groups[0]
          ? `Group “${plan.groups[0].name}”`
          : plural(plan.groups.length, 'group', 'groups');
    const line =
      plan.threads.length === 0
        ? firstGoing === undefined
          ? 'It holds your own threads'
          : 'Made by you during the practice'
        : firstGoing !== undefined
          ? goingGroups.length === 1
            ? `and the group “${firstGoing.name}”`
            : `and ${goingGroups.length} groups`
          : firstKept !== undefined
            ? `The group “${firstKept.name}” stays: it holds your threads`
            : plan.threads.map((thread) => thread.title).join(', ');
    blocks.push({
      id: 'threads',
      icon: MessageSquare,
      name,
      line,
      lineTitle: null,
      stays: plan.threads.length === 0 && firstGoing === undefined,
      details: [
        ...plan.threads.map((thread) => ({
          key: `thread-${thread.id}`,
          icon: MessageSquare,
          label: thread.title,
          note: null,
        })),
        ...plan.groups.map((group) => ({
          key: `group-${group.id}`,
          icon: FolderClosed,
          label: `Group “${group.name}”`,
          note: group.keptForRealThreads ? 'Stays' : null,
        })),
      ],
    });
  }
  const { folder } = plan;
  if (folder !== null) {
    const stays = folder.keptForRealThreads || folder.keptForRealProject;
    blocks.push({
      id: 'folder',
      icon: Folder,
      name: 'Sample folder',
      line: folder.keptForRealThreads
        ? 'One of your threads works in it'
        : folder.keptForRealProject
          ? 'One of your projects uses it'
          : pathTail(folder.path),
      lineTitle: stays ? null : folder.path,
      stays,
      details: [],
    });
  }
  return blocks;
}

/** A block's state from its steps' states; the plan's kept items make it stay. */
export function blockState(
  block: RemovalBlockId,
  plan: RemovalPlan,
  steps: StepStates,
): RemovalBlockState {
  const own = removalSteps(plan).filter(
    (step) => REMOVAL_BLOCK_OF[step] === block,
  );
  if (own.length === 0 || own.every((step) => steps[step] === 'kept')) {
    return 'stays';
  }
  const states = own.map((step) => steps[step]);
  if (states.includes('failed')) {
    return 'failed';
  }
  if (states.every((state) => state === 'done' || state === 'kept')) {
    return 'done';
  }
  return states.some((state) => state !== undefined) ? 'running' : 'pending';
}

const BLOCK_NOUN: Readonly<Record<RemovalBlockId, string>> = {
  project: 'The sample project was',
  team: 'The sample team was',
  threads: 'Some sample threads were',
  folder: 'The sample folder was',
};

function BlockStatus({
  state,
  staysWhy,
}: {
  state: RemovalBlockState;
  staysWhy: string;
}): React.JSX.Element | null {
  switch (state) {
    case 'stays':
      return (
        <Tag data-slot="practice-removal-stays" title={staysWhy}>
          Stays
        </Tag>
      );
    case 'running':
      return <Spinner className="size-[14px]" />;
    case 'done':
      return (
        <Row gap={1} className="text-[12px] text-muted-foreground">
          <Check
            aria-hidden="true"
            className="size-[14px] text-success"
            strokeWidth={2.5}
          />
          Removed
        </Row>
      );
    case 'failed':
      return (
        <Row gap={1} className="text-[12px] text-muted-foreground">
          <X
            aria-hidden="true"
            className="size-[14px] text-destructive"
            strokeWidth={2.5}
          />
          Not removed
        </Row>
      );
    case 'pending':
      return null;
  }
}

function RemovalBlock({
  view,
  state,
  changed,
  open,
  onToggle,
}: {
  view: RemovalBlockView;
  state: RemovalBlockState;
  changed: boolean;
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const Icon = view.icon;
  const hasDetails = view.details.length > 0;
  const stays = state === 'stays';
  const head = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'flex size-[32px] shrink-0 items-center justify-center rounded-lg',
          stays
            ? 'text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)]'
            : 'bg-accent text-foreground',
        )}>
        <Icon className="size-[16px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          data-slot="practice-removal-name"
          title={view.name}
          className={cn(
            'truncate text-[13px] leading-[18px] font-semibold',
            stays ? 'text-muted-foreground' : 'text-foreground',
          )}>
          {view.name}
        </span>
        <span
          data-slot="practice-removal-line"
          title={view.lineTitle ?? view.line}
          className="truncate text-[12px] leading-[17px] text-muted-foreground">
          {view.line}
        </span>
      </span>
      <Row gap={1.5} className="min-w-[64px] shrink-0 justify-end">
        <BlockStatus state={state} staysWhy={view.line} />
        {hasDetails ? (
          <FoldChevron open={open} className="size-[14px] text-hint" />
        ) : null}
      </Row>
    </>
  );
  const headClass =
    'flex min-h-[56px] w-full min-w-0 items-center gap-[10px] rounded-xl p-[10px] text-left';
  return (
    <li
      data-slot="practice-removal-block"
      data-block={view.id}
      data-state={state}
      data-changed={changed ? 'true' : undefined}
      className={cn(
        'relative rounded-xl transition-[opacity,background-color] duration-base ease-standard',
        stays
          ? 'shadow-[0_0_0_1px_var(--border)]'
          : 'bg-card shadow-[0_0_0_1px_var(--border)]',
        state === 'done' && 'opacity-60',
        state === 'failed' && 'bg-destructive-soft',
        changed && state !== 'failed' && 'bg-attention-soft',
      )}>
      {state === 'failed' ? (
        <AttentionBar tone="destructive" />
      ) : changed ? (
        <AttentionBar />
      ) : null}
      {hasDetails ? (
        <button
          type="button"
          aria-expanded={open}
          aria-label={`${open ? 'Hide' : 'Show'} what is in ${view.name}`}
          className={cn(headClass, 'focus-outline hover:bg-accent/60')}
          onClick={onToggle}>
          {head}
        </button>
      ) : (
        <div className={headClass}>{head}</div>
      )}
      {hasDetails ? (
        <Expand open={open}>
          <ul
            data-slot="practice-removal-details"
            className="mr-[10px] mb-[10px] ml-[52px] flex flex-col gap-[5px] border-t border-border pt-[8px] text-[12.5px] text-foreground">
            {view.details.map((detail) => {
              const DetailIcon = detail.icon;
              return (
                <li
                  key={detail.key}
                  className={cn(rowVariants({ gap: 2 }), 'min-h-[20px]')}>
                  <DetailIcon
                    aria-hidden="true"
                    className="size-[13px] text-muted-foreground"
                  />
                  <RowText
                    className={cn(
                      'flex-1',
                      detail.note === 'Stays' && 'text-muted-foreground',
                    )}
                    title={detail.label}>
                    {detail.label}
                  </RowText>
                  {detail.note === null ? null : (
                    <span className="shrink-0 text-[12px] text-muted-foreground">
                      {detail.note}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Expand>
      ) : null}
    </li>
  );
}

/** Two lines above the list in every phase: a longer message scrolls there, so the list and the buttons never move. */
const LEAD_ROOM = 'mb-[12px] h-[39px] overflow-y-auto';

const RESTART_LEAD =
  'Your last practice left these. Removing them can’t be undone.';

const RESTART_LEAD_WITH_PROJECT =
  'Removing them can’t be undone. If you keep them, the steps done in the sample project start ticked.';

function leadLine(
  phase: Phase,
  plan: RemovalPlan,
  blocks: readonly RemovalBlockView[],
  restarting: boolean,
): string {
  if (phase === 'done') {
    return 'All done. Your own threads, projects and teams are untouched.';
  }
  if (removalSteps(plan).length === 0) {
    return blocks.length === 0
      ? 'Nothing the practice made is left.'
      : 'Everything the practice made is in use, so it stays.';
  }
  if (restarting) {
    return plan.project === null ? RESTART_LEAD : RESTART_LEAD_WITH_PROJECT;
  }
  return 'Only what the practice made goes. Your own threads, projects and teams stay.';
}

const NOT_CONNECTED = 'Geniro is not connected to its background service.';

/** Whether the last practice left anything a new one would find besides its folder. */
function leavesItems(plan: RemovalPlan): boolean {
  return removalSteps(plan).some((step) => step !== 'folder');
}

/**
 * Remove sample items: reads the exact list, asks, then removes it block by
 * block. With `onRestart` it is asked before a new practice: the items may
 * also be kept, and either answer calls `onRestart`, as does a list with
 * nothing to remove. A list that cannot be read starts nothing: it says so and
 * offers to read it again.
 */
export function useSampleRemoval(
  controller: PracticeController,
  onRestart?: () => void,
): {
  ask: () => void;
  dialog: React.JSX.Element;
  /** Why the last removal or list read failed, once its dialog is closed. */
  error: string | null;
} {
  const [plan, setPlan] = useState<RemovalPlan | null>(null);
  const [retryPlan, setRetryPlan] = useState<RemovalPlan | null>(null);
  const [phase, setPhase] = useState<Phase>('confirm');
  const [steps, setSteps] = useState<StepStates>({});
  const [failure, setFailure] = useState<{
    step: RemovalStepId | null;
    error: string;
  } | null>(null);
  const [changed, setChanged] = useState<readonly RemovalBlockId[]>([]);
  const [open, setOpen] = useState<ReadonlySet<RemovalBlockId>>(new Set());
  const [lastError, setLastError] = useState<string | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [restartDue, setRestartDue] = useState(false);
  const restarting = onRestart !== undefined;

  useEffect(() => {
    if (restartDue && controller.busy === null) {
      setRestartDue(false);
      onRestart?.();
    }
  }, [restartDue, controller.busy, onRestart]);

  const reset = (next: RemovalPlan | null): void => {
    setPlan(next);
    setRetryPlan(null);
    setPhase('confirm');
    setSteps({});
    setFailure(null);
    setChanged([]);
    setOpen(new Set());
  };

  const ask = (): void => {
    setLastError(null);
    setReading(true);
    void controller.planRemoval().then(
      (read) => {
        setReading(false);
        if (restarting && read === null) {
          setUnread(NOT_CONNECTED);
          return;
        }
        setUnread(null);
        if (restarting && read !== null && !leavesItems(read)) {
          setRestartDue(true);
        } else if (read !== null) {
          reset(read);
        }
      },
      (err: unknown) => {
        setReading(false);
        if (restarting) {
          setUnread(describeDaemonError(err));
        } else {
          setLastError(describeDaemonError(err));
        }
      },
    );
  };

  const close = (): void => {
    if (phase === 'failed' && failure !== null) {
      setLastError(failure.error);
    }
    reset(null);
  };

  const confirm = (): void => {
    if (plan === null) {
      return;
    }
    const target = retryPlan ?? plan;
    setPhase('running');
    setFailure(null);
    setChanged([]);
    void controller
      .remove(target, {
        onStep: (step, state) =>
          setSteps((current) => ({ ...current, [step]: state })),
        onRemoved: () => setPhase('done'),
      })
      .then((outcome) => {
        switch (outcome.kind) {
          case 'removed':
            reset(null);
            setRestartDue(restarting);
            return;
          case 'changed':
            if (retryPlan === null) {
              setPlan(outcome.plan);
            } else {
              setRetryPlan(outcome.plan);
            }
            setChanged(outcome.changed);
            setPhase('changed');
            return;
          case 'failed':
            setRetryPlan(outcome.plan);
            setFailure({ step: outcome.step, error: outcome.error });
            setPhase('failed');
            return;
          case 'busy':
            setPhase('confirm');
            return;
        }
      });
  };

  const shown = plan;
  const blocks = shown === null ? [] : removalBlocks(shown);
  const failedBlock =
    failure?.step === null || failure === null
      ? null
      : REMOVAL_BLOCK_OF[failure.step];
  const nothing = shown !== null && removalSteps(shown).length === 0;
  const busy = phase === 'running' || phase === 'done';
  const title =
    phase === 'done'
      ? 'Sample items removed'
      : phase === 'running'
        ? 'Removing sample items…'
        : phase === 'failed'
          ? failedBlock === null
            ? 'Not everything was removed'
            : `${BLOCK_NOUN[failedBlock]} not removed`
          : restarting
            ? 'Remove the old sample items first?'
            : 'Remove sample items?';
  const removeLabel = restarting ? 'Remove and start' : 'Remove sample items';

  return {
    ask,
    error: plan === null ? lastError : null,
    dialog: (
      <>
        <ConfirmDialog
          open={unread !== null}
          busy={reading}
          title="The old sample items could not be checked"
          confirmLabel="Try again"
          confirmVariant="default"
          busyLabel="Checking…"
          onCancel={() => setUnread(null)}
          onConfirm={ask}>
          <p data-slot="practice-restart-unread">
            The new practice was not started, and nothing was removed.
          </p>
          <p className="mt-[8px] h-[39px] overflow-y-auto wrap-anywhere text-destructive">
            {unread}
          </p>
        </ConfirmDialog>
        <ConfirmDialog
          open={plan !== null}
          busy={busy}
          title={title}
          className="max-w-[440px]"
          confirmLabel={phase === 'failed' ? 'Try again' : removeLabel}
          asks={JSON.stringify(retryPlan ?? plan)}
          confirmVariant={phase === 'failed' ? 'default' : 'destructive'}
          busyLabel="Removing…"
          cancelLabel={phase === 'failed' ? 'Close' : 'Cancel'}
          otherLabels={
            phase === 'failed'
              ? { confirm: removeLabel, cancel: 'Cancel' }
              : { confirm: 'Try again', cancel: 'Close' }
          }
          confirmDisabled={nothing && phase !== 'failed'}
          actions={phase !== 'done'}
          alternative={
            restarting
              ? {
                  label: 'Keep them and start',
                  busyLabel: 'Starting…',
                  busy: false,
                  onPress: () => {
                    reset(null);
                    setRestartDue(true);
                  },
                }
              : undefined
          }
          note={
            !restarting &&
            (phase === 'confirm' || phase === 'changed') &&
            !nothing ? (
              <>
                <Info aria-hidden="true" className="size-[13px] shrink-0" />
                Can’t be undone
              </>
            ) : null
          }
          onCancel={close}
          onConfirm={confirm}>
          {shown === null ? null : (
            <div data-slot="practice-removal">
              {phase === 'changed' ? (
                <p
                  role="alert"
                  data-slot="practice-removal-changed"
                  className={cn(
                    LEAD_ROOM,
                    'flex items-start gap-[8px] text-foreground',
                  )}>
                  <TriangleAlert
                    aria-hidden="true"
                    className="mt-[3px] size-[14px] shrink-0 text-attention"
                  />
                  <span>
                    The list changed while it was open. Check it and press{' '}
                    {removeLabel} again.
                  </span>
                </p>
              ) : phase === 'failed' ? (
                <p
                  role="alert"
                  data-slot="practice-removal-error"
                  className={cn(LEAD_ROOM, 'wrap-anywhere text-destructive')}>
                  {failure?.error}
                </p>
              ) : (
                <p
                  data-slot="practice-removal-lead"
                  className={blocks.length > 0 ? LEAD_ROOM : 'mb-[12px]'}>
                  {leadLine(phase, shown, blocks, restarting)}
                </p>
              )}
              {blocks.length === 0 ? null : (
                <ul
                  data-slot="practice-removal-list"
                  aria-label="What the practice made"
                  className="flex flex-col gap-[8px]">
                  {blocks.map((view) => {
                    const state = blockState(view.id, shown, steps);
                    const keptNow =
                      state === 'stays' && !view.stays && view.id === 'team';
                    return (
                      <RemovalBlock
                        key={view.id}
                        view={
                          keptNow
                            ? {
                                ...view,
                                line: 'One of your projects uses it',
                              }
                            : view
                        }
                        state={state}
                        changed={changed.includes(view.id)}
                        open={open.has(view.id)}
                        onToggle={() =>
                          setOpen((current) => {
                            const next = new Set(current);
                            if (next.has(view.id)) {
                              next.delete(view.id);
                            } else {
                              next.add(view.id);
                            }
                            return next;
                          })
                        }
                      />
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </ConfirmDialog>
      </>
    ),
  };
}
