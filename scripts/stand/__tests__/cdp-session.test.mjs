import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { cdpSession } from '../lib.mjs';

class FakeSocket {
  static last;
  sent = [];
  constructor(url) {
    this.url = url;
    FakeSocket.last = this;
    queueMicrotask(() => this.onopen?.());
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  receive(message) {
    this.onmessage({ data: JSON.stringify(message) });
  }
}

describe('cdpSession', () => {
  const realSocket = globalThis.WebSocket;
  before(() => {
    globalThis.WebSocket = FakeSocket;
  });
  after(() => {
    globalThis.WebSocket = realSocket;
  });

  const open = () =>
    cdpSession({ webSocketDebuggerUrl: 'ws://127.0.0.1:1/devtools/page/x' });

  it('resolves a call with the result of the reply carrying its id', async () => {
    const session = await open();
    const socket = FakeSocket.last;
    const answer = session.call('Page.reload', { ignoreCache: true });
    assert.deepEqual(socket.sent[0], {
      id: 1,
      method: 'Page.reload',
      params: { ignoreCache: true },
    });
    socket.receive({ id: 1, result: { done: true } });
    assert.deepEqual(await answer, { done: true });
  });

  it('rejects a call whose reply is an error', async () => {
    const session = await open();
    const answer = session.call('Fetch.getResponseBody');
    FakeSocket.last.receive({ id: 1, error: { message: 'No resource' } });
    await assert.rejects(answer, /Fetch.getResponseBody: No resource/);
  });

  it('hands an event to its listeners until they unsubscribe, and never to a call', async () => {
    const session = await open();
    const socket = FakeSocket.last;
    const heard = [];
    const stop = session.on('Fetch.requestPaused', (params) =>
      heard.push(params.requestId),
    );
    const answer = session.call('Runtime.evaluate');
    socket.receive({
      method: 'Fetch.requestPaused',
      params: { requestId: 'a' },
    });
    socket.receive({ method: 'Page.loadEventFired', params: {} });
    stop();
    socket.receive({
      method: 'Fetch.requestPaused',
      params: { requestId: 'b' },
    });
    socket.receive({ id: 1, result: { result: { value: 2 } } });
    assert.deepEqual(heard, ['a']);
    assert.deepEqual(await answer, { result: { value: 2 } });
  });
});
