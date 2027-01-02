/** How the newest turn of a chat stands: `waiting` means the agent asked something. */
export type ChatStatus =
  'running' | 'waiting' | 'completed' | 'failed' | 'stopped';

export interface Named {
  id: string;
  name: string;
}

export interface Chat {
  id: string;
  status: ChatStatus;
  title: string | null;
  /** A saved agent, or an agent CLI by its name. */
  agent: Named;
  project: Named | null;
  createdAt: string;
}

/** What an agent waits for. The last kind only a person in Geniro can answer. */
export type Waiting =
  | {
      event: 'question';
      data: { id: string; text: string; options?: string[] };
    }
  | { event: 'approval'; data: { id: string; tool: string; text: string } }
  | { event: 'waiting_in_geniro'; data: { title: string } };

export type ChatEventBody =
  | { event: 'message'; data: { role: 'user' | 'assistant'; text: string } }
  | { event: 'tool'; data: { name: string } }
  | Waiting
  | { event: 'answered'; data: { id: string } }
  | { event: 'done'; data: Record<string, never> }
  | { event: 'stopped'; data: Record<string, never> }
  | { event: 'error'; data: { message: string } };

/** `seq` is its number in the chat: reading and following go on after it. */
export type ChatEvent = { seq: number; at: string } & ChatEventBody;

export interface ChatState {
  status: ChatStatus;
  waiting: Waiting[];
}

export interface ChatPage {
  chats: Chat[];
  /** `before` of the next page, null on the last one. */
  next: string | null;
}

export interface ChatReading {
  chat: Chat;
  waiting: Waiting[];
  events: ChatEvent[];
  /** `after` of the next page, null on the last one. */
  next: number | null;
}

export interface StartInput {
  /** The id or name of a saved agent, or the name of an agent CLI. */
  agent: string;
  /** The id, card prefix or name of a project. */
  project?: string;
  message: string;
}

export interface Sent {
  id: string;
  status: ChatStatus;
  /** The number of the message: what the agent says to it comes after. */
  seq: number;
}

/** An answer to a question, or a yes or no to a command. */
export type Answer = { answer: string } | { allow: boolean };

/**
 * One frame of a followed chat. A state is told on every connection and on
 * every change; `caughtUp` says that every event before it has been given, so
 * only such a state means that the turn has ended.
 */
export type ChatFrame =
  | ({ seq: number } & ChatEventBody)
  | { event: 'state'; data: ChatState; caughtUp: boolean };
