import type { FakeChild } from '../../__tests__/fake-child';

/** The frames the adapter wrote to the child's stdin, parsed. */
export function framesOn(child: FakeChild): Record<string, unknown>[] {
  return child.stdin.written
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}
