import {
  ChevronRight,
  FileText,
  type LucideIcon,
  Plus,
  UsersRound,
} from 'lucide-react';
import { createElement, useState } from 'react';

import type { OnboardingProgress } from '../../shared/contracts';
import { ErrorText } from '../components/error-text';
import { Field } from '../components/field';
import { LiveTextarea } from '../components/live-text-fields';
import { useOwnLiveValue } from '../components/live-value';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { macDialogRow } from '../remote/on-your-mac';

export type FirstTeamWay = OnboardingProgress['teamMethod'];

const OTHER_WAYS: readonly {
  way: Exclude<FirstTeamWay, 'ai'>;
  icon: LucideIcon;
  title: string;
  detail: string;
}[] = [
  {
    way: 'example',
    icon: UsersRound,
    title: 'Start with an example',
    detail: 'Three agents: one plans, one builds, one reviews.',
  },
  {
    way: 'graph',
    icon: Plus,
    title: 'Start empty',
    detail: 'One agent. You add the others yourself.',
  },
  {
    way: 'import',
    icon: FileText,
    title: 'Open a team file',
    detail: 'A .yaml file exported from Geniro.',
  },
];

/** The ways into a first team, asked when the setup's last step ends in Make a team. Open it by mounting it. */
export function FirstTeamDialog({
  brief: initialBrief,
  onStart,
  onClose,
}: {
  brief: string;
  /** Makes the team; rejects with the words to show, and the dialog stays. */
  onStart: (way: FirstTeamWay, brief: string) => Promise<void>;
  onClose: () => void;
}): React.JSX.Element {
  const brief = useOwnLiveValue(initialBrief);
  const [busy, setBusy] = useState<FirstTeamWay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = (way: FirstTeamWay): void => {
    setBusy(way);
    setError(null);
    onStart(way, brief.get().trim()).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      closeHeld={busy !== null}
      title="New team"
      className="max-w-[460px]">
      <form
        className="flex flex-col gap-[14px]"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy === null) {
            start('ai');
          }
        }}>
        <Field
          label="Describe the job"
          htmlFor="first-team-brief"
          hint={
            <span className="max-sm:text-[13px]">
              Geniro makes a team and opens a chat with this text in the field.
              Nothing runs until you send it.
            </span>
          }>
          <LiveTextarea
            id="first-team-brief"
            autoFocus
            text={brief}
            rows={4}
            maxLength={4000}
            placeholder="Fix small bugs in the billing service, with a review before I see them."
          />
        </Field>
        {error === null ? null : <ErrorText>{error}</ErrorText>}
        <div data-keyboard-actions="" className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            busy={busy === 'ai'}
            disabled={busy !== null && busy !== 'ai'}>
            Make the team
          </Button>
        </div>
        <div className="flex flex-col border-t border-border pt-[8px]">
          {OTHER_WAYS.map(({ way, icon, title, detail }) => {
            const { disabled, hint } =
              way === 'import' ? macDialogRow() : { hint: undefined };
            return (
              <button
                key={way}
                type="button"
                disabled={disabled === true || busy !== null}
                onClick={() => start(way)}
                className="-mx-[8px] flex min-h-touch items-center gap-[12px] rounded-lg px-[8px] py-[6px] text-left transition-colors duration-fast ease-standard is-hover:bg-accent focus-outline-inset disabled:opacity-60">
                {createElement(icon, {
                  className: 'size-[16px] shrink-0 text-muted-foreground',
                  'aria-hidden': true,
                })}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[13px] leading-[18px] font-medium max-sm:text-[15px]">
                    {title}
                  </span>
                  <span className="text-[12px] leading-[17px] text-muted-foreground max-sm:text-[13px]">
                    {detail}
                  </span>
                </span>
                {hint === undefined ? (
                  <ChevronRight
                    aria-hidden="true"
                    className="size-[14px] shrink-0 text-hint"
                  />
                ) : (
                  <span className="shrink-0 text-[12px] text-muted-foreground max-sm:text-[13px]">
                    {hint}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </form>
    </Dialog>
  );
}
