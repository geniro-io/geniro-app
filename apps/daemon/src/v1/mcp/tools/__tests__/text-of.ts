export function textOf(result: { content: { text: string }[] }): string {
  return result.content[0]!.text;
}
