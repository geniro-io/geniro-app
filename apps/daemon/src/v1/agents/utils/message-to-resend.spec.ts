import { describe, expect, it } from 'vitest';

import { literalMark } from './literal-answer';
import { managerReplyKey } from './manager-reply';
import { resendContent } from './message-to-resend';

const attachments = {
  read: () => ({ mediaType: 'image/png' as const, bytes: Buffer.alloc(0) }),
};
const rows = (...payloads: object[]) =>
  payloads.map((payload) => ({ payload: JSON.stringify(payload) }));

describe('resendContent', () => {
  it.each([
    [
      'a card’s answer that opens with a slash',
      rows({ text: '/compact', literal: true }),
      'The user responded: /compact',
      '/compact',
    ],
    [
      'such an answer with the message the turn took after it',
      rows({ text: '/compact', literal: true }, { text: 'and the tests' }),
      'The user responded: /compact\n\nand the tests',
      '/compact\n\nand the tests',
    ],
    [
      'such an answer behind a message of pictures alone',
      rows(
        { text: '', images: [{ id: 'p-1' }] },
        { text: '/compact', literal: true },
      ),
      'The user responded: /compact',
      '/compact',
    ],
  ])('sends %s as the user’s words', (_what, asked, text, storedText) => {
    const content = resendContent(attachments, 'run-a', asked)!;

    expect(content).toMatchObject({ text, storedText });
    expect(literalMark(content)).toEqual({ literal: true });
  });

  it('sends the elements the user picked again with their pictures', () => {
    const element = {
      number: 1,
      name: 'Pay',
      tag: 'button',
      role: 'button',
      url: 'https://shop.test/',
      selector: '#pay',
      text: 'Pay',
      width: 10,
      height: 10,
    };

    const content = resendContent(
      attachments,
      'run-a',
      rows({
        text: 'look',
        images: [
          { id: 'p-1', element },
          { id: 'p-2', element: { number: 'broken' } },
        ],
      }),
    );

    expect(content?.images).toEqual([
      { mediaType: 'image/png', data: '', element },
      { mediaType: 'image/png', data: '' },
    ]);
  });

  it('tells the agent again how to name its answer to a message from the Manager, and keeps the user’s words apart', () => {
    const content = resendContent(
      attachments,
      'run-a',
      rows(
        { text: 'what is that?', clientMessageId: 'm-1', fromManager: true },
        { text: 'and this?', clientMessageId: 'own-1' },
      ),
    )!;

    expect(content.storedText).toBe('what is that?\n\nand this?');
    expect(content.text).toContain(`reply_to: "${managerReplyKey('m-1')}"`);
    expect(content.text).not.toContain(managerReplyKey('own-1'));
  });

  it.each([
    [
      'a command sent from the Manager',
      rows({ text: '/compact', clientMessageId: 'm-1', fromManager: true }),
      '/compact',
    ],
    ['a typed command', rows({ text: '/compact' }), '/compact'],
    [
      'an answer behind words of the user’s',
      rows({ text: 'go on' }, { text: '/compact', literal: true }),
      'go on\n\n/compact',
    ],
  ])('leaves %s as it is', (_what, asked, text) => {
    expect(resendContent(attachments, 'run-a', asked)).toEqual({
      text,
      images: [],
    });
  });
});
