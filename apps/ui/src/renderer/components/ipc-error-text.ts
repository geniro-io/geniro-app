const IPC_PREFIX = /^Error invoking remote method '[^']*': (?:Error: )?/;
const SCHEMA_REFUSAL = /^(?:\$?ZodError: )?(\[\s*\{[\s\S]*\}\s*\])$/;

/** The sentences of a schema's refusal, which arrives as the JSON of its issues; null for any other text. */
function schemaRefusal(text: string): string | null {
  const issues = SCHEMA_REFUSAL.exec(text.trim())?.[1];
  if (issues === undefined) {
    return null;
  }
  try {
    const said = (JSON.parse(issues) as { message?: unknown }[])
      .map((issue) => issue.message)
      .filter((message) => typeof message === 'string');
    return said.length === 0 ? null : [...new Set(said)].join('. ');
  } catch {
    return null;
  }
}

/** What main said when it refused a call, without Electron's own wrapping or a schema's JSON. */
export function ipcErrorText(err: unknown): string {
  const text = (err instanceof Error ? err.message : String(err)).replace(
    IPC_PREFIX,
    '',
  );
  return schemaRefusal(text) ?? text;
}
