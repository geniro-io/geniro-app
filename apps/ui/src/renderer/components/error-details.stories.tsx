import type { Meta, StoryObj } from '@storybook/react-vite';

import { ErrorDetails } from './error-details';

const meta = {
  title: 'Components/ErrorDetails',
  component: ErrorDetails,
  args: {
    text: 'daemon exited during startup (code 1)',
  },
  decorators: [
    (story) => <div className="w-[384px] max-w-full">{story()}</div>,
  ],
} satisfies Meta<typeof ErrorDetails>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A start's reason: one line, or a few words that wrap inside the box. */
export const Reason: Story = {
  args: {
    text: 'daemon exited with code 1 before it was ready (pid 48213): listen EADDRINUSE 127.0.0.1:47615',
  },
};

/** A crash's message and stack: a long text wraps and the box scrolls past its height. */
export const Stack: Story = {
  args: {
    text: [
      'TypeError: Cannot read properties of undefined (reading "items")',
      '    at ThreadView (thread-view.tsx:214:31)',
      '    at renderWithHooks (react-dom.js:5529:18)',
      '    at mountIndeterminateComponent (react-dom.js:17811:13)',
      '    at beginWork (react-dom.js:19049:16)',
      '    at HTMLUnknownElement.callCallback (react-dom.js:4164:14)',
      '    at Object.invokeGuardedCallbackDev (react-dom.js:4213:16)',
      '    at invokeGuardedCallback (react-dom.js:4277:31)',
      '    at beginWork$1 (react-dom.js:23230:7)',
      '    at performUnitOfWork (react-dom.js:22130:12)',
    ].join('\n'),
  },
};
