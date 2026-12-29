# @geniro/client

Start and follow the chats of your own Geniro from JavaScript or a console. It has no dependencies, needs Node 24 and talks to your Geniro alone. It is not published anywhere: the `geniro` command comes with the app and with the server archive, and `pnpm pack` makes an archive to install elsewhere.

You need an access key: **Settings → Access keys** on a Mac, `geniro keys create <name>` on a server.

```js
import { GeniroClient } from '@geniro/client';

const geniro = new GeniroClient({ url: 'http://127.0.0.1:51234', key });

const chat = await geniro.start({
  agent: 'linus',
  project: 'shelf',
  message: 'Which tests fail?',
});

for await (const frame of geniro.follow(chat.id)) {
  if (frame.event === 'message') {
    console.log(frame.data.text);
  } else if (frame.event === 'question') {
    await geniro.answer(chat.id, frame.data.id, { answer: 'The second one' });
  } else if (
    frame.event === 'state' &&
    frame.caughtUp &&
    frame.data.status !== 'running' &&
    frame.data.status !== 'waiting'
  ) {
    break;
  }
}
```

- `follow` gives every event once and in order. It connects again by itself and goes on where it was cut; `after` starts it behind an event you already have.
- Only a `state` with `caughtUp` says how the turn stands now. One without it was read before the events you still get.
- `start` and `send` take an `idempotencyKey`. The same one again is the same start or message, never a second one, so a program that crashed may simply repeat itself.
- What Geniro refuses is a `GeniroError` with its `status` and `code`. Status 0 means Geniro did not answer.
- Plain `http://` is taken only for this machine: anywhere else the key would travel in the open.

The HTTP the package speaks is described in `openapi.json`. Its addresses and fields are kept: new ones may be added, none changes its meaning or goes.
