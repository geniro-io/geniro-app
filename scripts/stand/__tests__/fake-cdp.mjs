import { createHash } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';

const [
  portFile,
  logFile,
  browserId,
  proofLaunch,
  fixedPort = '0',
  otherPage = '',
] = process.argv.slice(2);
const note = (line) => appendFileSync(logFile, `${line}\n`);

function frame(text) {
  const payload = Buffer.from(text);
  const head =
    payload.length < 126
      ? Buffer.from([0x81, payload.length])
      : Buffer.from([0x81, 126, payload.length >> 8, payload.length & 0xff]);
  return Buffer.concat([head, payload]);
}

function answer(message, page) {
  if (message.method !== 'Runtime.evaluate') {
    return {};
  }
  if (message.params.expression.includes('standLaunch')) {
    return {
      result: {
        value:
          page === '/devtools/page/T0'
            ? { href: otherPage, launch: null, reason: 'no window.geniro' }
            : {
                href: 'http://localhost:5173/',
                launch: proofLaunch,
                reason: null,
              },
      },
    };
  }
  return { result: { value: page === '/devtools/page/T0' ? 0 : 42 } };
}

const server = createServer((req, res) => {
  note(`http ${req.url}`);
  const port = server.address().port;
  const ws = `ws://127.0.0.1:${port}`;
  res.setHeader('content-type', 'application/json');
  if (req.url === '/json/version') {
    res.end(
      JSON.stringify({
        webSocketDebuggerUrl: `${ws}/devtools/browser/${browserId}`,
      }),
    );
    return;
  }
  const other = otherPage
    ? [
        {
          id: 'T0',
          type: 'page',
          url: otherPage,
          title: 'A local page',
          webSocketDebuggerUrl: `${ws}/devtools/page/T0`,
        },
      ]
    : [];
  res.end(
    JSON.stringify([
      ...other,
      {
        id: 'T1',
        type: 'page',
        url: 'http://localhost:5173/',
        title: 'Geniro',
        webSocketDebuggerUrl: `${ws}/devtools/page/T1`,
      },
    ]),
  );
});

server.on('upgrade', (req, socket) => {
  note(`upgrade ${req.url}`);
  const accept = createHash('sha1')
    .update(
      `${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`,
    )
    .digest('base64');
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  let pending = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 2) {
      const opcode = pending[0] & 0x0f;
      let length = pending[1] & 0x7f;
      let at = 2;
      if (length === 126) {
        length = pending.readUInt16BE(2);
        at = 4;
      } else if (length === 127) {
        length = Number(pending.readBigUInt64BE(2));
        at = 10;
      }
      if (pending.length < at + 4 + length) {
        return;
      }
      const mask = pending.subarray(at, at + 4);
      const payload = Buffer.from(
        pending.subarray(at + 4, at + 4 + length),
      ).map((byte, index) => byte ^ mask[index % 4]);
      pending = pending.subarray(at + 4 + length);
      if (opcode === 8) {
        socket.end();
        return;
      }
      if (opcode !== 1) {
        continue;
      }
      const message = JSON.parse(payload.toString());
      note(
        `cdp ${message.method}${message.params?.expression?.includes('standLaunch') ? ' proof' : ''}`,
      );
      const reply = () =>
        socket.write(
          frame(
            JSON.stringify({
              id: message.id,
              result: answer(message, req.url),
            }),
          ),
        );
      if (req.url === '/devtools/page/T0' && otherPage.endsWith('#/loading')) {
        continue;
      }
      if (message.params?.expression === 'handOver') {
        // The session stays open while the port goes to whoever takes it next.
        process.once('SIGUSR2', reply);
        server.close();
        note('released');
        continue;
      }
      reply();
    }
  });
  socket.on('error', () => {});
});

server.listen(Number(fixedPort), '127.0.0.1', () => {
  writeFileSync(portFile, String(server.address().port));
});
