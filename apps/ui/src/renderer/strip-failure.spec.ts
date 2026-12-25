import { afterEach, describe, expect, it, vi } from 'vitest';

import { type DaemonHandle, IPC } from '../shared/contracts';
import { createDaemonApis } from './daemon-api';
import { RemoteChannelDeniedError } from './remote/install-remote-bridge';
import {
  clearFailureFrom,
  failureCause,
  stripFailureOf,
  stripMessageOf,
} from './strip-failure';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 8123,
  token: 'tok',
  version: '1',
  startedAt: '2026-01-01T00:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

async function failedListing(rejection: unknown): Promise<unknown> {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(rejection));
  return createDaemonApis(handle)
    .chats.listChats({})
    .catch((caught: unknown) => caught);
}

describe('stripFailureOf', () => {
  it('says what failed and why in words when the daemon did not answer, with the request behind Details', async () => {
    const err = await failedListing(new TypeError('Failed to fetch'));

    const failure = stripFailureOf(err, {
      action: 'load your chats',
      source: 'runs',
    });

    expect(failure.message).toBe(
      "Couldn't load your chats: Geniro's background service isn't answering. It usually comes back by itself; try again in a moment.",
    );
    expect(failure.message).not.toMatch(/FetchError|interceptors/);
    expect(failure.reason).toBe(
      "Geniro's background service isn't answering. It usually comes back by itself; try again in a moment.",
    );
    expect(failure.detail).toBe(
      'daemon GET /v1/chats failed (no answer): Failed to fetch',
    );
    expect(failure.source).toBe('runs');
  });

  it('keeps a refusal that sends its technical text apart to that one sentence, the text behind Details', async () => {
    const refusal = {
      statusCode: 400,
      code: 'TEAM_OVERLAY_UNREADABLE',
      message: 'Project “Web”: team “Dev” settings can’t be read.',
      fields: [
        {
          name: 'detail',
          path: 'detail',
          message: '~/x.overlay.yaml\nYAML parse error: bad',
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(refusal), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const err = await createDaemonApis(handle)
      .chats.listChats({})
      .catch((caught: unknown) => caught);

    const failure = stripFailureOf(err, { action: 'start the chat' });

    expect(failure.message).toBe(
      'Project “Web”: team “Dev” settings can’t be read.',
    );
    expect(failure.detail).toBe('~/x.overlay.yaml\nYAML parse error: bad');
  });

  it('says a Mac-only action can only be done on the Mac, with the channel behind Details', () => {
    const err = new RemoteChannelDeniedError({
      code: 'REMOTE_CHANNEL_DENIED',
      channel: IPC.pickProjectFolder,
      reason: 'opens a native folder picker on the computer running geniro',
    });

    const failure = stripFailureOf(err, { action: 'change the group' });

    expect(failure.message).toBe(
      "Couldn't change the group: that can only be done on your Mac.",
    );
    expect(failure.message).not.toContain('pickProjectFolder');
    expect(failure.detail).toBe(
      "'geniro:pickProjectFolder' has no remote answer: opens a native folder picker on the computer running geniro",
    );
    expect(failureCause(err).kind).toBe('refused');
  });

  it('says the request may still have happened when it timed out', async () => {
    const err = await failedListing(
      new DOMException('signal timed out', 'TimeoutError'),
    );

    const failure = stripFailureOf(err, { action: 'stop the turn' });

    expect(failure.message).toBe(
      "Couldn't stop the turn: Geniro's background service didn't answer in time, so it may still have happened. Try again in a moment.",
    );
    expect(failure.detail).toContain('daemon GET /v1/chats failed (no answer)');
    expect(failure.source).toBeNull();
  });

  it('quotes the daemon’s own sentence for a refusal, keeping the envelope behind Details', () => {
    const err = new Error(
      'daemon POST /v1/chats/r1/cancel failed (409): {"code":"RUN_BUSY","message":"The agent is finishing a tool call."}',
    );

    const failure = stripFailureOf(err, {
      action: 'stop the turn',
      who: 'Tony Stark',
    });

    expect(failure.message).toBe(
      "Couldn't stop the turn for Tony Stark: The agent is finishing a tool call.",
    );
    expect(failure.detail).toBe(err.message);
  });

  it('names a refusal that carried no sentence by what its status means', () => {
    expect(
      stripFailureOf(
        new Error('daemon PATCH /v1/chats/r1/color failed (404)'),
        {
          action: 'change the chat’s colour',
        },
      ).message,
    ).toBe("Couldn't change the chat’s colour: it no longer exists.");
    expect(
      stripFailureOf(
        new Error('daemon GET /v1/groups failed (500): <html>oops</html>'),
        { action: 'load your chat groups' },
      ).message,
    ).toBe(
      "Couldn't load your chat groups: Geniro's background service failed on it (error 500).",
    );
  });

  it('keeps a plain error’s own words, with nothing behind Details', () => {
    const failure = stripFailureOf(new Error('The export file is locked.'), {
      action: 'export the chat',
    });

    expect(failure.message).toBe(
      "Couldn't export the chat: The export file is locked.",
    );
    expect(failure.detail).toBeNull();
  });
});

describe('failureCause', () => {
  it('tells the four causes apart, each with what the user should be shown', async () => {
    expect(failureCause(await failedListing(new TypeError('x'))).kind).toBe(
      'unreachable',
    );
    expect(
      failureCause(await failedListing(new DOMException('t', 'TimeoutError')))
        .kind,
    ).toBe('timeout');
    expect(failureCause(new Error('daemon GET /v1/x failed (403)')).kind).toBe(
      'refused',
    );
    expect(failureCause(new Error('boom'))).toEqual({
      kind: 'other',
      said: 'boom',
    });
  });
});

describe('clearFailureFrom', () => {
  it('drops a failure its own source raised once that source succeeds, and leaves any other', () => {
    const listing = stripFailureOf(new Error('boom'), {
      action: 'load your chats',
      source: 'runs',
    });
    const stop = stripFailureOf(new Error('boom'), { action: 'stop the turn' });

    expect(clearFailureFrom('runs')(listing)).toBeNull();
    expect(clearFailureFrom('runs')(stop)).toBe(stop);
    expect(clearFailureFrom('runs')('Choose a folder first.')).toBe(
      'Choose a folder first.',
    );
    expect(clearFailureFrom('runs')(null)).toBeNull();
  });
});

describe('stripMessageOf', () => {
  it('reads a plain notice and a failure alike', () => {
    expect(stripMessageOf('Choose a folder first.')).toEqual({
      reason: 'Choose a folder first.',
      message: 'Choose a folder first.',
      detail: null,
      source: null,
    });
    const failure = stripFailureOf(new Error('boom'), { action: 'pin it' });
    expect(stripMessageOf(failure)).toBe(failure);
  });
});
