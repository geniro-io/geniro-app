/** The description `read_settings` is listed with. */
export function readSettingsInstructions(): string {
  return `Reads the settings the user has in the app as they stand now: saved setups for new chats (runConfigs), saved prompts (fastActions), accounts of the agent apps (configProfiles), custom instructions, reply language, theme, command center instructions, the memory, knowledge and lessons switches, and the kept-session limits. Use it when the user asks what one of those is set to, or before you propose a change with save_settings. Do NOT use it to change anything: it writes nothing. A CLI profile's folder shows as a <set:…> token; name the profile to the user by its name, and pass the token back as it shows when you change it.`;
}
