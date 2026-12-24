import { Fragment } from 'react';

import { codeSpans, INLINE_CODE_CLASS } from './code-spans';
import { cn } from './ui/utils';

/** A longer word, a path say, would not fit a narrow line unbroken. */
const WHOLE_WORD_MAX = 24;

/**
 * A plain sentence with its backticked spans drawn as inline code. A command
 * breaks between its words, so a hyphenated name is never cut and the
 * punctuation after it stays with its last word.
 */
export function CodeText({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {codeSpans(text).map((part, index) =>
        part.code ? (
          <code
            key={index}
            className={cn(INLINE_CODE_CLASS, 'box-decoration-clone')}>
            {part.text.split(' ').map((word, at) => (
              <Fragment key={at}>
                {at === 0 ? null : ' '}
                <span
                  className={
                    word.length > WHOLE_WORD_MAX
                      ? 'wrap-anywhere'
                      : 'whitespace-nowrap'
                  }>
                  {word}
                </span>
              </Fragment>
            ))}
          </code>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}
