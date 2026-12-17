import { useCardLayout } from '../components/transcript-card';
import { ChatLink } from './browser/chat-link';
import { shortLinkText } from './short-link';

/**
 * A transcript link, with the chat's link rules (`chats/browser/chat-link.tsx`).
 */
export function TranscriptLink({
  href,
  title,
  children,
}: {
  href: string | undefined;
  title?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const shorten = useCardLayout() === 'gallery';
  const shown =
    shorten && typeof children === 'string'
      ? shortLinkText(children)
      : children;
  return (
    // `wrap-anywhere`, not `break-all`: a label breaks between words and only
    // a token with no space (a URL, a path) is cut where it must be.
    <ChatLink
      href={href}
      title={shown === children ? title : (title ?? href)}
      className="text-primary underline underline-offset-2 wrap-anywhere">
      {shown}
    </ChatLink>
  );
}
