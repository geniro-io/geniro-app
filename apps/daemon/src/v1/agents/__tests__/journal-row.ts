export interface Row {
  seq: number;
  payload: string;
  createdAt: Date;
}

/** JSON TEXT, as the `payload` column hands it back. */
export function row(seq: number, payload: unknown): Row {
  return {
    seq,
    payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
    createdAt: new Date(seq * 1000),
  };
}
