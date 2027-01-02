import { ChevronLeft, X } from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { ErrorBanner } from '../components/error-banner';
import { Button } from '../components/ui/button';
import { focusOnNothing } from '../components/ui/return-focus';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useTextCut } from '../components/use-text-cut';
import {
  AgentConnections,
  agentOnPage,
  AgentsPage,
  type AgentsPageProps,
  connectionsFigure,
  hasConnections,
  helperRowsOf,
  helpersFigure,
  HelpersPage,
  isAgentWorking,
  PagesPage,
  ThreadPullRequestsSection,
} from './agents-panel';
import { DetailsGroup } from './details-rows';
import { FailedReadsLine } from './failed-reads-line';
import { GoalsPage, HistoryPage } from './goals-history';
import { InspectorSection } from './inspector-parts';
import { MonitorRows } from './monitor-list';
import { NotesBody } from './notes-dialog';
import type { InspectorView } from './panel-flags';
import { PluginBlocks } from './plugin-blocks';
import { pluginOfKey } from './plugin-parts';
import { RunProcesses } from './run-processes';
import { ShellRows } from './shell-list';
import { TaskCount, TaskRows } from './task-list';
import { taskProgress } from './task-payload';
import { teamNoteCount } from './team-note-count';
import {
  PlaceFacts,
  placeNameOf,
  ThreadDetails,
  type ThreadDetailsProps,
  type ThreadSteps,
} from './thread-details';
import { usePluginReveal } from './use-plugin-reveal';
import type { FailedRead } from './use-run-daemon-read';
import type { RunProcessesState } from './use-run-processes';
import { WaitingMessageRows } from './waiting-messages-strip';

/**
 * Where the Details stand: beside the thread as a column of their own, or as
 * one full-screen page on a phone. They never lie over the thread.
 */
export type InspectorPlacement = 'column' | 'page';

const TITLES: Record<InspectorView, string> = {
  list: 'Details',
  steps: 'Steps',
  pulls: 'Pull requests',
  pages: 'Artifacts',
  agents: 'Agents',
  helpers: 'Sub-agents',
  goals: 'Goals',
  history: 'History',
  notes: 'Notes',
  commands: 'Running commands',
  watching: 'Watching',
  messages: 'Waiting messages',
  place: 'Where it works',
  plugins: 'Plugins',
};

export interface ThreadInspectorProps {
  /** False while they are closed: nothing is drawn, the plugins' pages stay as they were left. */
  open?: boolean;
  view: InspectorView;
  /** The agent or the plugin its view is open on; null for all of them. */
  item?: string | null;
  onOpen: (view: InspectorView, item?: string) => void;
  /** One step back: from an agent to the agents, from a page to the list. */
  onBack: () => void;
  placement: InspectorPlacement;
  /** The thread's title, under the page's own on a phone. */
  title: string;
  /** Beside two open chats the column says whose it is. */
  named?: boolean;
  style?: React.CSSProperties;
  onClose: () => void;
  details: Pick<
    ThreadDetailsProps,
    | 'steps'
    | 'changes'
    | 'goals'
    | 'stage'
    | 'metrics'
    | 'onOpenTimeAndCost'
    | 'place'
    | 'card'
    | 'scheduleId'
    | 'startedWith'
    | 'startedFrom'
  >;
  agents: Omit<AgentsPageProps, 'shown' | 'onShow'>;
  helpers: Pick<
    ComponentProps<typeof HelpersPage>,
    'workflows' | 'onRevealWorkflow'
  >;
  pages: ComponentProps<typeof PagesPage>;
  goals: ComponentProps<typeof GoalsPage>;
  history: Omit<ComponentProps<typeof HistoryPage>, 'onShowGoals'>;
  pullRequests: ComponentProps<typeof ThreadPullRequestsSection>;
  notes: ComponentProps<typeof NotesBody>;
  commands: ComponentProps<typeof ShellRows>;
  /** What the thread's agents have running, with CPU and memory; the owner reads it while `onProcessesShown` says so. */
  processes?: RunProcessesState;
  onProcessesShown?: (shown: boolean) => void;
  watching: ComponentProps<typeof MonitorRows>;
  /** The messages of other chats that wait for this one's next turn. */
  messages: ComponentProps<typeof WaitingMessageRows>;
  /** Opens what the chat's agent runs on, from the list on a phone. */
  onOpenAgentSettings?: () => void;
  /** What can be done to the chat, at the foot of the list on a phone. */
  actions?: ReactNode;
  /** Why the last switch of a connection did not land. */
  mcpToggleError?: string | null;
  onDismissMcpToggleError?: () => void;
  /** The lists of the thread the daemon could not be asked for. */
  failedReads?: readonly FailedRead[];
  plugins: ComponentProps<typeof PluginBlocks> & {
    /** The key of the plugin or the part to bring to the top of the plugins, once. */
    reveal?: string | null;
    onRevealed?: () => void;
  };
}

const NO_FAILED_READS: readonly FailedRead[] = [];

/** The shown page's name; it has a tip only while it is cut. */
function PageHeading({
  text,
  className,
}: {
  text: string;
  className: string;
}): React.JSX.Element {
  const { ref, cut } = useTextCut(text);
  return (
    <h2
      className={cn(
        'm-0 flex min-w-0 font-semibold text-foreground',
        className,
      )}>
      <span ref={ref} title={cut ? text : undefined} className="truncate">
        {text}
      </span>
    </h2>
  );
}

function StepsPage({ steps }: { steps: ThreadSteps }): React.JSX.Element {
  const rows = (tasks: ThreadSteps['tasks']): React.JSX.Element => (
    <DetailsGroup className="px-[12px] py-[6px] max-sm:px-[14px] max-sm:py-[10px]">
      <TaskRows
        tasks={tasks}
        live={steps.live}
        className="gap-[4px] max-sm:gap-[8px] max-sm:[&>li]:text-[15px]"
      />
    </DetailsGroup>
  );
  return steps.groups === undefined ? (
    rows(steps.tasks)
  ) : (
    <>
      {steps.groups.map(({ agentId, agentName, tasks }) => {
        const { done, total } = taskProgress(tasks);
        return (
          <InspectorSection
            key={agentId}
            label={agentName}
            count={<TaskCount done={done} total={total} />}>
            {rows(tasks)}
          </InspectorSection>
        );
      })}
    </>
  );
}

function CommandsPage({
  commands,
  processes,
}: Pick<ThreadInspectorProps, 'commands' | 'processes'>): React.JSX.Element {
  return (
    <>
      <DetailsGroup className="px-[6px] py-[6px] max-sm:py-[8px]">
        <ShellRows {...commands} whole />
      </DetailsGroup>
      {processes === undefined ? null : (
        <InspectorSection label="Processes">
          <DetailsGroup className="p-[12px] max-sm:p-[14px]">
            <RunProcesses
              data={processes.data}
              loading={processes.loading}
              error={processes.error}
              onStopDetached={processes.stopDetached}
            />
          </DetailsGroup>
        </InspectorSection>
      )}
    </>
  );
}

function agentsFigure(
  agents: ThreadInspectorProps['agents']['agents'],
): string {
  const [first] = agents;
  if (first === undefined) {
    return 'None';
  }
  const working = agents.filter(isAgentWorking).length;
  return agents.length === 1
    ? first.name
    : `${agents.length}${working === 0 ? '' : ` · ${working} working`}`;
}

function notesFigure({
  teamNotes,
  threadNotes,
}: ThreadInspectorProps['notes']): string | null {
  const own = (threadNotes?.value ?? '').trim() !== '';
  if (teamNotes.length === 0) {
    return own ? 'Yours' : null;
  }
  const { figure } = teamNoteCount(teamNotes);
  return own ? `Yours · ${figure}` : figure;
}

/**
 * The thread's Details: one list of what the chat made and what runs for it,
 * each row opening its page in the same place, with Back. The view is the
 * owner's, remembered per thread.
 *
 * The plugin blocks stay mounted, hidden, while another view is shown, so
 * their commands go on for the figures in the list and what the reader typed
 * on a plugin's page stays. Closed (`open` false), they stay mounted too and
 * run nothing.
 */
export function ThreadInspector({
  open = true,
  view,
  item = null,
  onOpen,
  onBack,
  placement,
  title,
  named = false,
  style,
  onClose,
  details,
  agents,
  helpers,
  pages,
  goals,
  history,
  pullRequests,
  notes,
  commands,
  processes,
  onProcessesShown,
  watching,
  messages,
  onOpenAgentSettings,
  actions = null,
  mcpToggleError = null,
  onDismissMcpToggleError,
  failedReads = NO_FAILED_READS,
  plugins,
}: ThreadInspectorProps): React.JSX.Element {
  const { reveal = null, onRevealed, ...pluginProps } = plugins;
  const phone = placement === 'page';
  const panel = useRef<HTMLElement | null>(null);
  const backButton = useRef<HTMLButtonElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const pluginsPanel = useRef<HTMLDivElement>(null);
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const helperRows = helperRowsOf(
    agents.agents,
    agents.shellsByAgent,
    agents.tasksByAgent,
  );
  const helpersValue = helpersFigure(helperRows, helpers.workflows);
  const pageCount = pages.published.length + pages.links.length;
  const hasPlugins = plugins.parts.some(
    ({ blocks, problem }) => blocks.length > 0 || problem !== null,
  );
  const placeName = placeNameOf(details.place);
  const missing: Partial<Record<InspectorView, boolean>> = {
    steps: details.steps.total === 0,
    pulls: pullRequests.results.length === 0,
    pages: pageCount === 0,
    helpers: helpersValue === null,
    messages: messages.messages.length === 0,
    place: placeName === null,
    plugins: !hasPlugins,
  };
  const shown: InspectorView = missing[view] === true ? 'list' : view;
  const agent = shown === 'agents' ? agentOnPage(agents.agents, item) : null;
  const plugin = shown === 'plugins' ? pluginOfKey(plugins.parts, item) : null;
  const heading =
    agent?.name ??
    plugin?.block.name ??
    (shown === 'place' ? placeName : null) ??
    TITLES[shown];
  const place = `${shown}:${agent?.id ?? ''}`;

  const namesProcesses =
    open &&
    (shown === 'commands' ||
      ((shown === 'agents' || shown === 'watching') &&
        commands.shells.length + watching.monitors.length > 0));
  const notifyShown = useRef(onProcessesShown);
  notifyShown.current = onProcessesShown;
  useEffect(() => {
    if (!namesProcesses) {
      return;
    }
    notifyShown.current?.(true);
    return () => notifyShown.current?.(false);
  }, [namesProcesses]);

  /** Where the list stood as a row was pressed, so Back finds it there. */
  const listTop = useRef(0);
  const cameFrom = useRef(place);
  useLayoutEffect(() => {
    if (cameFrom.current === place) {
      return;
    }
    const from = cameFrom.current.split(':')[0]!;
    cameFrom.current = place;
    if (shown === 'list' && scroller.current !== null) {
      scroller.current.scrollTop = listTop.current;
    }
    if (!open || !focusOnNothing(document.activeElement)) {
      return;
    }
    const row = panel.current?.querySelector<HTMLElement>(
      `button[data-slot="details-${from}"]`,
    );
    (shown === 'list' ? row : backButton.current)?.focus({
      preventScroll: true,
    });
  }, [place, shown, open]);
  usePluginReveal(
    pluginsPanel,
    open && shown === 'plugins' ? reveal : null,
    onRevealed,
  );

  const solo = agents.agents.length === 1 ? agents.agents[0]! : null;
  const lead =
    solo ?? agents.agents.find(({ id }) => id === agents.leadId) ?? null;
  const page = (): ReactNode => {
    switch (shown) {
      case 'list':
        return (
          <>
            <ThreadDetails
              {...details}
              messages={messages.messages.length}
              agentSettings={
                !phone || lead === null || onOpenAgentSettings === undefined
                  ? null
                  : {
                      kind: lead.agent,
                      model: lead.model,
                      onOpen: onOpenAgentSettings,
                    }
              }
              onOpen={onOpen}
              stepsOpen={!phone}
              pullRequests={pullRequests.results}
              pages={pageCount}
              agents={agentsFigure(agents.agents)}
              helpers={helpersValue}
              notes={notesFigure(notes)}
              commands={commands.shells}
              watching={watching.monitors.length}
              connections={
                solo !== null && hasConnections(solo, agents)
                  ? {
                      value: connectionsFigure(solo, agents),
                      onOpen: () => setConnectionsOpen(true),
                    }
                  : null
              }
              plugins={plugins.parts}
              pluginsOffline={plugins.offline}
            />
            {phone ? actions : null}
          </>
        );
      case 'steps':
        return <StepsPage steps={details.steps} />;
      case 'pulls':
        return (
          <DetailsGroup className="px-[8px] py-[6px] max-sm:px-[12px]">
            <ThreadPullRequestsSection {...pullRequests} />
          </DetailsGroup>
        );
      case 'pages':
        return <PagesPage {...pages} />;
      case 'agents':
        return (
          <AgentsPage
            {...agents}
            shown={item}
            onShow={(agentId) => onOpen('agents', agentId)}
          />
        );
      case 'helpers':
        return (
          <HelpersPage
            {...helpers}
            rows={helperRows}
            onOpenSubagent={agents.onOpenSubagent}
          />
        );
      case 'goals':
        return <GoalsPage {...goals} />;
      case 'history':
        return <HistoryPage {...history} onShowGoals={() => onOpen('goals')} />;
      case 'notes':
        return <NotesBody {...notes} />;
      case 'commands':
        return <CommandsPage commands={commands} processes={processes} />;
      case 'watching':
        return watching.monitors.length === 0 ? (
          <p className="m-0 px-[4px] text-[13px] text-muted-foreground max-sm:text-[15px]">
            Nothing is watched now.
          </p>
        ) : (
          <DetailsGroup className="px-[6px] py-[6px] max-sm:py-[8px]">
            <MonitorRows {...watching} />
          </DetailsGroup>
        );
      case 'messages':
        return <WaitingMessageRows {...messages} />;
      case 'place':
        return <PlaceFacts place={details.place} />;
      case 'plugins':
        return null;
    }
  };
  const body = (
    <>
      {mcpToggleError !== null && onDismissMcpToggleError && open ? (
        <ErrorBanner
          className="mx-3 mt-2"
          message={mcpToggleError}
          onDismiss={onDismissMcpToggleError}
        />
      ) : null}
      {shown === 'plugins' || !open ? null : (
        <div
          key={place}
          ref={scroller}
          data-slot="thread-inspector-view"
          data-view={shown}
          onScroll={(event) => {
            if (shown === 'list') {
              listTop.current = event.currentTarget.scrollTop;
            }
          }}
          className="flex min-h-0 flex-1 flex-col gap-[12px] overflow-y-auto p-[12px] max-sm:gap-[16px] max-sm:p-[16px]">
          {page()}
        </div>
      )}
      {solo === null || !open ? null : (
        <AgentConnections
          {...agents}
          agent={solo}
          open={connectionsOpen}
          onOpenChange={setConnectionsOpen}
        />
      )}
      {!hasPlugins ? null : (
        <div
          ref={pluginsPanel}
          data-slot="thread-inspector-view"
          data-view="plugins"
          hidden={shown !== 'plugins'}
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-y-auto [reading-flow:flex-visual]',
            shown !== 'plugins' && 'hidden',
          )}>
          <PluginBlocks
            {...pluginProps}
            only={plugin === null ? null : item}
            onShow={open}
          />
        </div>
      )}
      <FailedReadsLine reads={failedReads} />
    </>
  );
  const back = (
    <Button
      ref={backButton}
      type="button"
      variant="ghost"
      size="icon"
      className={PHONE_TOUCH_TILE_CLASS}
      aria-label={shown !== 'list' ? 'Back' : 'Back to the chat'}
      onClick={shown === 'list' ? onClose : onBack}>
      <ChevronLeft className="size-4 max-sm:size-[20px]" />
    </Button>
  );

  if (phone) {
    return (
      <div
        ref={(node) => {
          panel.current = node;
        }}
        data-slot="thread-inspector"
        data-placement="page"
        hidden={!open}
        className={cn(
          'flex h-full min-h-0 w-full flex-col bg-sidebar',
          !open && 'hidden',
        )}>
        <div className="flex min-h-[56px] min-w-0 shrink-0 items-center gap-[4px] border-b border-border pr-[16px] pl-[2px]">
          {back}
          <div className="flex min-w-0 flex-1 flex-col">
            <PageHeading text={heading} className="text-[17px]/[22px]" />
            {shown === 'list' ? (
              <span className="truncate text-[13px]/[18px] text-muted-foreground">
                {title}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{body}</div>
      </div>
    );
  }

  return (
    <aside
      ref={panel}
      data-slot="thread-inspector"
      data-placement="column"
      aria-label="Details"
      style={style}
      hidden={!open}
      className={cn(
        'relative flex h-full min-h-0 w-[328px] shrink-0 flex-col bg-sidebar',
        // Drawn over the edge: a border would take 1px of the column's width.
        'before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-10 before:w-px before:bg-border',
        !open && 'hidden',
      )}>
      <div
        className={cn(
          'flex h-[46px] shrink-0 items-center gap-[4px] border-b border-border pr-[6px]',
          shown === 'list' ? 'pl-[16px]' : 'pl-[8px]',
        )}>
        {shown === 'list' ? null : back}
        <PageHeading
          text={heading}
          className={cn('text-[14px]', named ? 'shrink-0' : 'flex-1')}
        />
        {named ? (
          <span
            data-slot="inspector-of"
            title={title}
            className="min-w-0 flex-1 truncate pl-[8px] text-right text-[12px] text-muted-foreground">
            {title}
          </span>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Close details"
          title="Close details"
          onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{body}</div>
    </aside>
  );
}
