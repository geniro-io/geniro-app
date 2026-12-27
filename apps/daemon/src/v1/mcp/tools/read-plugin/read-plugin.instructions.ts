import { HOST_PLUGIN_TOOL } from '../../../agents/chat.types';

/** What a model reads about `read_plugin`. */
export function readPluginInstructions(): string {
  return `Read a Geniro Plugin this chat shows, so you can change it: its page, its styles, its scripts or its plugin.yaml. With \`slug\` it copies the plugin's files into a fresh temporary folder and answers that folder, the plugin's state, its files, the \`sample\` its last card was drawn with, and \`base\`. Edit the copy, then pass it to ${HOST_PLUGIN_TOOL} as \`dir\` with the same \`slug\` and \`base\`; the plugin itself goes on working unchanged until the user approves that card. Without \`slug\` it lists this chat's plugins. Use it before every change of a plugin that exists; never edit files under Geniro's plugins folder. Not for making a new one.`;
}
