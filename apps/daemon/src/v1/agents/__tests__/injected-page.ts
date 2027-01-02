export function clickIn(markup: string, button = 0): void {
  document.body.innerHTML = markup;
  document
    .getElementById('go')!
    .dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button }),
    );
}

/** Stands in for the channel, so what is sent on the kept end is read at once. */
export class FakePort {
  sent: unknown[] = [];

  postMessage(message: unknown): void {
    this.sent.push(message);
  }
}
