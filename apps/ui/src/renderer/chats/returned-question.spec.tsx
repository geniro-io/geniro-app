// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { mountIntoDocument } from '../__tests__/mount-into-document';
import { openFold } from '../__tests__/receipt';
import { ApprovalCard } from './approval-card';
import { collectVerdicts } from './transcript-item';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();

describe('a question given back to its agent when the user let it go on', () => {
  it('reads as returned, never as answered by the user nor with what the agent was told', () => {
    const verdict = collectVerdicts([
      {
        id: 'v',
        runId: 'r',
        seq: 2,
        role: null,
        memberId: null,
        kind: 'approval_verdict',
        payload: {
          id: 'q',
          allow: true,
          answer: 'Geniro returned this question to you.',
          via: 'manager',
          userWords: 'merge it yourselves',
          returned: true,
        },
        createdAt: '2026-12-31T21:19:00.000Z',
        inCall: null,
      },
    ]).get('q')!;
    const el = render(
      <ApprovalCard
        toolName="ask_user_question"
        input={{}}
        questions={[
          {
            header: null,
            question: 'Merge #12 myself?',
            multiSelect: false,
            options: [],
          },
        ]}
        requestId="q"
        verdict={verdict.allow}
        answer={verdict.answer}
        userWords={verdict.userWords}
        returned={verdict.returned}
        onRespond={() => {}}
      />,
    );

    const folded = el.textContent;
    openFold(el);
    for (const text of [folded, el.textContent]) {
      expect(text).toContain('Returned to the chat');
      expect(text).toContain('Merge #12 myself?');
      expect(text).not.toMatch(/You, via Manager|You answered|Geniro returned/);
    }
  });
});
