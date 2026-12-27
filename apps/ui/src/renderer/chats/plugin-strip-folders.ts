import {
  readRunRecords,
  withRunRecord,
  writeRunRecords,
} from '../command-center/run-records';

const KEY = 'geniro.pluginStripFolders';
const KEPT = 200;
const isKept = (value: unknown): value is true => value === true;

/** Whether threads in this folder had the plugins' line the last time one was open on this device. */
export function hadPluginStrip(folder: string | null): boolean {
  return folder !== null && readRunRecords(KEY, isKept)[folder] === true;
}

export function rememberPluginStrip(folder: string | null, had: boolean): void {
  if (folder === null) {
    return;
  }
  const records = readRunRecords(KEY, isKept);
  if (had) {
    writeRunRecords(KEY, withRunRecord(records, folder, true, KEPT));
  } else if (folder in records) {
    const { [folder]: _gone, ...rest } = records;
    writeRunRecords(KEY, rest);
  }
}
