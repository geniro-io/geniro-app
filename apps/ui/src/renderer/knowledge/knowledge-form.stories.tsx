import type { Meta, StoryObj } from '@storybook/react-vite';

import { aKnowledgeHead } from '../__fixtures__/knowledge';
import { useOwnLiveValue } from '../components/live-value';
import { KnowledgeForm, type KnowledgeFormValue } from './knowledge-form';

const VALUE: KnowledgeFormValue = {
  title: 'Release checklist',
  whenToRead: 'Cutting a release or bumping a version.',
  handle: 'release-checklist',
  body: '# Before you start\n\nWork from `main` with a clean tree.',
  place: 'project:p1',
};

const PLACES = [
  { key: 'project:p1', label: 'Atlas', hint: 'atlas-app', kind: 'project' },
  { key: 'team:delivery', label: 'Delivery team', kind: 'team' },
  { key: 'global', label: 'Global', kind: 'global' },
] as const;

function Stateful(
  props: Omit<
    React.ComponentProps<typeof KnowledgeForm>,
    'draft' | 'onEdit'
  > & {
    initial: KnowledgeFormValue;
  },
): React.JSX.Element {
  const { initial, ...rest } = props;
  const draft = useOwnLiveValue(initial);
  return (
    <div className="max-w-[860px] p-[24px]">
      <KnowledgeForm {...rest} draft={draft} onEdit={() => {}} />
    </div>
  );
}

const meta: Meta<typeof Stateful> = {
  title: 'Knowledge/KnowledgeForm',
  component: Stateful,
  args: {
    formId: 'knowledge-form',
    initial: VALUE,
    places: PLACES,
    isNew: false,
    errors: {},
    onSubmit: () => {},
  },
};

export default meta;
type Story = StoryObj<typeof Stateful>;

export const Edit: Story = {};

export const New: Story = {
  args: {
    isNew: true,
    initial: { ...VALUE, title: '', whenToRead: '', handle: '', body: '' },
  },
};

export const HandleTaken: Story = {
  args: { errors: { handle: 'This handle is taken in this place.' } },
};

export const Moving: Story = {
  args: {
    initial: { ...VALUE, place: 'global' },
    saved: { place: 'project:p1', handle: 'release-checklist' },
    checkMove: async (to: string, handle: string) => ({
      document: aKnowledgeHead(),
      from: 'project:p1',
      to,
      handle,
      unchanged: false,
      conflict: { handle, suggested: `${handle}-2` },
      gains: [{ place: 'global', except: 'project:p1' }],
      loses: [],
      shadowedBy: [],
      hides: [],
      references: [
        {
          kind: 'document' as const,
          label: 'Deploy guide',
          id: 'd9',
          readers: 'project:p1',
          before: 'all' as const,
          after: 'none' as const,
        },
      ],
    }),
  },
};

export const TitleMissing: Story = {
  args: { errors: { title: 'Give the document a title.' } },
};
