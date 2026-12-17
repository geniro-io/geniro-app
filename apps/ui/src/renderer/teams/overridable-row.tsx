import { RotateCcw } from 'lucide-react';
import { useId } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import { SettingRow } from '../components/setting-row';
import { Button } from '../components/ui/button';
import { Tag } from '../components/ui/tag';
import { cn } from '../components/ui/utils';
import { ProjectTag } from './project-mark';

/** Where a row's value comes from in a project's scope; null in the shared scope. */
export interface RowScope {
  projectName: string;
  /** The project's colour: the dot of the tag that marks what it overrides. */
  projectColor?: ProfileColor | null;
  overridden: boolean;
  teamValue: string;
  onReset: () => void;
}

type ScopeProps = Omit<RowScope, 'overridden'> & {
  label: string;
  overridden: boolean;
};

/**
 * A quiet Team tag while a value shows the team's; the project's dot and name
 * once it is the project's own.
 */
function ScopeTag({
  label,
  projectName,
  projectColor = null,
  overridden,
}: ScopeProps): React.JSX.Element {
  if (!overridden) {
    return (
      <Tag
        variant="neutral"
        data-slot="scope-mark"
        data-scope="team"
        title={`The team’s value; change it to set ${label} for ${projectName} only`}>
        Team
      </Tag>
    );
  }
  return (
    <span
      data-slot="scope-mark"
      data-scope="project"
      className="flex shrink-0 items-center">
      <ProjectTag projectName={projectName} color={projectColor} />
    </span>
  );
}

/** Brings the team's value back; drawn only once the value is the project's own. */
function ScopeReset({
  label,
  projectName,
  teamValue,
  onReset,
}: Pick<
  ScopeProps,
  'label' | 'projectName' | 'teamValue' | 'onReset'
>): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="shrink-0 rounded-control text-muted-foreground hover:text-foreground max-sm:size-11"
      aria-label={`Reset ${label} to the team’s for ${projectName}`}
      title={`Back to the team’s: ${teamValue}`}
      onClick={onReset}>
      <RotateCcw className="size-[14px]" />
    </Button>
  );
}

/** The group heading's mark: the tag, and the reset beside it once overridden. */
export function ScopeMark(props: ScopeProps): React.JSX.Element {
  if (!props.overridden) {
    return <ScopeTag {...props} />;
  }
  return (
    <span className="flex shrink-0 items-center gap-[4px]">
      <ScopeTag {...props} />
      <ScopeReset {...props} />
    </span>
  );
}

/**
 * A member setting in a project's scope. The control is always live: changing
 * it makes the value this project's own, marked by the project's tag and a
 * reset that brings the team's value back. The marks sit in the value column,
 * because the label column is too narrow to carry a tag beside its name.
 */
export function OverridableRow({
  label,
  children,
  ...scope
}: RowScope & {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const teamId = useId();
  return (
    <div
      data-slot="overridable-row"
      data-overridden={scope.overridden || undefined}>
      <SettingRow width="compact" label={label}>
        {/* A control too wide to stand beside the tag takes the line under it. */}
        <div className="flex min-w-0 flex-wrap items-center gap-[6px]">
          <ScopeTag label={label} {...scope} />
          <div className="flex min-w-0 flex-auto items-center gap-[6px]">
            <div
              className="min-w-0 flex-1 [&>*]:max-w-full"
              aria-describedby={scope.overridden ? teamId : undefined}>
              {children}
            </div>
            {scope.overridden ? <ScopeReset label={label} {...scope} /> : null}
          </div>
        </div>
        {scope.overridden ? (
          <span id={teamId} className="sr-only">
            Team: {scope.teamValue}
          </span>
        ) : null}
      </SettingRow>
    </div>
  );
}

/**
 * Several member settings that belong together (the model's axes, the pool):
 * a heading row on the same grid as the rows under it, then the live controls,
 * marked as one.
 */
export function OverridableGroup({
  label,
  bare = false,
  children,
  ...scope
}: RowScope & {
  label: string;
  /** Outside a card: no row padding to line up with. */
  bare?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="overridable-group"
      data-overridden={scope.overridden || undefined}
      className={cn('flex flex-col', bare && 'gap-2')}>
      <div
        className={cn('flex min-w-0 items-center gap-2', !bare && 'px-3 pt-2')}>
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          {label}
        </span>
        <ScopeMark label={label} {...scope} />
      </div>
      {scope.overridden ? (
        <span className="sr-only">Team: {scope.teamValue}</span>
      ) : null}
      {children}
    </div>
  );
}

/** A plain setting row in the shared scope, an {@link OverridableRow} in a project's. */
export function ScopedSettingRow({
  label,
  scope,
  children,
}: {
  label: string;
  scope: RowScope | null;
  children: React.ReactNode;
}): React.JSX.Element {
  return scope === null ? (
    <SettingRow width="compact" label={label}>
      {children}
    </SettingRow>
  ) : (
    <OverridableRow label={label} {...scope}>
      {children}
    </OverridableRow>
  );
}

/** The rows as they are in the shared scope, an {@link OverridableGroup} in a project's. */
export function ScopedGroup({
  label,
  scope,
  bare = false,
  children,
}: {
  label: string;
  scope: RowScope | null;
  bare?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return scope === null ? (
    <>{children}</>
  ) : (
    <OverridableGroup label={label} bare={bare} {...scope}>
      {children}
    </OverridableGroup>
  );
}
