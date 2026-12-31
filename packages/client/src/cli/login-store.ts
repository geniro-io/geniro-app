import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** Where the command goes and what it shows there. */
export interface Login {
  /** Geniro's address, or its port at the far end of `ssh`. */
  at: { url: string } | { ssh: string; port: number };
  key: string;
}

export interface LoginStore {
  read(): Promise<Login | null>;
  write(login: Login): Promise<void>;
  /** One already gone is a success. */
  remove(): Promise<void>;
}

const SECURITY = '/usr/bin/security';
const ITEM = ['-s', 'geniro.cli', '-a', 'login'];
/** `security`'s exit status for "no such item". */
const ITEM_NOT_FOUND = 44;

/** The user's Keychain on a Mac, a file only they may read elsewhere. */
export function loginStore(): LoginStore {
  return process.platform === 'darwin' ? keychain : fileStore(loginFile());
}

function loginFile(): string {
  return join(
    process.env.XDG_CONFIG_HOME || join(homedir(), '.config'),
    'geniro',
    'credentials.json',
  );
}

export function fileStore(path: string): LoginStore {
  return {
    read: async () => {
      const text = await readFile(path, 'utf8').catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          return null;
        }
        throw error;
      });
      return text === null ? null : (JSON.parse(text) as Login);
    },
    write: async (login) => {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      const made = `${path}.${randomUUID()}`;
      try {
        await writeFile(made, JSON.stringify(login), {
          mode: 0o600,
          flag: 'wx',
        });
        await rename(made, path);
      } catch (error) {
        await rm(made, { force: true });
        throw error;
      }
    },
    remove: () => rm(path, { force: true }),
  };
}

const keychain: LoginStore = {
  read: async () => {
    const { code, stdout } = await security([
      'find-generic-password',
      ...ITEM,
      '-w',
    ]);
    if (code === ITEM_NOT_FOUND) {
      return null;
    }
    if (code !== 0) {
      throw keychainFailed();
    }
    return JSON.parse(
      Buffer.from(stdout.trim(), 'base64url').toString('utf8'),
    ) as Login;
  },
  write: async (login) => {
    // On stdin: an argument would show the key to anyone who runs `ps`.
    const value = Buffer.from(JSON.stringify(login)).toString('base64url');
    await new Promise<void>((resolve, reject) => {
      const child = spawn(SECURITY, ['-i'], {
        stdio: ['pipe', 'ignore', 'ignore'],
      });
      child.on('error', reject);
      child.on('close', () => resolve());
      child.stdin.end(
        `add-generic-password -U ${ITEM.join(' ')} -w ${value}\n`,
      );
    });
    // `-i` exits 0 after a line that failed, so only reading it back tells.
    const kept = await keychain.read();
    if (kept?.key !== login.key) {
      throw keychainFailed();
    }
  },
  remove: async () => {
    const { code } = await security(['delete-generic-password', ...ITEM]);
    if (code !== 0 && code !== ITEM_NOT_FOUND) {
      throw keychainFailed();
    }
  },
};

function security(args: string[]): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(SECURITY, args, (error, stdout) => {
      resolve({
        code:
          error === null ? 0 : typeof error.code === 'number' ? error.code : -1,
        stdout,
      });
    });
  });
}

function keychainFailed(): Error {
  return new Error('The Mac did not open its Keychain, where the key is kept');
}
