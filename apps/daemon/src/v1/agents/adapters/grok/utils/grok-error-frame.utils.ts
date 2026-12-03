import { asRecord, asString } from '../../../utils/json-util';

/**
 * An error reply whose `data` is a string carries the sentence the user should
 * read (`{code:-32602, message:'Invalid params', data:"Permission Denied: …"}`),
 * while `message` is only JSON-RPC's category. Returns the frame with that
 * sentence as its message; every other frame comes back untouched.
 */
export function surfaceErrorData(frame: unknown): unknown {
  const root = asRecord(frame);
  const error = asRecord(root?.error);
  const data = asString(error?.data)?.trim();
  if (root === null || error === null || !data || 'method' in root) {
    return frame;
  }
  const { data: _data, ...rest } = error;
  return { ...root, error: { ...rest, message: data } };
}
