import { createContext, useContext } from 'react';

import { agentIconName, AgentIdentityContext } from '../agent-identity';
import { AgentGlyph } from '../components/agent-glyph';
import {
  type AvatarLook,
  type AvatarSize,
  avatarToneOf,
  MemberAvatar,
} from '../components/member-avatar';
import { CHAT_AGENT_KEY } from './agent-activity';

/** Who a lane of the chart is, as the chat's own cards show them. */
export interface WaterfallPerson {
  name: string;
  avatar?: AvatarLook | null;
  /** The CLI, whose glyph is the face of a chat's own agent. */
  agent?: string | null;
}

export type WaterfallPeople = ReadonlyMap<string, WaterfallPerson>;

export const WaterfallPeopleContext = createContext<WaterfallPeople>(new Map());

/** The chat's own agent carries no member id in the chart: its person stands under {@link CHAT_AGENT_KEY}, as its card does. */
const keyOf = (memberId: string | null): string => memberId ?? CHAT_AGENT_KEY;
const OWN_AGENT = 'Agent';

export type NameOf = (memberId: string | null) => string;

/** Names and colours the chart shares with the agents' cards: one agent, one colour everywhere. */
export function useWaterfallPeople(): {
  nameOf: NameOf;
  colourOf: (memberId: string | null) => string;
} {
  const people = useContext(WaterfallPeopleContext);
  return {
    nameOf: (memberId) =>
      people.get(keyOf(memberId))?.name ?? memberId ?? OWN_AGENT,
    colourOf: (memberId) =>
      `var(--${avatarToneOf(memberId ?? OWN_AGENT, people.get(keyOf(memberId))?.avatar ?? undefined)})`,
  };
}

export function WaterfallFace({
  memberId,
  size = 20,
}: {
  memberId: string | null;
  size?: AvatarSize;
}): React.JSX.Element {
  const people = useContext(WaterfallPeopleContext);
  const { nameOf } = useWaterfallPeople();
  const identities = useContext(AgentIdentityContext);
  const agent = memberId === null ? people.get(CHAT_AGENT_KEY)?.agent : null;
  if (agent !== null && agent !== undefined) {
    return (
      <span
        data-slot="agent-glyph"
        className="flex shrink-0 items-center justify-center text-hint"
        style={{ width: size, height: size }}>
        <AgentGlyph
          icon={agentIconName(identities, agent)}
          className="size-[16px]"
        />
      </span>
    );
  }
  return (
    <MemberAvatar
      name={nameOf(memberId)}
      colorKey={memberId ?? OWN_AGENT}
      avatar={people.get(keyOf(memberId))?.avatar}
      size={size}
      title=""
    />
  );
}
