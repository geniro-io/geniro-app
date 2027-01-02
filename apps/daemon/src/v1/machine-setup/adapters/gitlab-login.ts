import { z } from 'zod';

import { asRecord } from '../../agents/utils/json-util';
import {
  CODE_HOST_PATTERN,
  type GitlabServer,
} from '../../code-accounts/code-accounts.types';
import { GLAB_FOR_GIT } from '../../code-accounts/services/code-sign-in.service';
import { parseGitlabStatus } from '../../code-accounts/utils/gitlab-status';
import { registerSecret } from '../../diagnostics/utils/redact';
import {
  decoded,
  encoded,
  type HostReading,
  type HostStand,
  type LoginBlock,
  type LoginOffer,
  type LoginReading,
  MachineLogin,
  type MachineLoginTools,
  type MachineRef,
  markOfSecret,
  OwnSignInError,
  type SignInAsk,
  type UnrevokedToken,
} from '../../machines/adapters/machine-login';
import type { HostCliAnswer, HostCliRunner } from '../utils/host-cli';
import { SlowAnswer } from '../utils/slow-answer';

const DAY_MS = 24 * 60 * 60_000;
/** GitLab lets a token last a year at most. */
const LIFE_DAYS = 360;
const RENEW_BEFORE_MS = 30 * DAY_MS;
/** `glab auth status` of this Mac asks every GitLab itself. */
const ASK_AGAIN_MS = 10 * 60_000;
const REVOKE_AGAIN_MS = 5 * 60_000;

/**
 * What a server may do in the user's GitLab: their code and merge requests, in
 * the projects they are a member of. Never tokens, keys, members or settings.
 * Held against GitLab 19.2 and 19.8, `config/authz/permission_groups`.
 */
const GRANULAR_SCOPES = [
  {
    access: 'all_memberships',
    permissions: [
      'download_code',
      'push_code',
      'read_code',
      'read_repository',
      'read_commit',
      'read_branch',
      'create_branch',
      'delete_branch',
      'read_project',
      'read_member',
      'read_label',
      'read_merge_request',
      'create_merge_request',
      'update_merge_request',
      'approve_merge_request',
      'merge_merge_request',
      'read_work_item',
      // A comment on a merge request needs it too.
      'create_work_item',
      'update_work_item',
      'create_markdown_upload',
      'read_pipeline',
      'create_pipeline',
      'update_pipeline',
      'read_job',
      'run_job',
      'read_job_artifact',
    ],
  },
  {
    access: 'user',
    permissions: ['read_user', 'read_project', 'read_merge_request'],
  },
];

const hostSchema = z.string().regex(CODE_HOST_PATTERN);

const grantSchema = z.object({
  hosts: z.array(
    z.object({
      host: hostSchema,
      /** Null once `glab` has it: this Geniro keeps no second copy. */
      token: z.string().min(8).nullable(),
      mark: z.string(),
      /** `glab` was not done with it, and may hold it or what was there before. */
      half: z.boolean().default(false),
      /** What Geniro gave before, while `glab` may still hold that. */
      before: z.string().nullable().default(null),
    }),
  ),
});
export type GitlabGrant = z.infer<typeof grantSchema>;
type GivenHost = GitlabGrant['hosts'][number];

/** What this Mac made in the user's GitLab: names and numbers, never a token. */
const madeSchema = z.array(
  z.object({
    machine: z.string(),
    host: hostSchema,
    user: z.string().nullable(),
    id: z.number().int(),
    name: z.string(),
    mark: z.string(),
    at: z.iso.datetime(),
    until: z.iso.date().nullable(),
    /** Nobody is to work by it any more. */
    ending: z.boolean(),
  }),
);
type Made = z.infer<typeof madeSchema>[number];

const tokenSchema = z.object({
  id: z.number().int(),
  token: z.string().min(8),
  expires_at: z.iso.date().nullish(),
});

/** One GitLab `glab` of this Mac is signed in to. */
interface MacHost {
  host: string;
  user: string | null;
}

/** No token was made; `byCode` where GitLab never will make one. */
class NotMadeError extends Error {
  constructor(
    message: string,
    readonly byCode: boolean,
  ) {
    super(message);
  }
}

/**
 * The user's GitLab servers, as `glab` of this Mac knows them. Each machine is
 * given a token of its own, made in the user's account by that `glab`, so the
 * login of the Mac, a personal token too, is neither copied nor spent, and one
 * machine is cut off without the others. Where a GitLab is too old for that, or
 * its admin forbids it, the machine signs in by itself, by a code: that sign-in
 * is its owner's, and nothing here ends it.
 */
export class GitlabMachineLogin extends MachineLogin<GitlabGrant> {
  readonly id = 'gitlab';
  readonly title = 'GitLab';
  readonly lacks = 'full GitLab access';
  readonly everyServer = false;
  readonly vendor = {
    account: 'GitLab',
    vendor: 'GitLab',
    endUrl: null,
    endWhere: 'on that server with glab auth logout',
  };
  protected readonly grantSchema = grantSchema;

  /** The GitLab servers `glab` of this machine is signed in to. */
  private readonly there: SlowAnswer<readonly GitlabServer[]>;
  /** Hosts `glab` of this machine is being given a token for. */
  private readonly settling = new Set<string>();
  private macs: { at: number; hosts: readonly MacHost[] } | null = null;
  /** By host, why only a code signs a machine in there. */
  private readonly byCode = new Map<string, string>();
  /** By machine and host, why nothing is given until the user asks for it. */
  private readonly stopped = new Map<string, string>();
  /** By machine and host, when the last token was made: none is made twice by itself. */
  private readonly madeAt = new Map<string, number>();
  /** Machines the user asked again for, whose refused token may be replaced. */
  private readonly allowed = new Set<string>();
  private records: readonly Made[] | null = null;
  private readonly triedAt = new Map<string, number>();
  private readonly left = new Map<string, UnrevokedToken>();

  constructor(
    tools: MachineLoginTools,
    /** Null where no `glab` may be run: on a stand without a fake one. */
    private readonly glab: HostCliRunner | null,
    /** The `glab` of this machine: whether it can sign the machine in, and putting one there that can. */
    private readonly own: {
      fits: () => Promise<boolean>;
      install: () => Promise<void>;
    },
    private readonly now: () => number = Date.now,
  ) {
    super(tools, async () => null);
    this.there = new SlowAnswer(
      async (before) => (await this.readStatus()) ?? before ?? [],
      now,
    );
  }

  /** What is given is said host by host (`hostsOf`). */
  async offer(): Promise<LoginOffer> {
    return {
      kind: 'unavailable',
      reason: 'glab is signed in to no GitLab on this Mac.',
      fix: 'glab auth login',
    };
  }

  async isOnMac(): Promise<boolean> {
    return (await this.onMac()).length > 0;
  }

  override tryAgain({ id }: MachineRef): void {
    this.macs = null;
    this.byCode.clear();
    for (const known of [this.stopped, this.madeAt]) {
      for (const key of known.keys()) {
        if (key.startsWith(`${id} `)) {
          known.delete(key);
        }
      }
    }
    this.allowed.add(id);
  }

  override async hostsOf(
    machine: MachineRef,
    { blocked, hosts }: LoginReading,
    mine: boolean,
  ): Promise<HostStand[]> {
    const there = hosts ?? [];
    const macs = await this.onMac();
    const made = (await this.made()).filter(
      (one) => one.machine === machine.id && !one.ending,
    );
    const names = new Set([...macs, ...there].map(({ host }) => host));
    const stands: HostStand[] = [];
    for (const host of names) {
      stands.push(
        await this.standOf(machine, host, {
          there: there.find((one) => one.host === host) ?? null,
          mac: macs.find((one) => one.host === host) ?? null,
          made: made.filter((one) => one.host === host),
          isRead: blocked === null && hosts !== null,
          mine,
        }),
      );
    }
    this.allowed.delete(machine.id);
    return stands.toSorted((one, other) => one.host.localeCompare(other.host));
  }

  private async standOf(
    machine: MachineRef,
    host: string,
    {
      there,
      mac,
      made,
      isRead,
      mine,
    }: {
      there: HostReading | null;
      mac: MacHost | null;
      made: readonly Made[];
      /** False while there is no `glab` to say what the machine holds. */
      isRead: boolean;
      mine: boolean;
    },
  ): Promise<HostStand> {
    const standing = there?.standing ?? 'missing';
    const held =
      there === null || there.mark === null
        ? undefined
        : made.find(({ mark }) => mark === there.mark);
    if (standing === 'own' || standing === 'ended') {
      // What this Mac made for it is in nobody's use.
      await this.end(made);
      return standing === 'own'
        ? { host, state: 'in', by: 'server' }
        : {
            host,
            state: 'ended',
            why: `The sign-in to ${host} made on this server ended.`,
            byCode: true,
          };
    }
    if (held !== undefined || (isRead && there === null)) {
      // What came before it, or never arrived.
      await this.end(made.filter((one) => one !== held));
    }
    if (standing === 'held') {
      if (there?.answers === false) {
        return {
          host,
          state: 'failed',
          why: `${host} does not answer from this server.`,
        };
      }
      if (held === undefined && !mine) {
        return { host, state: 'in', by: 'other-mac' };
      }
      const isStale =
        held === undefined || isOfAnother(held, mac) || this.endsSoon(held);
      return mac !== null && isStale && this.mayGive(machine, host, true)
        ? { host, state: 'give', isIn: true }
        : { host, state: 'in', by: 'this-mac' };
    }
    if (mac === null) {
      return {
        host,
        state: 'ended',
        why: `glab on this Mac is not signed in to ${host}.`,
        byCode: true,
      };
    }
    if (
      standing === 'refused' &&
      mine &&
      !this.allowed.has(machine.id) &&
      held !== undefined
    ) {
      return {
        host,
        state: 'ended',
        why: `${host} does not take the token of this server any more.`,
        byCode: false,
      };
    }
    const code = this.byCode.get(host);
    if (code !== undefined) {
      return { host, state: 'code', why: code };
    }
    const stopped = this.stopped.get(keyOf(machine, host));
    if (stopped !== undefined) {
      return { host, state: 'failed', why: stopped };
    }
    return this.mayGive(machine, host, false)
      ? { host, state: 'give', isIn: false }
      : {
          host,
          state: 'failed',
          why: `This server did not keep the token made for it in ${host}.`,
        };
  }

  /** By itself this Mac makes one token a day for a host at most: each is a letter from GitLab. */
  private mayGive(
    machine: MachineRef,
    host: string,
    isInUse: boolean,
  ): boolean {
    if (
      isInUse &&
      (this.byCode.has(host) || this.stopped.has(keyOf(machine, host)))
    ) {
      return false;
    }
    const at = this.madeAt.get(keyOf(machine, host));
    return at === undefined || this.now() - at >= DAY_MS;
  }

  private endsSoon(made: Made | undefined): boolean {
    const until = made?.until ?? null;
    return until !== null && Date.parse(until) - this.now() < RENEW_BEFORE_MS;
  }

  async grant(
    machine: MachineRef,
    { hosts, signal }: SignInAsk,
  ): Promise<GitlabGrant> {
    const given: GivenHost[] = [];
    const macs = await this.onMac();
    for (const mac of macs.filter(({ host }) => hosts.includes(host))) {
      signal.throwIfAborted();
      given.push(await this.oneFor(machine, mac));
    }
    return { hosts: given };
  }

  private async oneFor(
    machine: MachineRef,
    { host, user }: MacHost,
  ): Promise<GivenHost> {
    const key = keyOf(machine, host);
    try {
      const token = await this.make(machine, host, user);
      this.stopped.delete(key);
      return {
        host,
        token,
        mark: markOfSecret(token),
        half: false,
        before: null,
      };
    } catch (error) {
      if (error instanceof NotMadeError) {
        if (error.byCode) {
          this.byCode.set(host, error.message);
        } else {
          this.stopped.set(key, error.message);
        }
      }
      throw error;
    }
  }

  /** A token of this machine's own. Its number is written down before anybody is given it. */
  private async make(
    { id: machine, geniroId }: MachineRef,
    host: string,
    user: string | null,
  ): Promise<string> {
    this.madeAt.set(keyOf({ id: machine }, host), this.now());
    const name = `Geniro server ${geniroId.slice(0, 8)}`;
    const body = { name, granular_scopes: GRANULAR_SCOPES };
    const dated = {
      ...body,
      expires_at: new Date(this.now() + LIFE_DAYS * DAY_MS)
        .toISOString()
        .slice(0, 10),
    };
    let answer = await this.api(
      host,
      'POST',
      'user/personal_access_tokens',
      dated,
    );
    if (answer.status === 400 && /expir/iu.test(answer.body)) {
      // This GitLab allows less, and sets its own limit when none is asked for.
      answer = await this.api(
        host,
        'POST',
        'user/personal_access_tokens',
        body,
      );
    }
    if (answer.status !== 201) {
      throw notMade(host, answer.status);
    }
    const made = tokenSchema.parse(JSON.parse(answer.body));
    registerSecret(made.token, 'GitLab token');
    await this.note((known) => [
      ...known,
      {
        machine,
        host,
        user,
        id: made.id,
        name,
        mark: markOfSecret(made.token),
        at: new Date(this.now()).toISOString(),
        until: made.expires_at ?? null,
        ending: false,
      },
    ]);
    return made.token;
  }

  override async tidy(isGone: (machineId: string) => boolean): Promise<void> {
    const made = await this.made();
    await this.end(made.filter(({ machine }) => isGone(machine)));
    await this.revokeEnding();
  }

  override unrevoked(): readonly UnrevokedToken[] {
    return [...this.left.values()];
  }

  private async end(tokens: readonly Made[]): Promise<void> {
    const names = new Set(
      tokens.filter(({ ending }) => !ending).map((one) => nameOf(one)),
    );
    if (names.size === 0) {
      return;
    }
    await this.note((known) =>
      known.map((one) =>
        names.has(nameOf(one)) ? { ...one, ending: true } : one,
      ),
    );
    await this.revokeEnding();
  }

  /** By the login of this Mac and by number alone: no machine has to answer for it. */
  private async revokeEnding(): Promise<void> {
    for (const one of (await this.made()).filter(({ ending }) => ending)) {
      const name = nameOf(one);
      const tried = this.triedAt.get(name);
      if (tried !== undefined && this.now() - tried < REVOKE_AGAIN_MS) {
        continue;
      }
      this.triedAt.set(name, this.now());
      if (await this.revokeOne(one).catch(() => false)) {
        this.left.delete(name);
        await this.note((known) =>
          known.filter((other) => nameOf(other) !== name),
        );
      } else {
        this.left.set(name, {
          id: name,
          host: one.host,
          name: one.name,
          url: `https://${one.host}/-/user_settings/personal_access_tokens`,
        });
      }
    }
  }

  private async revokeOne({ host, id, user, until }: Made): Promise<boolean> {
    if (until !== null && Date.parse(until) <= this.now()) {
      return true;
    }
    const mac = (await this.onMac()).find((one) => one.host === host);
    // To another account GitLab says that there is no such token.
    if (mac === undefined || isOfAnother({ user }, mac)) {
      return false;
    }
    const { status } = await this.api(
      host,
      'DELETE',
      `personal_access_tokens/${id}`,
    );
    return status === 204 || status === 404;
  }

  private async made(): Promise<readonly Made[]> {
    this.records ??=
      madeSchema.safeParse(decoded(await this.given.read(this.id))).data ?? [];
    return this.records;
  }

  private note(
    next: (known: readonly Made[]) => readonly Made[],
  ): Promise<void> {
    return this.inOrder(async () => {
      const records = next(await this.made());
      await this.given.write(this.id, encoded(records));
      this.records = records;
    });
  }

  /** The GitLab servers of this Mac; what was known stands while `glab` gives no answer. */
  private async onMac(): Promise<readonly MacHost[]> {
    if (this.macs !== null && this.now() - this.macs.at < ASK_AGAIN_MS) {
      return this.macs.hosts;
    }
    const read = await this.readStatus();
    if (read === null) {
      return this.macs?.hosts ?? [];
    }
    const hosts = read
      .filter(({ state }) => state !== 'signed-out')
      .map(({ host, login }) => ({
        host,
        user: login ?? this.userBefore(host),
      }));
    this.macs = { at: this.now(), hosts };
    return hosts;
  }

  /** A GitLab out of reach names nobody, and its user is who it was. */
  private userBefore(host: string): string | null {
    return this.macs?.hosts.find((one) => one.host === host)?.user ?? null;
  }

  /** Its owner signed this machine in to the host just now: nobody waits to hear that from the host. */
  signedInHere(host: string): void {
    this.there.change((servers) => [
      ...servers.filter((one) => one.host !== host),
      { host, login: null, state: 'signed-in' },
    ]);
  }

  override async read(): Promise<LoginReading> {
    const blocked = await this.blockedBy();
    const hosts = blocked === null ? await this.readHosts() : [];
    return {
      standing: 'missing',
      mark: null,
      from: this.giver(),
      blocked,
      hosts,
    };
  }

  /** Null while no GitLab had the time to say who is signed in to it. */
  private async readHosts(): Promise<HostReading[] | null> {
    const servers = await this.there.read();
    if (servers === null) {
      return null;
    }
    const given = this.grantHeld()?.hosts ?? [];
    const readings: HostReading[] = [];
    for (const host of new Set(
      [...given, ...servers].map(({ host }) => host),
    )) {
      // What `glab` holds meanwhile is not settled yet.
      const wasSettling = this.settling.has(host);
      const token = await this.tokenOf(host);
      const isSettling = wasSettling || this.settling.has(host);
      if (token === null && !isSettling) {
        continue;
      }
      const mark = token === null ? null : markOfSecret(token);
      const entry = given.find((one) => one.host === host) ?? null;
      const state = servers.find((one) => one.host === host)?.state;
      const isOurs = isGiven(mark, entry);
      const refused = state === 'signed-out';
      const isHalf = entry?.half === true && mark === entry.mark;
      readings.push({
        host,
        standing:
          isSettling || isHalf
            ? 'missing'
            : isOurs
              ? refused
                ? 'refused'
                : 'held'
              : refused
                ? 'ended'
                : 'own',
        mark: isOurs && !isSettling ? mark : null,
        answers: state !== 'unread',
      });
    }
    return readings;
  }

  protected markOf(): string | null {
    return null;
  }

  protected override async blockedBy(): Promise<LoginBlock | null> {
    return (await this.own.fits())
      ? null
      : { reason: 'glab is not installed on this server.', fix: null };
  }

  override equip(): Promise<void> {
    return this.own.install();
  }

  /** Joins what is held already, one host after another: one that breaks off leaves the others as they are. */
  protected override async settle({
    hosts,
  }: GitlabGrant): Promise<GitlabGrant> {
    for (const given of hosts) {
      this.settling.add(given.host);
      try {
        await this.settleOne(given);
      } finally {
        this.changedHere(given.host);
        this.settling.delete(given.host);
      }
    }
    return { hosts: this.trace()?.hosts ?? [] };
  }

  private async settleOne({ host, token }: GivenHost): Promise<void> {
    if (token === null) {
      throw new Error('nothing was given');
    }
    registerSecret(token, 'GitLab token');
    const held = this.trace()?.hosts ?? [];
    const now = await this.tokenOf(host);
    const before = now === null ? null : markOfSecret(now);
    if (
      before !== null &&
      !isGiven(before, held.find((one) => one.host === host) ?? null)
    ) {
      throw new OwnSignInError();
    }
    const keep = (half: boolean): Promise<void> =>
      this.keep({
        hosts: [
          ...held.filter((one) => one.host !== host),
          {
            host,
            token: null,
            mark: markOfSecret(token),
            half,
            before: half ? before : null,
          },
        ],
      });
    // Before `glab` has it: whatever breaks off from here on, it is known whose it is.
    await keep(true);
    await this.must(
      ['auth', 'login', '--hostname', host, '--stdin', ...GLAB_FOR_GIT],
      `${token}\n`,
    );
    await keep(false);
  }

  /** Off this machine alone, and only the very token that was given: what its owner signed in to there stays. */
  protected override async erase({ hosts }: GitlabGrant): Promise<void> {
    for (const entry of hosts) {
      const token = await this.tokenOf(entry.host);
      if (token !== null && isGiven(markOfSecret(token), entry)) {
        await this.must(['auth', 'logout', '--hostname', entry.host]);
      }
      this.changedHere(entry.host);
    }
  }

  /** What was known of the host is of the sign-in before. */
  private changedHere(host: string): void {
    this.there.change((servers) => servers.filter((one) => one.host !== host));
  }

  /** What `glab` of this computer holds for the host, without asking GitLab. */
  private async tokenOf(host: string): Promise<string | null> {
    const { code, stdout } = await this.ask([
      'config',
      'get',
      'token',
      '--host',
      host,
    ]);
    if (code !== 0) {
      throw new Error(`glab did not say what it holds for ${host}`);
    }
    const token = stdout.trim();
    if (token === '') {
      return null;
    }
    registerSecret(token, 'GitLab token');
    return token;
  }

  private async readStatus(): Promise<GitlabServer[] | null> {
    const answer = await this.glab?.([
      'auth',
      'status',
      '--all',
      '--output',
      'json',
    ]);
    if (answer === undefined || answer.code === null) {
      return null;
    }
    const servers = parseGitlabStatus(answer);
    if (!Array.isArray(servers)) {
      return null;
    }
    const signedIn = new Set(
      rowsOf(answer.stdout)
        .filter((row) => row.token_source !== 'none')
        .map((row) => String(row.host).toLowerCase()),
    );
    return servers.filter(
      ({ host }) => signedIn.has(host) && hostSchema.safeParse(host).success,
    );
  }

  /** One call of GitLab's API under the login of `glab`; the body goes by stdin. */
  private async api(
    host: string,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number | null; body: string }> {
    const { stdout } = await this.ask(
      [
        'api',
        '--method',
        method,
        '--include',
        ...(body === undefined ? [] : ['--input', '-']),
        path,
      ],
      body === undefined ? undefined : JSON.stringify(body),
      // `--hostname` takes no port.
      { GITLAB_HOST: host },
    );
    const status = /^HTTP\/\S+ (\d{3})/u.exec(stdout)?.[1];
    const head = /\r?\n\r?\n/u.exec(stdout);
    return {
      status: status === undefined ? null : Number(status),
      body: head === null ? '' : stdout.slice(head.index + head[0].length),
    };
  }

  private async ask(
    args: string[],
    stdin?: string,
    env?: Record<string, string>,
  ): Promise<HostCliAnswer> {
    const answer = await this.glab?.(
      args,
      stdin,
      env === undefined ? {} : { env },
    );
    if (answer === undefined || answer.code === null) {
      throw new Error('glab did not answer');
    }
    return answer;
  }

  private async must(args: string[], stdin?: string): Promise<void> {
    if ((await this.ask(args, stdin)).code !== 0) {
      throw new Error(`glab ${args.slice(0, 2).join(' ')} did not work there`);
    }
  }
}

function keyOf({ id }: Pick<MachineRef, 'id'>, host: string): string {
  return `${id} ${host}`;
}

function nameOf({ host, id }: Made): string {
  return `${host} ${id}`;
}

/** Known to be of another account; who it is may not be known. */
function isOfAnother(
  made: Pick<Made, 'user'> | undefined,
  mac: MacHost | null,
): boolean {
  const [one, other] = [made?.user ?? null, mac?.user ?? null];
  return one !== null && other !== null && one !== other;
}

function isGiven(mark: string | null, entry: GivenHost | null): boolean {
  return mark !== null && (mark === entry?.mark || mark === entry?.before);
}

function notMade(host: string, status: number | null): NotMadeError {
  if (status === null || status >= 500 || status === 429) {
    return new NotMadeError(
      `${host} did not answer this Mac, so no token was made for the server.`,
      false,
    );
  }
  return status === 401
    ? new NotMadeError(
        `${host} does not take the sign-in of glab on this Mac any more.`,
        false,
      )
    : new NotMadeError(
        `${host} needs a sign-in of its own on each server.`,
        true,
      );
}

function rowsOf(stdout: string): Record<string, unknown>[] {
  const hosts = asRecord(JSON.parse(stdout))?.hosts;
  return Array.isArray(hosts)
    ? hosts.map(asRecord).filter((row) => row !== null)
    : [];
}
