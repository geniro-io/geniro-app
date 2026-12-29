import {
  AgentCard,
  type AgentsPageProps,
  helperRowsOf,
  HelpersPage,
  PagesPage,
} from '../chats/agents-panel';

type CardsProps = Omit<AgentsPageProps, 'shown' | 'onShow' | 'called'> &
  Partial<React.ComponentProps<typeof PagesPage>> &
  Partial<
    Pick<
      React.ComponentProps<typeof HelpersPage>,
      'workflows' | 'onRevealWorkflow'
    >
  >;

/** Every agent's page under its name, as the Details draw them one at a time, then the run's helpers and pages. */
export function AgentCards({
  agents,
  chatAgents: _chatAgents,
  published = [],
  links = [],
  workflows = [],
  onRevealWorkflow,
  ...facts
}: CardsProps): React.JSX.Element {
  return (
    <>
      <ul data-slot="agent-cards">
        {agents.map((agent) => (
          <li key={agent.id}>
            <h3>{agent.name}</h3>
            <AgentCard {...facts} agent={agent} />
          </li>
        ))}
      </ul>
      <HelpersPage
        rows={helperRowsOf(agents, facts.shellsByAgent, facts.tasksByAgent)}
        workflows={workflows}
        onOpenSubagent={facts.onOpenSubagent}
        onRevealWorkflow={onRevealWorkflow}
      />
      <PagesPage published={published} links={links} />
    </>
  );
}
