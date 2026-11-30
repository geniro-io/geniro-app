import type { Meta, StoryObj } from '@storybook/react-vite';

import { GalleryCard } from './gallery-block';
import { LocalImageLoaderContext } from './local-image-loader';

const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="156" height="98" viewBox="0 0 156 98"><rect width="156" height="98" fill="#121212"/><g fill="none" stroke="#6b6b6b" stroke-width="1.2"><rect x="70" y="40" width="16" height="14" rx="2"/><circle cx="76" cy="45" r="1.6"/><path d="M71 52l4-4 3 3 2-2 3 3"/></g></svg>',
)}`;

const meta = {
  title: 'Chats/GalleryCard',
  component: GalleryCard,
  args: {
    gallery: {
      title: 'Sign-in page, before and after',
      images: [
        {
          path: '/tmp/before.png',
          caption: 'Before',
          description: 'The loop: the page reloads itself.',
          source: null,
        },
        {
          path: '/tmp/after-out.png',
          caption: 'After — signed out',
          description: 'Stale session cleared first.',
          source: null,
        },
        {
          path: '/tmp/after-in.png',
          caption: 'After — signed in',
          description: 'Lands on the page asked for.',
          source: null,
        },
        {
          path: '/tmp/mobile.png',
          caption: null,
          description: null,
          source: 'mobile.png',
        },
      ],
    },
  },
  decorators: [
    (story) => (
      <LocalImageLoaderContext.Provider
        value={async (path) => {
          if (path.includes('mobile')) {
            throw new Error('unreadable');
          }
          return PICTURE;
        }}>
        <div className="w-[760px] bg-background p-4">{story()}</div>
      </LocalImageLoaderContext.Provider>
    ),
  ],
} satisfies Meta<typeof GalleryCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reference: Story = {};
