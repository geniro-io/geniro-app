const SCRIPT_ROW_ID = /^.+#\d+$/;

/** The id of the `tool_call` and `tool_result` rows of a code-mode script's call `index`. */
export function scriptRowId(prefix: string, index: number): string {
  return `${prefix}#${index}`;
}

/**
 * Whether a tool row's id was made by {@link scriptRowId}. No CLI's own call id
 * ends in `#` and digits, so the shape alone tells a script's call apart.
 */
export function isScriptRowId(id: string): boolean {
  return SCRIPT_ROW_ID.test(id);
}
