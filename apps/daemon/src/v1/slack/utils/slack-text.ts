/** Slack reads these three itself in every text field; written so, a mention or a link in it stays plain text. */
export function escapeSlack(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/** An agent's Markdown with Slack's own marks for a person, a channel and everybody broken, so it can notify nobody. */
export function withoutMentions(markdown: string): string {
  return markdown.replace(/<(?=[!@#])/g, '<\u200b');
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** What the user typed, from the text Slack sends: its bot's own mention left out, links and names readable. */
export function typedText(text: string, botUserId: string): string {
  return text
    .replaceAll(new RegExp(`<@${botUserId}(?:\\|[^>]*)?>`, 'g'), '')
    .replace(
      /<([^<>|]+)(?:\|([^<>]*))?>/g,
      (_, target: string, label: string | undefined) => {
        const mark = /^[@#!]/.exec(target)?.[0];
        if (mark !== undefined) {
          const name =
            label === undefined || label === '' ? target.slice(1) : label;
          return `${mark === '#' ? '#' : '@'}${name.replace(/^@/, '')}`;
        }
        const address = target.replace(/^mailto:/, '');
        return label === undefined || label === '' || label === address
          ? address
          : `${label} (${address})`;
      },
    )
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .trim();
}
