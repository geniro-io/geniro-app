/**
 * What a setup of a server asks of the world outside, played: the folder a Mac
 * stand gets as `GENIRO_STAND_VENDORS`, the agent apps of that Mac, and the
 * ones a server installs. Nothing here reads a sign-in of the user or opens
 * their browser.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const FAKE_GLAB = join(import.meta.dirname, 'fake-glab.mjs');

export const markOf = (secret) =>
  createHash('sha256').update(secret).digest('hex');

function program(path, text) {
  writeFileSync(path, text);
  chmodSync(path, 0o755);
  return path;
}

/** Follows a page as a browser would: the ones on this Mac, and back to a program that waits on this Mac. */
const OPEN = (pages) => `import { appendFileSync } from 'node:fs';
const start = new URL(process.argv[2]);
if (start.hostname !== '127.0.0.1' || !start.pathname.startsWith('/start/')) throw new Error('not a page of Geniro');
const page = new URL((await fetch(start, { redirect: 'manual' })).headers.get('location'));
appendFileSync(${JSON.stringify(pages)}, page.origin + page.pathname + '\\n');
const back = page.searchParams.get('redirect_uri');
if (page.hostname === '127.0.0.1') {
  await (await fetch(page)).text();
} else if (back !== null) {
  const to = new URL(back);
  if (!['127.0.0.1', 'localhost'].includes(to.hostname)) throw new Error('not of this Mac');
  to.search = new URLSearchParams({ code: 'stand-code', state: page.searchParams.get('state') ?? '' });
  await (await fetch(to)).text();
}
`;

/** The Mac's side. `tokens` are made up here and mean nothing anywhere. */
export function playMac(folder, openAi) {
  mkdirSync(folder, { recursive: true });
  const at = (name) => join(folder, name);
  const tokens = {
    github: `stand-github-${randomBytes(20).toString('hex')}`,
    /** What `gh` and `glab` of the Mac work by; neither may ever leave it. */
    ofMac: [
      `stand-own-github-${randomBytes(20).toString('hex')}`,
      `stand-own-gitlab-${randomBytes(20).toString('hex')}`,
    ],
    claude: () => readFileSync(at('claude-token'), 'utf8'),
  };
  const newClaudeToken = () =>
    writeFileSync(
      at('claude-token'),
      `sk-ant-oat01-${randomBytes(48).toString('hex')}`,
    );
  newClaudeToken();
  writeFileSync(at('openai'), openAi);
  const [ownGithub, ownGitlab] = tokens.ofMac;
  mkdirSync(at('glab-home'));
  const glabConfig = join(at('glab-home'), 'config.yml');
  writeFileSync(
    glabConfig,
    JSON.stringify({
      'gitlab.com': { token: ownGitlab, is_oauth2: 'true' },
      'git.stand.test': { token: ownGitlab, is_oauth2: 'true' },
    }),
  );
  writeFileSync(at('open.mjs'), OPEN(at('pages')));
  program(
    at('open'),
    `#!/bin/sh\nexec '${process.execPath}' '${at('open.mjs')}' "$1"\n`,
  );
  program(
    at('glab'),
    `#!/bin/sh\nFAKE_GLAB_HOME='${at('glab-home')}' exec '${process.execPath}' '${FAKE_GLAB}' "$@"\n`,
  );
  // As `gh` is since 2.108: its login lasts for hours, so a server needs one of its own.
  program(
    at('gh'),
    `#!/bin/sh
apart=$GH_CONFIG_DIR
case "$1 $2" in
  "--version "*) echo "gh version 2.108.0 (stand)" ;;
  "auth status") echo '{"hosts":{"github.com":[{"login":"stand","active":true,"refreshable":true}]}}' ;;
  "auth token") if [ -n "$apart" ]; then cat "$apart/hosts.yml"; else echo '${ownGithub}'; fi ;;
  "auth login")
    [ -n "$apart" ] || { echo "it would take the place of the login of the Mac" >&2; exit 1; }
    ! /usr/bin/security help >/dev/null 2>&1 || { echo "it can reach the Keychain of the Mac" >&2; exit 1; }
    echo asked >> '${at('github-asked')}'
    echo "! One-time code (STAN-DHUB) copied to clipboard" >&2
    echo "Open this URL to continue in your web browser: https://github.com/login/device" >&2
    while [ ! -e '${at('github-typed')}' ]; do sleep 0.3; done
    rm '${at('github-typed')}'
    printf %s '${tokens.github}' > "$apart/hosts.yml"
    echo "✓ Logged in as stand" >&2 ;;
  *) echo "the stand's gh knows no $1 $2" >&2; exit 1 ;;
esac
`,
  );
  const off =
    'echo "Geniro stand: this agent never answers on the Mac." >&2; exit 1';
  const cliPaths = {
    claude: program(
      at('claude'),
      `#!/bin/sh
case "$1 $2" in
  "--version "*) echo "2.1.0 (Claude Code)" ;;
  "auth status") echo '{"loggedIn":true,"authMethod":"claude.ai"}' ;;
  "setup-token "*) echo asked >> '${at('claude-asked')}'
    [ ! -e '${at('claude-declines')}' ] || { echo "Sign-in cancelled"; exit 1; }
    printf '\\033[2J\\033[3;1HYour token (valid for 1 year):\\033[5;1H%s\\033[7;1HStore this token securely.\\r\\n' "$(cat '${at('claude-token')}')" ;;
  *) ${off} ;;
esac
`,
    ),
    codex: program(
      at('codex'),
      `#!/bin/sh
case "$1 $2" in
  "--version "*) echo "codex-cli 0.150.0" ;;
  "login status") echo "Logged in using ChatGPT" >&2 ;;
  *) ${off} ;;
esac
`,
    ),
    'cursor-agent': program(
      at('cursor-agent'),
      `#!/bin/sh
case "$1" in
  --version) echo "2026.12.01-stand" ;;
  status) echo '{"isAuthenticated":true}' ;;
  *) ${off} ;;
esac
`,
    ),
    grok: program(
      at('grok'),
      `#!/bin/sh
case "$1" in
  --version) echo "grok 0.9.0" ;;
  whoami) echo "Not logged in" >&2; exit 1 ;;
  *) ${off} ;;
esac
`,
    ),
  };
  const lines = (name) =>
    existsSync(at(name))
      ? readFileSync(at(name), 'utf8').trim().split('\n')
      : [];
  return {
    cliPaths,
    tokens,
    newClaudeToken,
    typeGithubCode: () => writeFileSync(at('github-typed'), ''),
    askedGithub: () => lines('github-asked').length,
    glabConfig: () => readFileSync(glabConfig, 'utf8'),
    /** The tokens of servers GitLab still takes, by name. */
    gitlabTokens: () =>
      JSON.parse(
        readFileSync(join(at('glab-home'), 'gitlab.json'), 'utf8'),
      ).tokens.map(({ name }) => name),
    pages: () => lines('pages'),
    askedClaude: () => lines('claude-asked').length,
  };
}

/** Prints a page nobody opens, and waits for `~/<name>-approved`: a sign-in with no way back to it. */
const WAITING_CLI = (name, version, statusVerb, yes, no) => `#!/bin/sh
case "$1" in
  --version) echo "${version}" ;;
  ${statusVerb}) if [ -e ~/${name}-approved ]; then echo '${yes}'; else ${no}; fi ;;
  login) page="https://sign-in.example.test/${name}?challenge=stand"
    [ -z "$BROWSER" ] || "$BROWSER" "$page"
    echo "Open $page"
    while [ ! -e ~/${name}-approved ]; do sleep 1; done ;;
  *) echo "the stand's ${name} never answers" >&2; exit 1 ;;
esac
`;

/** A sign-in that is brought back to a port of its own, as the real one's is. */
const CLAUDE_LOGIN = `import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
const state = String(Math.random());
const server = createServer((req, res) => {
  const query = new URL(req.url, 'http://localhost').searchParams;
  const good = query.get('code') === 'stand-code' && query.get('state') === state;
  res.end('ok', () => {
    if (good) writeFileSync(homedir() + '/.stand-claude-own', '');
    process.exit(good ? 0 : 1);
  });
}).listen(0, 'localhost', () => {
  const back = 'http://localhost:' + server.address().port + '/callback';
  const page = 'https://sign-in.example.test/claude?' + new URLSearchParams({ redirect_uri: back, state });
  if (process.env.BROWSER) execFileSync(process.env.BROWSER, [page]);
  console.log('If the browser did not open, visit: ' + page);
});
`;

/**
 * The server's side: a `claude` that notes which token each turn starts with,
 * and a `curl` that has only the installers of the two agents not there yet.
 */
export async function playServer(there, modelOrigin) {
  const put = (path, text, mode = '755') =>
    there(
      `sudo tee '${path}' > /dev/null && sudo chmod ${mode} '${path}'`,
      text,
    );
  await put('/opt/stand/fake-glab.mjs', readFileSync(FAKE_GLAB, 'utf8'));
  await there('sudo ln -sf /opt/stand/fake-glab.mjs /usr/local/bin/glab');
  await put('/opt/stand/claude-login.mjs', CLAUDE_LOGIN, '644');
  await there('sudo mv /usr/local/bin/claude /usr/local/bin/claude-real');
  await put(
    '/usr/local/bin/claude',
    `#!/bin/bash
own=~/.stand-claude-own
case "$1 $2" in
  "auth login") exec node /opt/stand/claude-login.mjs ;;
  "auth status") if [ -e "$own" ]; then echo '{"loggedIn":true,"authMethod":"claude.ai"}'; exit 0; fi ;;
esac
case " $* " in *" -p "*|*" --print "*)
  if [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ]; then printf %s "$CLAUDE_CODE_OAUTH_TOKEN" | sha256sum | cut -d' ' -f1; else echo none; fi >> ~/claude-turns ;;
esac
[ ! -e "$own" ] || [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ] || export ANTHROPIC_AUTH_TOKEN=stand-own-sign-in
exec /usr/local/bin/claude-real "$@"
`,
  );
  await there('sudo mkdir -p /srv/installers');
  const installer = (name, stub) =>
    `mkdir -p ~/.local/bin\ncat > ~/.local/bin/${name} <<'STUB'\n${stub}STUB\nchmod 755 ~/.local/bin/${name}\necho installed ${name} >> ~/installs\n`;
  await put(
    '/srv/installers/cursor-agent',
    installer(
      'cursor-agent',
      WAITING_CLI(
        'cursor-agent',
        '2026.12.01-stand',
        'status',
        '{"isAuthenticated":true}',
        'echo \'{"isAuthenticated":false}\'',
      ),
    ),
    '644',
  );
  await put(
    '/srv/installers/grok',
    installer(
      'grok',
      WAITING_CLI(
        'grok',
        'grok 0.9.0',
        'whoami',
        '{"isAuthenticated":true}',
        'echo "Not logged in" >&2; exit 1',
      ),
    ),
    '644',
  );
  await put(
    '/usr/bin/curl',
    `#!/bin/bash
for arg; do case "$arg" in https://*) url="$arg" ;; esac; done
case "$url" in
  https://cursor.com/install) file=cursor-agent ;;
  https://x.ai/cli/*) file=grok ;;
  *) echo "curl: (6) the stand has no $url" >&2; exit 6 ;;
esac
[ ! -e ~/installers-down ] || { echo "curl: (7) Failed to connect" >&2; exit 7; }
exec cat "/srv/installers/$file"
`,
  );
  await there(
    `printf 'ANTHROPIC_BASE_URL=${modelOrigin}\\nCLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1\\n' >> ~/.config/geniro/server.env; sudo systemctl restart geniro`,
  );
}
