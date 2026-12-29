/**
 * What `read` answers at this render of the caller: a ref, a store or a
 * stored flag, whose change redraws the caller by some other way. In a file
 * of its own: called in place, the React Compiler keeps the first answer for
 * as long as nothing the call names changes.
 */
export function useReadNow<T>(read: () => T): T {
  return read();
}
