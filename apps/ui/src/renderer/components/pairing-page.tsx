import * as React from 'react';

import { Logo } from './logo';

/**
 * The page a phone's browser sees before the app: the logo, one title, one
 * line under it, then what to do. It starts at the top and is drawn closer
 * together where the keyboard leaves little room.
 */
export function PairingPage({
  title,
  lead,
  children,
}: {
  title: string;
  lead: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-h-full w-full flex-col items-center bg-background px-[24px] pt-[calc(env(safe-area-inset-top)+48px)] pb-[24px] text-center sm:justify-center sm:pt-[24px] [@media(max-height:480px)]:pt-[calc(env(safe-area-inset-top)+12px)]">
      <div className="flex w-full max-w-[340px] flex-col">
        <Logo
          size="nav"
          className="h-[40px] self-center [@media(max-height:480px)]:h-[24px]"
        />
        <h1 className="type-phone-title m-0 mt-[28px] [@media(max-height:480px)]:mt-[10px]">
          {title}
        </h1>
        <p className="m-0 mt-[6px] text-[15px] leading-[1.45] text-muted-foreground">
          {lead}
        </p>
        {children}
      </div>
    </div>
  );
}
