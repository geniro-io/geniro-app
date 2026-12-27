/** The daemon's own phrases (`approval-options.utils.ts`) in the words the cards use; an agent's own label stays its own. */
const OPTION_WORDS: Readonly<Record<string, string>> = {
  'Allow for this session': 'Allow in this chat',
  'Deny for this session': 'Don’t allow in this chat',
  'Always deny': 'Never allow',
};

export function approvalOptionWords(label: string): string {
  return OPTION_WORDS[label] ?? label;
}
