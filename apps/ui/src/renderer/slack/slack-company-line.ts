const PREFIX = 'geniro://slack/';
const CLIENT_ID = /^\d{6,}\.\d{6,}$/;

/** What one person sends their colleagues: it names the company's app and holds nothing secret. */
export function companyLine(clientId: string): string {
  return `${PREFIX}${clientId}`;
}

export function isClientId(text: string): boolean {
  return CLIENT_ID.test(text);
}

/** The company's app a line names; null while it is no whole line. */
export function clientIdOfLine(line: string): string | null {
  const id = line.startsWith(PREFIX) ? line.slice(PREFIX.length) : '';
  return isClientId(id) ? id : null;
}

/** Why a text is not a company's line; null while it is one, and while there is none. */
export function lineNote(line: string): string | null {
  if (line === '' || clientIdOfLine(line) !== null) {
    return null;
  }
  if (/^x(ox|app)/.test(line)) {
    return 'That is a token of an app. Paste it under Use an app I have.';
  }
  return line.startsWith(PREFIX)
    ? 'The line is cut short. Copy it whole.'
    : `This is not a company line. It starts with ${PREFIX}.`;
}

/** The Client Secret stands right under the Client ID in Slack, and must never be kept or sent on. */
export function isClientSecret(text: string): boolean {
  return /^[0-9a-f]{32}$/i.test(text);
}
