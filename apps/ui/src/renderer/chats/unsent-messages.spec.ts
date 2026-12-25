import { describe, expect, it } from 'vitest';

import { blankRunConfigDraft } from './run-config';
import { type NewChatPlace, unsentWords } from './unsent-messages';

const place = (over: Partial<NewChatPlace> = {}): NewChatPlace => ({
  setup: blankRunConfigDraft({ cwd: '/code/shop', branch: 'main' }),
  projectSource: 'manual',
  projectName: 'Shop',
  teamName: null,
  otherFolder: false,
  ...over,
});
const refused = { said: 'no room for it', detail: null, lost: false };

describe('unsentWords', () => {
  it('names the project, a folder of its own, and the branch', () => {
    expect(
      unsentWords({ place: place({ otherFolder: true }), reason: refused }),
    ).toBe('Message to Shop · shop · main was not sent: no room for it.');
  });

  it('names nothing when no folder was chosen', () => {
    expect(
      unsentWords({
        place: place({ setup: blankRunConfigDraft(), projectName: null }),
        reason: refused,
      }),
    ).toBe('Message was not sent: no room for it.');
  });

  it('never claims a lost answer was a refusal, nor promises one send where the place is gone', () => {
    const lost = { place: place(), reason: { ...refused, lost: true } };
    expect(unsentWords(lost)).toBe(
      "Message to Shop · main may not have been sent: Geniro didn't answer. Sending it again won't send it twice.",
    );
    expect(unsentWords(lost, { project: true, team: true })).toBe(
      "Message to Shop · main may not have been sent: Geniro didn't answer. The project and the team no longer exist.",
    );
  });
});
