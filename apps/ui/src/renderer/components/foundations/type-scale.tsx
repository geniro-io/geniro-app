import type * as React from 'react';
import { Fragment } from 'react';

import { cn } from '../ui/utils';

type TypeRole = {
  label: string;
  spec: string;
  className: string;
  sample: string;
};

const TYPE_ROLES: readonly TypeRole[] = [
  {
    label: 'Screen title',
    spec: '24 / 600',
    className: 'type-screen-title',
    sample: 'What would you like to do first?',
  },
  {
    label: 'Phone page title',
    spec: '22 / 650',
    className: 'type-phone-title',
    sample: 'Chats',
  },
  {
    label: 'Page header',
    spec: '14 / 600',
    className: 'type-page-header',
    sample: 'Settings › Memory',
  },
  {
    label: 'Group title',
    spec: '13 / 600',
    className: 'type-group-title',
    sample: 'Kept running',
  },
  {
    label: 'Body',
    spec: '13 / 400',
    className: 'type-body',
    sample: 'Keep the Mac awake while agents work',
  },
  {
    label: 'Body on a phone',
    spec: '15 / 400',
    className: 'text-[15px] leading-[1.5]',
    sample: 'Keep the Mac awake while agents work',
  },
  {
    label: 'Description',
    spec: '12.5 / 400',
    className: 'type-description',
    sample: 'Counted from when you archived the chat.',
  },
  {
    label: 'Meta',
    spec: '12 / 400',
    className: 'type-meta',
    sample: 'claude · completed · 1h',
  },
  {
    label: 'Code, paths',
    spec: '12 mono',
    className: 'type-mono',
    sample: '~/code/acme-shop pnpm test --watch',
  },
  {
    label: 'Figures',
    spec: 'tabular',
    className: 'type-figures text-[18px] font-semibold',
    sample: '$412.60 61h 20m 1,240',
  },
];

const PHONE_LABELS = ['Phone page title', 'Body on a phone'];

export function TypeScale(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[118px_minmax(0,1fr)_150px] items-baseline gap-x-[16px] gap-y-[6px]">
      {TYPE_ROLES.map((role) => (
        <Fragment key={role.label}>
          <span className="text-[12px] text-hint">{role.label}</span>
          <div className={cn('min-w-0 text-foreground', role.className)}>
            {role.sample}
          </div>
          <span className="whitespace-nowrap text-right font-mono text-[11.5px] text-hint [font-variant-ligatures:none]">
            {role.spec}
          </span>
        </Fragment>
      ))}
    </div>
  );
}

export function PhoneType(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[14px]">
      {TYPE_ROLES.filter((role) => PHONE_LABELS.includes(role.label)).map(
        (role) => (
          <div key={role.label} className="flex min-w-0 flex-col gap-[4px]">
            <div className="flex items-center justify-between gap-[12px]">
              <span className="text-[12px] text-hint">{role.label}</span>
              <span className="font-mono text-[11.5px] text-hint [font-variant-ligatures:none]">
                {role.spec}
              </span>
            </div>
            <div className={cn('min-w-0 text-foreground', role.className)}>
              {role.sample}
            </div>
          </div>
        ),
      )}
    </div>
  );
}
