import type { Meta, StoryObj } from '@storybook/react-vite';

import {
  TranscriptCard,
  TranscriptCardBody,
} from '../components/transcript-card';
import { SurfaceBody } from './a2ui-components';
import type { SurfaceState } from './use-surface';

const FORM_SURFACE = {
  surfaceId: 'release-form',
  version: 1,
  title: 'Release settings',
  oneShotPressed: [],
  dataModel: { version: '4.12.0', channel: ['stable'] },
  drafts: {},
  agentWrites: [],
  overriddenDrafts: [],
  removed: false,
  publisher: { memberId: null, agentLabel: null },
  media: {},
  components: [
    { id: 'root', component: 'Column', children: ['card'] },
    { id: 'card', component: 'Card', child: 'form' },
    {
      id: 'form',
      component: 'Column',
      children: ['title', 'fields', 'buttons'],
    },
    { id: 'title', component: 'Text', text: '**Release settings**' },
    { id: 'fields', component: 'Row', children: ['version', 'channel'] },
    {
      id: 'version',
      component: 'TextField',
      label: 'Version',
      value: { '@path': '/version' },
      variant: 'shortText',
    },
    {
      id: 'channel',
      component: 'ChoicePicker',
      label: 'Channel',
      value: { '@path': '/channel' },
      options: [{ label: 'stable', value: 'stable' }],
      variant: 'mutuallyExclusive',
    },
    { id: 'buttons', component: 'Row', children: ['cut', 'dry'] },
    {
      id: 'cut',
      component: 'Button',
      variant: 'primary',
      child: 'cutText',
      action: { event: { name: 'cut' } },
    },
    { id: 'cutText', component: 'Text', text: 'Cut the release' },
    {
      id: 'dry',
      component: 'Button',
      variant: 'default',
      child: 'dryText',
      action: { event: { name: 'dry' } },
    },
    { id: 'dryText', component: 'Text', text: 'Dry run' },
  ],
};

const FORM_STATE: SurfaceState = {
  surface: FORM_SURFACE,
  error: null,
  model: FORM_SURFACE.dataModel,
  highlighted: new Set(),
  phase: { kind: 'idle' },
  setValue: () => undefined,
  press: () => undefined,
  readMedia: () => Promise.reject(new Error('no media in the catalog')),
};

function FormBlock(): React.JSX.Element {
  return (
    <div className="flex w-[760px] max-w-full flex-col gap-[10px] rounded-card bg-window p-[12px] text-foreground">
      <TranscriptCard className="min-w-0">
        <TranscriptCardBody>
          <SurfaceBody
            surface={FORM_SURFACE}
            state={FORM_STATE}
            inert={false}
          />
        </TranscriptCardBody>
      </TranscriptCard>
    </div>
  );
}

const meta = {
  title: 'Chats/A2uiComponents',
  component: FormBlock,
} satisfies Meta<typeof FormBlock>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Form: Story = {};
