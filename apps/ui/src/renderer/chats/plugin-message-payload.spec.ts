import { describe, expect, it } from 'vitest';

import { readPluginMessageRow } from './plugin-message-payload';

describe('readPluginMessageRow', () => {
  it('reads a message and a question of a Start, and nothing else', () => {
    expect(
      readPluginMessageRow({
        message: 'Message from the plugin “Day summary”',
        pluginMessage: { messageId: 'm1' },
      }),
    ).toEqual({ messageId: 'm1', start: null });
    expect(
      readPluginMessageRow({ pluginStart: { messageId: 'm1', number: 2 } }),
    ).toEqual({ messageId: 'm1', start: 2 });
    for (const payload of [
      null,
      { message: 'Started' },
      { pluginMessage: { messageId: 7 } },
      { pluginStart: { messageId: 'm1' } },
    ]) {
      expect(readPluginMessageRow(payload)).toBeNull();
    }
  });
});
