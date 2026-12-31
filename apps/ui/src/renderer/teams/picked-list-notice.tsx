import { useState } from 'react';

import { ConfirmDialog } from '../components/confirm-dialog';
import { namesList } from '../components/mcp-server-labels';
import { Button } from '../components/ui/button';

const MAY_LACK =
  'A connection this list doesn’t show, such as one of a project’s folder, may turn on.';

/**
 * An agent that still loads only the connections picked for it, said over their
 * list, with the one press that gives each a switch instead. What it changes
 * for some connections, it names before it does.
 */
export function PickedListNotice({
  where,
  goesOff,
  unlisted,
  blocked,
  onSwitch,
}: {
  /** The accounts it is so on, by name; null where that is the whole agent. */
  where: readonly string[] | null;
  /** Connections that go off for an account that has them on now. */
  goesOff: readonly string[];
  /** Picked ones the list lacks now. */
  unlisted: readonly string[];
  /** Why it cannot be done now, or null. */
  blocked: string | null;
  onSwitch: () => void;
}): React.JSX.Element {
  const [asking, setAsking] = useState(false);
  return (
    <div
      data-slot="mcp-picked-list"
      className="flex flex-col items-start gap-[6px] rounded-control border border-border bg-card px-[12px] py-[10px] text-[12.5px] leading-[18px] wrap-anywhere text-muted-foreground max-sm:text-[13.5px] max-sm:leading-[20px]">
      <p className="m-0 text-[13px] font-medium text-foreground max-sm:text-[15px]">
        Only picked connections are on
        {where === null ? '' : ` on ${namesList(where)}`}
      </p>
      <p className="m-0">
        One you add later stays off. With switches it turns on by itself, and
        what is off in this list stays off. {MAY_LACK}
      </p>
      {/* One line whatever it says, so the list under it never moves. */}
      <span className="flex w-full min-w-0 items-center gap-[10px] pt-[2px]">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="shrink-0"
          disabled={blocked !== null}
          title={blocked ?? undefined}
          onClick={() =>
            goesOff.length + unlisted.length === 0
              ? onSwitch()
              : setAsking(true)
          }>
          Use switches
        </Button>
        {blocked === null ? null : (
          <span title={blocked} className="min-w-0 truncate">
            {blocked}
          </span>
        )}
      </span>
      <ConfirmDialog
        open={asking}
        title="Use switches instead of the picked list?"
        confirmLabel="Use switches"
        busyLabel="Switching…"
        confirmVariant="default"
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onSwitch();
        }}>
        {[
          ...(goesOff.length === 0
            ? []
            : [
                `One switch is for every account of the agent, so ${namesList(goesOff)} ${goesOff.length === 1 ? 'goes' : 'go'} off where ${goesOff.length === 1 ? 'it is' : 'they are'} on now.`,
              ]),
          ...(unlisted.length === 0
            ? []
            : [
                `${namesList(unlisted)} ${unlisted.length === 1 ? 'is' : 'are'} picked but not in the list now, so the list may lack others too.`,
              ]),
          MAY_LACK,
        ].join(' ')}
      </ConfirmDialog>
    </div>
  );
}
