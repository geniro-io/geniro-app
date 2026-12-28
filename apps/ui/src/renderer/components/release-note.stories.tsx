import type { Meta, StoryObj } from '@storybook/react-vite';

import { PhoneWidth, ThemePair } from '../__stories__/sheet';
import { ReleaseNote } from './release-note';

const PICTURE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160"><rect width="480" height="160" fill="gray" opacity="0.25"/><text x="24" y="88" font-family="sans-serif" font-size="20">Settings → Updates → Update channel</text></svg>',
  );

const NOTE = `Pick how soon you get changes: stable releases, or a beta after every merge.

## Highlights

### Update channel
Settings → General → Updates now offers **Stable** and **Beta**. Beta gets every change as soon as it is merged.

![The Update channel row](${PICTURE})

## Improved
- What's new opens with this note and folds the full list of changes by kind`;

function Note({ images }: { images: string[] }): React.JSX.Element {
  return (
    <div className="flex w-[560px] max-w-full flex-col gap-[16px]">
      <ReleaseNote markdown={NOTE} images={images} />
    </div>
  );
}

const meta = {
  title: 'Components/ReleaseNote',
  component: ReleaseNote,
  args: { markdown: NOTE, images: [PICTURE] },
} satisfies Meta<typeof ReleaseNote>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A stable release's note; both themes. */
export const Default: Story = {
  render: () => (
    <ThemePair surface="page">
      <Note images={[PICTURE]} />
    </ThemePair>
  ),
};

/** A picture the bundle did not carry: its caption stands in its place. */
export const PictureNotBundled: Story = {
  render: () => (
    <ThemePair surface="page">
      <Note images={[]} />
    </ThemePair>
  ),
};

/** At phone width. */
export const Phone: Story = {
  render: () => (
    <ThemePair surface="page">
      <PhoneWidth>
        <ReleaseNote markdown={NOTE} images={[PICTURE]} />
      </PhoneWidth>
    </ThemePair>
  ),
};
