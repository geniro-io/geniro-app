import type { FollowFrame } from '../services/external-events.service';

/** A followed chat as `text/event-stream`: an event's `id` is its number, a state has none. */
export async function* eventStreamOf(
  frames: AsyncIterable<FollowFrame>,
): AsyncGenerator<string> {
  for await (const frame of frames) {
    yield textOf(frame);
  }
}

function textOf(frame: FollowFrame): string {
  switch (frame.kind) {
    case 'alive':
      return ':\n\n';
    case 'state':
      return `event: state\ndata: ${JSON.stringify(frame.state)}\n\n`;
    case 'event': {
      const { seq, event, data } = frame.event;
      return `id: ${seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    }
  }
}
