import {
  TEAM_NOTES_DEFAULT_LIMIT,
  TEAM_NOTES_MAX_LIMIT,
  TEAM_NOTES_REPLY_BUDGET_CHARS,
} from '../../../agents/chat.types';

/** What a model reads about `team_notes`. */
export function teamNotesInstructions(): string {
  return (
    "Read this team run's shared team notes — the contracts, decisions, facts, pitfalls and " +
    'pointers the agents of this run wrote with team_note. The notes you have not read already arrive ' +
    'in the opening message of each call you answer, those about your task first, and count as read ' +
    'there, so do not call it just to start. Use it when you need more: before you change something other agents depend on (an ' +
    'interface, a shared file, an agreed decision), whenever a message or a reply says team notes are ' +
    'unread (`unread_team_notes`), and when that message says more notes are unread than it quoted. To find ' +
    'something specific — where a file lives, how a command is run, why something was decided — search with ' +
    '`query` before you rediscover it. Do not use ' +
    'it to wait for another agent or to pass it a message: notes reach no one by themselves — use ' +
    'call_agent or message_agent for that. With no filter a reply holds only the notes you have not been shown yet and did not write — every current note the first time you read, and again after your context is compacted or your session is replaced — and says how many it left out; `since: 0` reads every note. Newest first; a note another one superseded is left out, and so is a pointer about a pull request that has been merged or closed since, ' +
    "unless `include_superseded`. Narrow it by `subject` (`pr:971`, `ticket:ABC-12`), by `kind`, by `author` (an agent's name), or by note " +
    `number with \`since\` / \`before\`. One reply holds at most \`limit\` notes (default ${TEAM_NOTES_DEFAULT_LIMIT}, ` +
    `at most ${TEAM_NOTES_MAX_LIMIT}) and about ${TEAM_NOTES_REPLY_BUDGET_CHARS.toLocaleString('en-US')} characters; when ` +
    'more remain it says how many and gives the call that fetches the next older ones. After ' +
    'the app restarts, every note you did not write counts as unread again (a superseded one never does) until you read it.'
  );
}
