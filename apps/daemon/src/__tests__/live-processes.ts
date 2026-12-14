import {
  type PlainProcess,
  scanPlainTable,
} from '../v1/agents/utils/run-process-scan';

export async function liveProcesses(): Promise<PlainProcess[]> {
  const rows = await scanPlainTable();
  if (rows === null) {
    throw new Error('the process table could not be read');
  }
  return rows;
}
