import { resourceCardWait } from '../resource-card-tool';

/** The description `save_settings` is listed with. */
export function saveSettingsInstructions(answersAtOnce: boolean): string {
  return `Changes the settings the user has in the app: saved setups for new chats (runConfigs), saved prompts (fastActions), accounts of the agent apps (configProfiles), custom instructions, reply language, theme, command center instructions, the memory, knowledge and lessons switches, the kept-session limits, and how many called agents of a chat work at the same time (agentsAtOnce). Use it when the user asks in their own words for one of those to change; call read_settings first to see the value it holds now. Do NOT use it for anything else, and do NOT use it to change a profile's folder: name the profile, and pass its token as read_settings showed it. Search by meaning is switched on in Settings → Knowledge and search, because it downloads its model, so this tool does not change it. Each list is changed item by item: add, update by id, remove by id. ${resourceCardWait(answersAtOnce, 'Apply')}The app writes the change only where the settings still hold what the card showed.`;
}
