import { createContext, useContext } from 'react';

import {
  type AvatarLook,
  type AvatarSize,
  avatarToneOf,
  MemberAvatar,
} from '../components/member-avatar';

/** Who a lane of the chart is, as the chat's own cards show them. */
export interface WaterfallPerson {
  name: string;
  avatar?: AvatarLook | null;
}

export type WaterfallPeople = ReadonlyMap<string, WaterfallPerson>;

export const WaterfallPeopleContext = createContext<WaterfallPeople>(new Map());

/** The chat's own agent, whose rows carry no member id. */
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
      memberId === null ? OWN_AGENT : (people.get(memberId)?.name ?? memberId),
    colourOf: (memberId) =>
      `var(--${avatarToneOf(memberId ?? OWN_AGENT, people.get(memberId ?? '')?.avatar ?? undefined)})`,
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
  return (
    <MemberAvatar
      name={nameOf(memberId)}
      colorKey={memberId ?? OWN_AGENT}
      avatar={people.get(memberId ?? '')?.avatar}
      size={size}
      title=""
    />
  );
}
