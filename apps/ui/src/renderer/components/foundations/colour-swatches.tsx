import type { LucideIcon } from 'lucide-react';
import {
  Bug,
  Check,
  ChevronDown,
  CircleHelp,
  CircleX,
  LoaderCircle,
  Sparkles,
  Square,
  SquareTerminal,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import type * as React from 'react';

import { cn } from '../ui/utils';

type Swatch = { name: string; token: string; className: string };

type Tone =
  'info' | 'success' | 'violet' | 'attention' | 'destructive' | 'neutral';

const SURFACES: readonly Swatch[] = [
  { name: 'Window', token: '--window', className: 'bg-window' },
  { name: 'Side columns', token: '--sidebar', className: 'bg-sidebar' },
  { name: 'Page', token: '--background', className: 'bg-background' },
  { name: 'Blocks, fields', token: '--card', className: 'bg-card' },
  { name: 'Hover, selected, chips', token: '--accent', className: 'bg-accent' },
  { name: 'Text', token: '--foreground', className: 'bg-foreground' },
  {
    name: 'Secondary text',
    token: '--muted-foreground',
    className: 'bg-muted-foreground',
  },
  { name: 'Hints, meta', token: '--hint', className: 'bg-hint' },
  { name: 'Primary button', token: '--primary', className: 'bg-primary' },
];

const MEANING: readonly Swatch[] = [
  {
    name: 'New · working',
    token: '--info · --info-soft',
    className: 'bg-info',
  },
  {
    name: 'Improved · done',
    token: '--success · --success-soft',
    className: 'bg-success',
  },
  {
    name: 'Fixed · third kind',
    token: '--violet · --violet-soft',
    className: 'bg-violet',
  },
  {
    name: 'Needs you',
    token: '--attention · --attention-soft',
    className: 'bg-attention',
  },
  {
    name: 'Failed',
    token: '--destructive · --destructive-soft',
    className: 'bg-destructive',
  },
];

const SOFT: readonly Swatch[] = [
  { name: 'Soft sky', token: '--info-soft', className: 'bg-info-soft' },
  { name: 'Soft green', token: '--success-soft', className: 'bg-success-soft' },
  { name: 'Soft violet', token: '--violet-soft', className: 'bg-violet-soft' },
  {
    name: 'Soft caramel',
    token: '--attention-soft',
    className: 'bg-attention-soft',
  },
  {
    name: 'Soft crimson',
    token: '--destructive-soft',
    className: 'bg-destructive-soft',
  },
];

const TONE_FILL: Record<Tone, string> = {
  info: 'bg-info-soft',
  success: 'bg-success-soft',
  violet: 'bg-violet-soft',
  attention: 'bg-attention-soft',
  destructive: 'bg-destructive-soft',
  neutral: 'bg-accent',
};

const TONE_ICON: Record<Tone, string> = {
  info: 'text-info',
  success: 'text-success',
  violet: 'text-violet',
  attention: 'text-attention',
  destructive: 'text-destructive',
  neutral: 'text-muted-foreground',
};

const TONE_DOT: Record<Tone, string> = {
  info: 'bg-info',
  success: 'bg-success',
  violet: 'bg-violet',
  attention: 'bg-attention',
  destructive: 'bg-destructive',
  neutral: 'bg-hint',
};

const KINDS: readonly { label: string; tone: Tone; icon: LucideIcon }[] = [
  { label: 'New', tone: 'info', icon: Sparkles },
  { label: 'Improved', tone: 'success', icon: TrendingUp },
  { label: 'Fixed', tone: 'violet', icon: Bug },
  { label: 'Internal', tone: 'neutral', icon: Wrench },
];

const TYPES: readonly { label: string; tone: Tone }[] = [
  { label: 'Project', tone: 'info' },
  { label: 'Reference', tone: 'success' },
  { label: 'Feedback', tone: 'violet' },
  { label: 'About you', tone: 'neutral' },
];

const CHAT_STATES = [
  {
    label: 'working',
    icon: LoaderCircle,
    iconClass: 'text-info',
    labelClass: 'text-foreground',
  },
  {
    label: 'completed',
    icon: Check,
    iconClass: 'text-success',
    labelClass: 'text-foreground',
  },
  {
    label: 'needs you',
    icon: CircleHelp,
    iconClass: 'text-attention',
    labelClass: 'text-attention',
  },
  {
    label: 'failed',
    icon: CircleX,
    iconClass: 'text-destructive',
    labelClass: 'text-foreground',
  },
  {
    label: 'stopped',
    icon: Square,
    iconClass: 'text-hint',
    labelClass: 'text-foreground',
  },
] as const;

const AGENT_STATES = [
  { label: 'Ready', dotClass: 'bg-success', labelClass: 'text-foreground' },
  {
    label: 'Not signed in',
    dotClass: 'bg-attention',
    labelClass: 'text-attention',
  },
  {
    label: 'Not installed',
    dotClass: 'bg-destructive',
    labelClass: 'text-foreground',
  },
  {
    label: 'Update available',
    dotClass: 'bg-hint',
    labelClass: 'text-foreground',
  },
] as const;

function SwatchTile({ name, token, className }: Swatch): React.JSX.Element {
  return (
    <div className="min-w-0">
      <div
        className={cn('h-[44px] rounded-lg border border-border', className)}
      />
      <div className="mt-[6px] truncate text-[12px] font-medium text-foreground">
        {name}
      </div>
      <div className="mt-px text-[11.5px] leading-[1.35] text-hint">
        {token}
      </div>
    </div>
  );
}

function KindTag({
  label,
  tone,
  icon,
}: {
  label: string;
  tone: Tone;
  icon: LucideIcon;
}): React.JSX.Element {
  const Glyph = icon;
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-[6px] whitespace-nowrap rounded-md pl-[6px] pr-[8px] text-[12px] font-semibold text-foreground',
        TONE_FILL[tone],
      )}>
      <Glyph
        aria-hidden
        className={cn('size-[14px] shrink-0', TONE_ICON[tone])}
      />
      {label}
    </span>
  );
}

function TypeTag({
  label,
  tone,
}: {
  label: string;
  tone: Tone;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] items-center gap-[5px] whitespace-nowrap rounded-[4px] px-[6px] text-[11px] font-medium text-foreground',
        TONE_FILL[tone],
      )}>
      <span
        aria-hidden
        className={cn('size-[6px] rounded-full', TONE_DOT[tone])}
      />
      {label}
    </span>
  );
}

function AttentionRow(): React.JSX.Element {
  return (
    <div className="relative flex h-[48px] items-center gap-[12px] rounded-card bg-card px-[12px]">
      <span
        aria-hidden
        className="absolute inset-y-[8px] left-0 w-[3px] bg-attention"
      />
      <span className="flex size-[28px] shrink-0 items-center justify-center rounded-md bg-accent">
        <SquareTerminal
          aria-hidden
          className="size-[14px] text-muted-foreground"
        />
      </span>
      <span className="text-[13px] font-medium text-foreground">cursor</span>
      <span className="font-mono text-[12px] text-hint [font-variant-ligatures:none]">
        2026.11.22-e9042b2
      </span>
      <span className="ml-auto inline-flex items-center gap-[6px] whitespace-nowrap text-[12.5px] text-attention">
        <span aria-hidden className="size-[6px] rounded-full bg-attention" />
        Not signed in
      </span>
      <span className="inline-flex h-control items-center whitespace-nowrap rounded-control bg-accent px-[12px] text-[12.5px] font-medium text-foreground">
        Sign in
      </span>
      <ChevronDown aria-hidden className="size-[14px] shrink-0 text-hint" />
    </div>
  );
}

export function SurfaceSwatches(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-[10px]">
      {SURFACES.map((swatch) => (
        <SwatchTile key={swatch.name} {...swatch} />
      ))}
    </div>
  );
}

export function MeaningSwatches(): React.JSX.Element {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-[10px]">
      {[...MEANING, ...SOFT].map((swatch) => (
        <SwatchTile key={swatch.name} {...swatch} />
      ))}
    </div>
  );
}

export function MeaningInUse(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-[12px]">
      <div className="flex flex-wrap items-center gap-[8px]">
        {KINDS.map((kind) => (
          <KindTag
            key={kind.label}
            label={kind.label}
            tone={kind.tone}
            icon={kind.icon}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-[6px]">
        {TYPES.map((typeTag) => (
          <TypeTag
            key={typeTag.label}
            label={typeTag.label}
            tone={typeTag.tone}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px] text-[12.5px]">
        {CHAT_STATES.map((state) => (
          <span
            key={state.label}
            className={cn(
              'inline-flex items-center gap-[5px] whitespace-nowrap',
              state.labelClass,
            )}>
            <state.icon
              aria-hidden
              className={cn('size-[14px]', state.iconClass)}
            />
            {state.label}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px] text-[12.5px]">
        {AGENT_STATES.map((state) => (
          <span
            key={state.label}
            className={cn(
              'inline-flex items-center gap-[6px] whitespace-nowrap',
              state.labelClass,
            )}>
            <span
              aria-hidden
              className={cn('size-[6px] rounded-full', state.dotClass)}
            />
            {state.label}
          </span>
        ))}
      </div>
      <AttentionRow />
    </div>
  );
}
