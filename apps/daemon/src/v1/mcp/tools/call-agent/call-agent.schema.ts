import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import { CALL_MODES } from '../../../teams/teams.types';
import { COLD_RESUME_CONTEXT_PERCENT } from '../../../teams/utils/prompt-cache-standing';
import {
  CALL_AGENT_SYNONYMS,
  MAX_CALL_TITLE_LENGTH,
} from './call-agent.reader';

/** `call_agent`'s arguments. */
export function callAgentSchema(): Record<string, unknown> {
  return withSynonymProperties(
    {
      type: 'object',
      properties: {
        agent: {
          type: 'string',
          description:
            'The callee: a member id or name from your "May call" list, or a handle from list_agents.',
        },
        message: {
          type: 'string',
          description:
            'The task for the callee. Without `thread` it starts a FRESH conversation seeing only this text (plus its own instructions) — include all context it needs.',
        },
        title: {
          type: 'string',
          description: `Always give one: a short headline for this call in plain words, as the user would say what the callee is doing (e.g. "Get concrete UAT links from the DB"), shown on the call's card and in the history. Never the language, a commit SHA, a branch or a path; a pull request or ticket number only when the call is about it. At most ${MAX_CALL_TITLE_LENGTH} characters. Left out, Geniro writes one from \`message\`, skipping its setup lines, which reads worse than yours.`,
        },
        thread: {
          type: 'string',
          description: `Optional: a previous call_id of YOUR call to this same agent — the callee CONTINUES its latest session with its full memory. If its pool member becomes unavailable, another member may continue in a fresh session with the original task and recent transcript; older details may be omitted. Omit to start a new thread. Before continuing a conversation, above all after a pause, check it with list_agent_threads: it reports each conversation's context size in tokens and as a percent of its model's window, and where its prompt cache stands. One whose prompt cache has EXPIRED and whose context is over ${COLD_RESUME_CONTEXT_PERCENT}% full is refused (CACHE_EXPIRED) unless you pass resume_cold, because resuming it re-bills the whole context uncached.`,
        },
        resume_cold: {
          type: 'boolean',
          description:
            'Optional, with `thread`: continue the conversation even though its cache has expired and its context is large. Only when its history is worth re-billing in full; otherwise start a new instance.',
        },
        mode: {
          type: 'string',
          enum: [...CALL_MODES],
          description:
            'async (preferred) returns a call_id at once — keep working or end your turn, and the result of a call that finishes after your turn has ended comes to you by itself; sync (the default when omitted) blocks until the result; fire_and_forget never returns a result.',
        },
        async: {
          type: 'boolean',
          description: 'Same as `mode`: true is async, false is sync.',
        },
        sync: {
          type: 'boolean',
          description: 'Same as `mode`: true is sync, false is async.',
        },
        folder: {
          type: 'string',
          description:
            "Optional: a subfolder of this chat's folder for the callee to run in — relative to the chat's folder (e.g. \"services/api\"), or an absolute path inside it. It must exist. Use it when the work belongs to one project inside a folder that holds several, so the callee picks up that project's own instructions and repository. A conversation stays in the folder it started in: with `thread`, omit it (or repeat the same folder). Omit to run in the chat's folder.",
        },
        member: {
          type: 'integer',
          minimum: 1,
          description:
            'Optional, only when the user requests a specific member of an "agent pool" (CLI, model, or account): its member number. The call starts on that member — tried even when it is only signed out — and still falls back to the next available member when it hits a usage limit or is signed out; the conversation returns to it once it is available again, and a thread keeps it as its preferred member. When another member runs the call, the envelope names it in "preferred_member" and says why in "preferred_member_note". Otherwise omit to use the first available member in priority order. A thread starts on the member holding its latest session and may fall back.',
        },
      },
      required: ['agent', 'message'],
    },
    CALL_AGENT_SYNONYMS,
  );
}
