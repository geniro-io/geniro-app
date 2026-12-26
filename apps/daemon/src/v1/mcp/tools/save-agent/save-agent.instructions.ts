import { resourceCardWait } from '../resource-card-tool';

export function saveAgentInstructions(answersAtOnce: boolean): string {
  return `Create a saved agent of the user's, or change one. A saved agent keeps its role, instructions, CLI and model under one name, works in a chat of its own, on a board card or in teams, and any chat may call it. Pass an id to change one, with only the fields that change; an id alone answers what it holds now. Use it when the user asks for an agent to keep, or for a change to one they name: a change reaches every team that uses it, which the card says. Do NOT use it for a team (propose_team), for how an agent differs in one team, or to bring an agent into this chat (call_agent). Its account is the user's to pick on its page. ${resourceCardWait(answersAtOnce, 'Create agent or Save changes')}`;
}
