import { useCardLayout } from '../components/transcript-card';
import { ChatLink } from './browser/chat-link';
import { shortLinkText } from './short-link';

const LONG_TOKEN_LENGTH = 16;
const AFTER_SLASH = /(?<=[^\s/]\/)(?!\/)/;

/** A path or address with no space breaks after a folder's slash, before it falls back to breaking anywhere. */
function breakAfterSlashes(text: string): React.ReactNode {
  const tokens = text.split(/(\s+)/);
  if (
    !tokens.some(
      (token) => token.length >= LONG_TOKEN_LENGTH && AFTER_SLASH.test(token),
    )
  ) {
    return text;
  }
  return tokens.flatMap((token, tokenIndex) =>
    token.length < LONG_TOKEN_LENGTH
      ? [token]
      : token
          .split(AFTER_SLASH)
          .flatMap((part, index) =>
            index === 0
              ? [part]
              : [<wbr key={`${tokenIndex}-${index}`} />, part],
          ),
  );
}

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
    <ChatLink
      href={href}
      title={shown === children ? title : (title ?? href)}
      className="text-primary underline underline-offset-2 wrap-anywhere">
      {typeof shown === 'string' ? breakAfterSlashes(shown) : shown}
    </ChatLink>
  );
}
