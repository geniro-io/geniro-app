import { GitBranch } from 'lucide-react';

import type { GitInfo } from '../../shared/contracts';
import type { MenuGroup } from '../components/ui/menu';
import { Select } from '../components/ui/select';
import { branchGroups } from './branch-groups';

/**
 * The switch menu's rows: every branch of the folder, a branch checked out in
 * another worktree named where it is.
 *
 * Named where it is, and still PICKABLE. git will not check it out twice, so the
 * switch is refused either way — but a disabled row would be a dead end, where
 * picking it produces the strip's offer to run in the folder that already has it.
 * The leaf alone: the full path is what the offer states, and a menu row this wide
 * would push every branch name out of view.
 */
export function branchMenuGroups(info: GitInfo): MenuGroup[] {
  return branchGroups(info.branches, (b) => {
    const held = info.worktrees.find((entry) => entry.branch === b);
    return {
      value: b,
      label: b,
      ...(held ? { hint: `in ${leafOf(held.path)}` } : {}),
    };
  });
}

/** The last segment of a path — what a worktree is recognised by. */
function leafOf(path: string): string {
  const parts = path.split('/').filter((part) => part !== '');
  return parts[parts.length - 1] ?? path;
}

/**
 * Sentinel for {@link BranchValueSelect}'s "no opinion" row. A git refname is
 * never empty, so no real branch can collide with it.
 */
const ANY_BRANCH = '';

/**
 * The branch chip a saved run configuration is EDITED with — it records a name
 * and switches nothing.
 */
export function BranchValueSelect({
  info,
  value,
  onChange,
}: {
  /** Git state of the folder the configuration points at, for the row list. */
  info: GitInfo;
  /** The recorded branch, or null to take whatever is checked out. */
  value: string | null;
  onChange: (branch: string | null) => void;
}): React.JSX.Element | null {
  if (!info.isRepo) {
    return null;
  }
  // A branch the folder no longer has is still the user's stored answer, so it
  // is added back as its own row rather than silently reading as unset — the
  // same rule the model and effort chips follow for an off-list value.
  const known = info.branches.includes(value ?? '');
  return (
    <Select
      variant="ghost"
      // The SENTINEL, not `null`: `Select` matches a row by `item.value ===
      // value`, so a null matches no row and a real choice would read as
      // "nothing chosen" — no checkmark, and the trigger on its placeholder.
      value={value ?? ANY_BRANCH}
      placeholder="branch in use"
      searchPlaceholder="Search branches…"
      aria-label="Branch this setup checks out"
      title="Branch to switch to when this setup is used"
      className="max-w-40"
      flexible
      leadingIcon={<GitBranch />}
      groups={[
        { items: [{ value: ANY_BRANCH, label: 'Whatever is checked out' }] },
        ...branchGroups(
          value !== null && !known ? [...info.branches, value] : info.branches,
          (b) => ({ value: b, label: b }),
        ),
      ]}
      onValueChange={(next) => onChange(next === ANY_BRANCH ? null : next)}
    />
  );
}
