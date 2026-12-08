import { CODEX_MODEL_NOT_FOUND_ERROR } from '../codex.const';

/**
 * A failed turn's message, with what to do when codex could not run its model
 * and Geniro named none: codex then ran the `model` its own `config.toml`
 * sets, which the composer's "default model" does not show.
 */
export function withModelRefusalHint(
  message: string,
  errorInfo: string | null,
  modelChosen: boolean,
): string {
  if (modelChosen || errorInfo !== CODEX_MODEL_NOT_FOUND_ERROR) {
    return message;
  }
  return `${message} This chat runs on codex's default model, which the \`model\` line of codex's config.toml sets. Pick a model in the chat's model menu, which lists the ones this sign-in can use, or change that line.`;
}
