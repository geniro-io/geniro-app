import type { Chat, ChatEventBody, Waiting } from '../types.js';

/** Text of an agent's, without what would command the terminal it is printed in. */
export function plain(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
}

export function eventText(body: ChatEventBody): string {
  switch (body.event) {
    case 'message':
      return `${body.data.role === 'user' ? '> ' : ''}${plain(body.data.text)}\n`;
    case 'tool':
      return `· ${plain(body.data.name)}\n`;
    case 'question': {
      const { text, options = [] } = body.data;
      return `? ${plain(text)}\n${options.map((option) => `  - ${plain(option)}\n`).join('')}`;
    }
    case 'approval':
      return `? ${plain(body.data.tool)}: ${plain(body.data.text)}\n`;
    case 'waiting_in_geniro':
      return `? ${plain(body.data.title)}\n`;
    case 'answered':
    case 'done':
      return '';
    case 'stopped':
      return 'Stopped.\n';
    case 'error':
      return `${plain(body.data.message)}\n`;
  }
}

/** Where nobody can be asked: each question, and the command that answers it. */
export function waitingText(id: string, waiting: readonly Waiting[]): string {
  return waiting
    .map((asked) => {
      const { event, data } = asked;
      return event === 'waiting_in_geniro'
        ? eventText(asked)
        : `${eventText(asked)}Answer it: geniro answer ${id} ${data.id} ${event === 'question' ? '"…"' : '--allow'}\n`;
    })
    .join('');
}

export function chatLine({ id, status, title, agent, project }: Chat): string {
  const where = [agent.name, ...(project === null ? [] : [project.name])];
  return `${id}  ${status.padEnd(9)}  ${plain(title ?? 'Untitled').replaceAll('\n', ' ')}  (${plain(where.join(', '))})\n`;
}
