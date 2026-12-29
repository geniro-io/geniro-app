import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Which data steps this profile has been through: the settings file's version
 * and the daemon's journal (`app_migrations`, `v1/migrations` there). Two equal
 * answers mean an older Geniro may still work on the data; it is read without
 * the service, and changes nothing.
 */
export function readDataVersion(dataDir: string): string {
  return JSON.stringify({
    settings: settingsVersion(join(dataDir, 'settings.json')),
    steps: appliedSteps(join(dataDir, 'geniro.db')),
  });
}

function settingsVersion(path: string): unknown {
  if (!existsSync(path)) {
    return null;
  }
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  return raw.settingsVersion ?? 0;
}

function appliedSteps(path: string): string[] {
  if (!existsSync(path)) {
    return [];
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const journal = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'app_migrations'",
      )
      .get();
    return journal === undefined
      ? []
      : db
          .prepare('select id from app_migrations order by id')
          .all()
          .map(({ id }) => String(id));
  } finally {
    db.close();
  }
}
