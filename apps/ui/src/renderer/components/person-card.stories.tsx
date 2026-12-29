import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { MemberAvatar } from './member-avatar';
import { AddPersonCard, PersonCard, PersonGrid } from './person-card';

const PEOPLE: readonly {
  name: string;
  aside?: string;
  job: string;
  mark?: string;
  foot: string;
}[] = [
  {
    name: 'Mira',
    aside: 'Manager',
    job: 'Routes the work and reports back.',
    foot: 'Claude · Opus 5.6',
  },
  {
    name: 'Kenji',
    aside: 'Senior Engineer',
    job: 'Builds the hard changes: reproduces a failure first, keeps every step small and hands over only what the tests prove, whoever asked for it.',
    foot: 'Claude · Opus 5.6',
  },
  { name: 'Tess', job: '', foot: 'Codex · high' },
  {
    name: 'Dmitri-Alexander the Third of the Platform Team',
    job: 'Reviews everything that touches the release and the migrations',
    mark: ' · lead',
    foot: 'gpt-5.5-codex-max-preview · extra high',
  },
];

function face(name: string) {
  return (size: 40 | 44): React.JSX.Element => (
    <MemberAvatar name={name} colorKey={name} size={size} />
  );
}

function Grid(): React.JSX.Element {
  return (
    <PersonGrid label="Members">
      {PEOPLE.map(({ name, aside, job, mark, foot }, index) => (
        <PersonCard
          key={name}
          label={`Open ${name}`}
          onOpen={() => {}}
          avatar={face(name)}
          name={name}
          aside={aside}
          job={job}
          mark={mark}
          selected={index === 1}
          foot={<span className="truncate">{foot}</span>}
        />
      ))}
      <AddPersonCard label="Add member" onAdd={() => {}} />
    </PersonGrid>
  );
}

const meta = {
  title: 'Components/PersonCard',
  component: PersonCard,
  args: {
    label: 'Open Mira',
    onOpen: () => {},
    avatar: face('Mira'),
    name: 'Mira',
    job: 'Manager',
    foot: 'Opus 5.6 · high',
  },
  decorators: [
    (story) => (
      <div className="w-[520px]">
        <PersonGrid label="Members">{story()}</PersonGrid>
      </div>
    ),
  ],
} satisfies Meta<typeof PersonCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** A grid with the open person, one without a job, a long name cut, and the card that adds one; rows at a phone's width. */
export const Sheet: Story = {
  decorators: [(story) => <>{story()}</>],
  render: () => (
    <ThemePair surface="page">
      <div className="flex w-[900px] flex-col gap-[16px]">
        <Grid />
        <PhoneWidth>
          <Grid />
        </PhoneWidth>
      </div>
    </ThemePair>
  ),
};
