import { Fragment, useId, useState } from 'react';

import { CopyButton } from '../components/copy-button';
import { SettingsList } from '../components/settings-panel';
import { Expand } from '../components/ui/expand';
import { FoldChevron } from '../components/ui/fold-chevron';
import { cn } from '../components/ui/utils';

const LINE_CLASS =
  'flex min-h-[40px] w-full min-w-0 items-baseline gap-[16px] px-[14px] py-[10px] text-left text-[13px] leading-[20px] max-sm:min-h-[48px] max-sm:py-[13px] max-sm:text-[15px] max-sm:leading-[22px]';

const VALUE_CLASS =
  'min-w-0 flex-1 text-right wrap-anywhere text-muted-foreground';

/** What is known of a connection, a line each in one card. */
export function ServerFacts({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <SettingsList data-slot="mcp-server-facts" className="overflow-hidden">
      {children}
    </SettingsList>
  );
}

/** A path or a command with a line break after each "/", so a long one wraps on its separators. */
function breakAfterSlashes(value: string): React.ReactNode {
  return value.split(/(?<=\/)/).map((part, index) => (
    <Fragment key={index}>
      {part}
      {part.endsWith('/') ? <wbr /> : null}
    </Fragment>
  ));
}

export function ServerFact({
  label,
  value,
  copy = null,
}: {
  label: string;
  value: string;
  /** What the copy button puts on the clipboard, with its label; no button when null. */
  copy?: { text: string; label: string } | null;
}): React.JSX.Element {
  return (
    <li data-slot="mcp-server-fact" className={LINE_CLASS}>
      <span className="shrink-0">{label}</span>
      <span title={value} className={VALUE_CLASS}>
        {copy === null ? value : breakAfterSlashes(value)}
      </span>
      {copy === null ? null : (
        <CopyButton
          text={copy.text}
          label={copy.label}
          className="-my-[4px] -mr-[6px] shrink-0 self-start"
        />
      )}
    </li>
  );
}

/** A fact that opens in place to what changes it. */
export function ServerFactFold({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <li data-slot="mcp-server-fact">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
        className={cn(LINE_CLASS, 'cursor-pointer focus-outline-inset')}>
        <span className="shrink-0">{label}</span>
        <span className={VALUE_CLASS}>{value}</span>
        <FoldChevron
          open={open}
          className="size-[14px] shrink-0 self-center text-hint"
        />
      </button>
      <Expand open={open} id={bodyId}>
        {children}
      </Expand>
    </li>
  );
}
