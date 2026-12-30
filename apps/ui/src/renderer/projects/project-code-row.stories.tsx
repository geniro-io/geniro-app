import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import type { ProjectCode } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { ValueRows } from '../components/ui/value-row';
import { ProjectCodeRow } from './project-code-row';

function Reading({ code }: { code: ProjectCode }): React.JSX.Element {
  useState(() => {
    window.geniro = createPreloadStub({ readProjectCode: async () => code });
  });
  return (
    <ValueRows>
      <ProjectCodeRow folder="/Users/me/code/web" />
    </ValueRows>
  );
}

const meta = {
  title: 'Projects/ProjectCodeRow',
  component: Reading,
} satisfies Meta<typeof Reading>;

export default meta;
type Story = StoryObj<typeof meta>;

const host = (
  over: Partial<Extract<ProjectCode, { place: 'host' }>>,
): Story => ({
  args: {
    code: {
      place: 'host',
      host: 'github.com',
      forge: 'github',
      signIn: 'signed-in',
      ...over,
    },
  },
});

export const SignedIn = host({});

export const SignedOut = host({
  signIn: {
    reason: 'signed-out',
    cli: 'gh',
    host: 'github.com',
    command: ['gh', 'auth', 'login'],
  },
});

export const LongHost = host({
  host: 'source-control-engineering-and-delivery.internal.acme.example',
  forge: null,
  signIn: 'unread',
});

export const UnknownHost = host({
  host: 'git.acme.example',
  forge: null,
  signIn: 'unread',
});

export const NoRepository: Story = {
  args: { code: { place: 'no-repository' } },
};
