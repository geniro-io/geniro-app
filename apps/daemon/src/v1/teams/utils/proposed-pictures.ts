import type { Team } from '../teams.types';

/** `team` with the faces `idOf` answers for named as pictures; every other field, a face's tone too, as it was. */
export function withPictures(
  team: Team,
  idOf: (memberId: string) => string | undefined,
): Team {
  return {
    ...team,
    members: team.members.map((member) => {
      const id = idOf(member.id);
      return id === undefined
        ? member
        : {
            ...member,
            avatar: {
              kind: 'picture' as const,
              value: id,
              ...(member.avatar?.tone === undefined
                ? {}
                : { tone: member.avatar.tone }),
            },
          };
    }),
  };
}
