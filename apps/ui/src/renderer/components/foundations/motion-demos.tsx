import { Play } from 'lucide-react';
import type * as React from 'react';
import { Fragment, useState } from 'react';

import { cn } from '../ui/utils';

const MOTION_ROWS = [
  {
    token: 'motion-fast',
    value: '120 ms',
    use: "Hover tone, switch, checkbox, a button's label change.",
  },
  {
    token: 'motion-base',
    value: '160–180 ms',
    use: 'Notice and tooltip appearing, the alert strip, a row opening.',
  },
  {
    token: 'motion-panel',
    value: '200–220 ms',
    use: 'Side sheet, bottom sheet, dialog.',
  },
  {
    token: 'ease-standard',
    value: '.2, 0, 0, 1',
    use: 'Quick start and soft stop; leaving takes a third less time than arriving.',
  },
  {
    token: 'reduced motion',
    value: '120 ms',
    use: 'With Reduce motion on in macOS: fades only, no movement.',
  },
];

export function MotionTable(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[150px_86px_minmax(0,1fr)] items-baseline gap-x-[14px] gap-y-[8px] text-[12.5px] text-foreground">
      {MOTION_ROWS.map((row) => (
        <Fragment key={row.token}>
          <span className="whitespace-nowrap font-mono text-[11.5px] text-muted-foreground [font-variant-ligatures:none]">
            {row.token}
          </span>
          <span className="whitespace-nowrap font-mono text-[11.5px] text-muted-foreground [font-variant-ligatures:none]">
            {row.value}
          </span>
          <span className="leading-[1.45] text-muted-foreground">
            {row.use}
          </span>
        </Fragment>
      ))}
    </div>
  );
}

function SwitchStage({ on }: { on: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        'relative h-[24px] w-[40px] rounded-full transition-colors duration-fast ease-standard',
        on ? 'bg-primary' : 'bg-switch-background',
      )}>
      <span
        className={cn(
          'absolute left-[2px] top-[2px] size-[20px] rounded-full bg-card shadow-panel-sm transition-transform duration-fast ease-standard motion-reduce:transition-opacity',
          on && 'translate-x-[16px]',
        )}
      />
    </span>
  );
}

function RowHoverStage({ on }: { on: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        'flex h-[30px] w-[70%] items-center rounded-md px-[10px] text-[12.5px] text-muted-foreground transition-colors duration-fast ease-standard',
        on && 'bg-accent text-foreground',
      )}>
      Fix checkout totals
    </span>
  );
}

function AlertStripStage({ on }: { on: boolean }): React.JSX.Element {
  return (
    <>
      <span
        className={cn(
          'absolute inset-x-0 top-0 flex h-0 items-center overflow-hidden whitespace-nowrap bg-attention-soft px-[10px] text-[12px] text-foreground transition-[height] duration-base ease-standard motion-reduce:transition-opacity',
          on && 'h-[26px]',
        )}>
        Your session expires in 5 minutes
      </span>
      <span
        className={cn(
          'absolute inset-x-[10px] top-[10px] flex flex-col transition-transform duration-base ease-standard motion-reduce:transition-opacity',
          on && 'translate-y-[26px]',
        )}>
        {[0, 1, 2].map((line) => (
          <span
            key={line}
            className="mb-[10px] block h-[8px] rounded-[4px] bg-accent"
          />
        ))}
      </span>
    </>
  );
}

function RowExpandStage({ on }: { on: boolean }): React.JSX.Element {
  return (
    <span className="flex w-[78%] flex-col">
      <span className="mb-[5px] block h-[20px] rounded-[5px] bg-accent" />
      <span className="mb-[5px] block h-[20px] rounded-[5px] bg-accent" />
      <span
        className={cn(
          'grid transition-[grid-template-rows] duration-base ease-standard motion-reduce:transition-opacity',
          on ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}>
        <span className="block overflow-hidden">
          <span className="mb-[5px] block h-[24px] rounded-[5px] border border-border bg-card" />
        </span>
      </span>
    </span>
  );
}

function SideSheetStage({ on }: { on: boolean }): React.JSX.Element {
  return (
    <>
      <span className="text-[12px] text-muted-foreground">Page</span>
      <span
        className={cn(
          'absolute inset-y-0 right-0 flex w-[46%] items-center justify-center border-l border-border bg-sidebar text-[12px] text-muted-foreground transition-transform duration-panel ease-standard motion-reduce:transition-opacity',
          on ? 'translate-x-0' : 'translate-x-full',
        )}>
        Side sheet
      </span>
    </>
  );
}

function NoticeStage({ on }: { on: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        '-translate-x-1/2 absolute bottom-[10px] left-1/2 whitespace-nowrap rounded-lg border border-border bg-card px-[10px] py-[6px] text-[12px] text-foreground opacity-0 shadow-panel-md transition-[opacity,transform] duration-base ease-standard motion-reduce:transition-opacity',
        on ? 'translate-y-0 opacity-100' : 'translate-y-[6px]',
      )}>
      Changes saved
    </span>
  );
}

function PlayDemo({
  title,
  time,
  stage,
}: {
  title: string;
  time: string;
  stage: (on: boolean) => React.JSX.Element;
}): React.JSX.Element {
  const [on, setOn] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-[10px] rounded-card bg-card p-[12px]">
      <div className="flex items-center gap-[8px] text-[12.5px] font-medium text-foreground">
        {title}
        <span className="font-mono text-[11.5px] font-normal text-hint [font-variant-ligatures:none]">
          {time}
        </span>
        <button
          type="button"
          aria-pressed={on}
          onClick={() => setOn((value) => !value)}
          className="focus-outline ml-auto inline-flex h-[24px] cursor-pointer items-center gap-[5px] rounded-md bg-accent px-[9px] text-[12px] font-medium text-foreground">
          <Play aria-hidden className="size-[12px] fill-current" />
          Play
        </button>
      </div>
      <div className="relative flex h-[86px] items-center justify-center overflow-hidden rounded-lg bg-background">
        {stage(on)}
      </div>
    </div>
  );
}

export function MotionDemos(): React.JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-[12px]">
      <PlayDemo
        title="Switch"
        time="120 ms"
        stage={(on) => <SwitchStage on={on} />}
      />
      <PlayDemo
        title="Row hover"
        time="120 ms"
        stage={(on) => <RowHoverStage on={on} />}
      />
      <PlayDemo
        title="Alert strip"
        time="180 ms"
        stage={(on) => <AlertStripStage on={on} />}
      />
      <PlayDemo
        title="Row expand"
        time="180 ms"
        stage={(on) => <RowExpandStage on={on} />}
      />
      <PlayDemo
        title="Side sheet"
        time="220 ms"
        stage={(on) => <SideSheetStage on={on} />}
      />
      <PlayDemo
        title="Notice"
        time="180 ms"
        stage={(on) => <NoticeStage on={on} />}
      />
    </div>
  );
}
