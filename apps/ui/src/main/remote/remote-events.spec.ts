import { describe, expect, it } from 'vitest';

import { RemoteEvents, type RemoteEventStream } from './remote-events';

function fakeStream(): RemoteEventStream & {
  writes: string[];
  ended: boolean;
} {
  const stream = {
    writes: [] as string[],
    ended: false,
    write(chunk: string) {
      stream.writes.push(chunk);
    },
    end() {
      stream.ended = true;
    },
  };
  return stream;
}

const frame = (phase: string): string =>
  `event: daemon-starting\ndata: {"phase":"${phase}"}\n\n`;

describe('RemoteEvents', () => {
  it('tells every open stream each start phase', () => {
    const events = new RemoteEvents();
    const phone = fakeStream();
    const tablet = fakeStream();
    events.open('phone', phone);
    events.open('tablet', tablet);

    events.daemonStarting('starting');
    events.daemonStarting('failed');

    expect(phone.writes).toEqual([frame('starting'), frame('failed')]);
    expect(tablet.writes).toEqual([frame('starting'), frame('failed')]);
  });

  it('tells a stream nothing on open before any start, and the latest phase after one', () => {
    const events = new RemoteEvents();
    const first = fakeStream();
    events.open('phone', first);
    expect(first.writes).toEqual([]);

    events.daemonStarting('starting');
    const during = fakeStream();
    events.open('phone', during);
    expect(during.writes).toEqual([frame('starting')]);

    events.daemonStarting('started');
    const after = fakeStream();
    events.open('phone', after);
    expect(after.writes).toEqual([frame('started')]);
  });

  it('writes nothing more to a stream that was closed', () => {
    const events = new RemoteEvents();
    const stream = fakeStream();
    const close = events.open('phone', stream);

    close();
    events.daemonStarting('starting');

    expect(stream.writes).toEqual([]);
  });

  it('ends only the named device’s streams and stops telling them', () => {
    const events = new RemoteEvents();
    const revoked = fakeStream();
    const kept = fakeStream();
    events.open('revoked', revoked);
    events.open('kept', kept);

    events.closeDevice('revoked');
    events.daemonStarting('starting');

    expect(revoked.ended).toBe(true);
    expect(revoked.writes).toEqual([]);
    expect(kept.ended).toBe(false);
    expect(kept.writes).toEqual([frame('starting')]);
  });
});
