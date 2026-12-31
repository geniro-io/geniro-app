/** What the storage would not keep, so this page still has it until it is reloaded. */
const unkept = new Map<string, string>();

export function keptOnDevice(key: string): string | null {
  return unkept.get(key) ?? localStorage.getItem(key);
}

/** False when the browser would not keep it: a full storage costs the remembering alone. */
export function keepOnDevice(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    unkept.delete(key);
    return true;
  } catch {
    unkept.set(key, value);
    return false;
  }
}

export function dropFromDevice(key: string): void {
  unkept.delete(key);
  localStorage.removeItem(key);
}
