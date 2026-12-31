import { useState } from 'react';

import { ErrorText } from '../components/error-text';
import { Field } from '../components/field';
import { DataState } from '../components/load-state';
import { MemberAvatar } from '../components/member-avatar';
import { isTypedText } from '../components/typed-text';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Dialog } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Select } from '../components/ui/select';
import { type DaemonApis, describeDaemonError } from '../daemon-api';
import type { ProjectRef } from '../projects/use-projects';
import { announceTeamsChanged } from '../teams/team-write-signals';
import { visibleIn } from './library-scope';
import type { SavedAgentsRead } from './use-saved-agents';

const EVERY_PROJECT = '';

/** A new team of agents that already exist. Open it by mounting it. */
export function NewTeamDialog({
  api,
  saved,
  projects,
  onClose,
  onCreated,
  onNewAgent,
}: {
  api: DaemonApis['teams'];
  saved: SavedAgentsRead;
  projects: readonly ProjectRef[];
  onClose: () => void;
  onCreated: (slug: string) => void;
  /** Goes to make an agent first, when there is none. */
  onNewAgent: () => void;
}): React.JSX.Element {
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(EVERY_PROJECT);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [lead, setLead] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { agents } = saved;
  const offered = visibleIn(
    agents,
    projectId === EVERY_PROJECT ? null : projectId,
  );
  const members = offered.filter((agent) => chosen.includes(agent.id));
  const leadId =
    members.find((agent) => agent.id === lead)?.id ?? members[0]?.id ?? null;
  const ready = name.trim() !== '' && leadId !== null;
  const submit = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const saved = await api.createTeamOfAgents({
        createTeamOfAgentsDto: {
          definition: {
            name: name.trim(),
            instructionBlocks: [],
            lead: leadId!,
            members: members.map((agent) => ({
              id: agent.id,
              uses: agent.id,
            })),
            ...(projectId === EVERY_PROJECT ? {} : { project: projectId }),
          },
        },
      });
      announceTeamsChanged();
      onCreated(saved.slug);
    } catch (err) {
      setError(describeDaemonError(err));
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      closeHeld={busy}
      holdsText={() => isTypedText(name)}
      title="New team">
      <DataState
        what="agents"
        data={saved.loaded ? agents : null}
        error={
          saved.failed && !saved.loaded
            ? 'The background service did not answer.'
            : null
        }
        onRetry={saved.reload}
        loading="Loading agents…"
        isEmpty={(list) => list.length === 0}
        empty={
          <div className="flex flex-col gap-3">
            <p className="m-0 type-description text-muted-foreground">
              A team is made of agents. Create one first.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" onClick={onNewAgent}>
                New agent
              </Button>
            </div>
          </div>
        }>
        {() => (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (ready && !busy) {
                void submit();
              }
            }}>
            <Field label="Name" htmlFor="new-team-name">
              <Input
                id="new-team-name"
                value={name}
                maxLength={80}
                placeholder="Docs Desk"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Available in">
              <Select
                aria-label="Available in"
                value={projectId}
                groups={[
                  {
                    items: [
                      { value: EVERY_PROJECT, label: 'Every project' },
                      ...projects.map((entry) => ({
                        value: entry.id,
                        label: entry.name,
                      })),
                    ],
                  },
                ]}
                onValueChange={setProjectId}
              />
            </Field>
            <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
              <legend className="mb-1.5 p-0 text-sm font-medium">Agents</legend>
              <div
                className="flex max-h-[220px] min-w-0 flex-col gap-[2px] overflow-y-auto"
                data-slot="new-team-agents">
                {offered.map((agent) => (
                  <div
                    key={agent.id}
                    className="flex min-h-[32px] min-w-0 items-center">
                    <Checkbox
                      checked={chosen.includes(agent.id)}
                      onCheckedChange={(on) =>
                        setChosen((current) =>
                          on
                            ? [...current, agent.id]
                            : current.filter((id) => id !== agent.id),
                        )
                      }
                      label={
                        <span className="flex min-w-0 items-center gap-[8px]">
                          <MemberAvatar
                            name={agent.agent.name}
                            avatar={agent.agent.avatar}
                            colorKey={agent.id}
                            size={20}
                          />
                          <span className="min-w-0 truncate">
                            {agent.agent.name}
                          </span>
                        </span>
                      }
                    />
                  </div>
                ))}
              </div>
            </fieldset>
            <Field
              label="Lead"
              hint="Takes the first message and can call the others.">
              <Select
                aria-label="Lead"
                value={leadId}
                placeholder="Choose agents first"
                disabled={members.length === 0}
                groups={[
                  {
                    items: members.map((agent) => ({
                      value: agent.id,
                      label: agent.agent.name,
                    })),
                  },
                ]}
                onValueChange={setLead}
              />
            </Field>
            {error === null ? null : <ErrorText>{error}</ErrorText>}
            <div data-keyboard-actions="" className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" busy={busy} disabled={!ready}>
                Create
              </Button>
            </div>
          </form>
        )}
      </DataState>
    </Dialog>
  );
}
