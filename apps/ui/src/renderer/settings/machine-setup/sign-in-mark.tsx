import { Check, X } from 'lucide-react';
import { useContext, useEffect, useRef, useState } from 'react';

import {
  agentIconName,
  AgentIdentityContext,
  agentMark,
} from '../../agent-identity';
import { AgentGlyph } from '../../components/agent-glyph';
import { AgentMarkImage } from '../../components/agent-mark';
import { CodeHostMark } from '../../components/code-host-mark';
import { RewardBurst } from '../../components/reward';
import { Spinner } from '../../components/ui/spinner';
import { cn } from '../../components/ui/utils';
import { isIn, type SignInRow, type Tone } from './sign-in-words';

const GLYPH = 'size-[18px] max-sm:size-[20px]';

/** The vendor's logo where the daemon sends one; a logo's padded file is drawn past the tile's glyph. */
function Glyph({
  row: {
    id,
    signIn: { agent },
  },
}: {
  row: SignInRow;
}): React.JSX.Element {
  const identities = useContext(AgentIdentityContext);
  if (agent === null) {
    return (
      <CodeHostMark
        host={id === 'gitlab' ? 'gitlab' : 'github'}
        className={GLYPH}
      />
    );
  }
  const mark = agentMark(identities, agent);
  return mark === null ? (
    <AgentGlyph icon={agentIconName(identities, agent)} className={GLYPH} />
  ) : (
    <AgentMarkImage
      mark={mark}
      className={cn(
        'max-w-none shrink-0',
        mark.padded ? 'size-[32px] max-sm:size-[35px]' : GLYPH,
      )}
    />
  );
}

const REWARD_MS = 600;

/** True for a moment after `earned` turned true in front of the user. */
function useEarnedNow(earned: boolean, ms = REWARD_MS): boolean {
  const was = useRef(earned);
  const [plays, setPlays] = useState(false);
  useEffect(() => {
    const before = was.current;
    was.current = earned;
    if (!earned || before) {
      return;
    }
    setPlays(true);
    const timer = window.setTimeout(() => setPlays(false), ms);
    return () => window.clearTimeout(timer);
  }, [earned, ms]);
  return earned && plays;
}

const BADGE =
  'absolute -right-[5px] -bottom-[5px] flex size-[18px] items-center justify-center rounded-full border-2 border-(--mark-ground) text-(--mark-ground)';

/** An agent's sign with how its sign-in stands. The ground under it is `--mark-ground` of the row. */
export function SignInMark({
  row,
  busy,
  tone,
}: {
  row: SignInRow;
  busy: boolean;
  tone: Tone;
}): React.JSX.Element {
  const justIn = useEarnedNow(isIn(row));
  return (
    <span
      aria-hidden="true"
      className="relative flex size-[32px] shrink-0 items-center justify-center rounded-card bg-accent max-sm:size-[36px]">
      <Glyph row={row} />
      {busy ? (
        <>
          <span className="absolute -inset-[4px] rounded-dialog border-2 border-info/30" />
          <span className="absolute -right-[7px] -bottom-[7px] flex size-[18px] items-center justify-center rounded-full bg-(--mark-ground)">
            <Spinner className="size-[14px]" />
          </span>
        </>
      ) : tone === 'plain' ? null : (
        <span
          className={cn(
            BADGE,
            tone === 'ok'
              ? 'bg-success'
              : tone === 'warn'
                ? 'bg-attention'
                : 'bg-destructive',
            justIn && 'practice-check-pop',
          )}>
          {tone === 'ok' ? (
            <Check className="size-[10px]" strokeWidth={3} />
          ) : tone === 'bad' ? (
            <X className="size-[10px]" strokeWidth={3} />
          ) : (
            <span className="text-[11px] leading-none font-bold">!</span>
          )}
        </span>
      )}
      {justIn ? <RewardBurst /> : null}
    </span>
  );
}
