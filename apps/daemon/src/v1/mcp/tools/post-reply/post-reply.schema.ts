import { toolInputSchema } from '../tool-args';
import { PostReplyArgsSchema } from './post-reply.reader';

/** `post_reply`'s arguments. */
export function postReplySchema(): Record<string, unknown> {
  return toolInputSchema(PostReplyArgsSchema);
}
