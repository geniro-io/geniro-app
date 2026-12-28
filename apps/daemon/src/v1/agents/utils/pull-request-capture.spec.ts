import { describe, expect, it } from 'vitest';

import {
  isPullRequestCreateCall,
  MAX_RUN_PULL_REQUESTS,
  mergePullRequests,
  pullRequestCreateCall,
  pullRequestNamingNeedles,
  readCreatedPullRequests,
  readDisplayedPullRequests,
  readPullRequestUrls,
  readRunPullRequests,
  textNamesPullRequest,
} from './pull-request-capture';

describe('readPullRequestUrls', () => {
  it('reads the URL gh prints on its own line', () => {
    expect(
      readPullRequestUrls('https://github.com/price-field-ai/platform/pull/87'),
    ).toEqual([
      {
        owner: 'price-field-ai',
        repo: 'platform',
        number: 87,
        url: 'https://github.com/price-field-ai/platform/pull/87',
      },
    ]);
  });

  it('finds it under the push output and the warning gh prints above it', () => {
    // The exact shape of a real result here: `git push` writes its remote block
    // and gh prefixes a warning, so the URL is neither the first line nor the
    // whole text.
    const result = [
      'remote: ',
      "remote: Create a pull request for 'fix/copy' on GitHub by visiting:        ",
      'remote:      https://github.com/price-field-ai/mobile-app/pull/new/fix/copy        ',
      'remote: ',
      'Warning: 2 uncommitted changes',
      'https://github.com/price-field-ai/mobile-app/pull/10',
    ].join('\n');
    expect(readPullRequestUrls(result).map((row) => row.number)).toEqual([10]);
  });

  it('does NOT read the push hint as a pull request', () => {
    // `…/pull/new/<branch>` is the "you could open one" link for a branch that
    // has none. Reading it as a pull request files a number that does not
    // exist under the thread, and it sits in the same text as the real URL.
    expect(
      readPullRequestUrls(
        'remote:      https://github.com/price-field-ai/ux-mockup/pull/new/feat/privacy',
      ),
    ).toEqual([]);
  });

  it('ignores a pull request on another host', () => {
    expect(
      readPullRequestUrls('https://git.example.com/acme/app/pull/3'),
    ).toEqual([]);
  });

  it('does NOT read a URL quoted inside a longer line', () => {
    // Measured on this app's own conversation: a sub-agent grepping an exported
    // transcript answered with the line below, and that thread's pull request
    // was filed under the thread that had only read about it. `gh pr create`
    // prints the URL on a line of its own; anything else is a quotation.
    expect(
      readPullRequestUrls(
        '87398:    "text": "# CI-762: draft PR is up — https://github.com/manifestlaw-labs/ManifestOS/pull/5639\\n\\n**PR #5639** is a draft"',
      ),
    ).toEqual([]);
    expect(
      readPullRequestUrls(
        'Opened https://github.com/acme/platform/pull/87 for review.',
      ),
    ).toEqual([]);
  });

  it('reads a URL that ENDS its line after a label, a key or a column', () => {
    // How an agent prints a `gh pr create` stdout it kept in a variable.
    const result = [
      'create rc=0 url=https://github.com/acme/platform/pull/87',
      'PR: https://github.com/acme/api/pull/12',
      'mobile-app  main  8c513837  https://github.com/acme/mobile-app/pull/14',
      '{ "url": "https://github.com/acme/platform/pull/87", "draft": true }',
    ].join('\n');
    expect(
      readPullRequestUrls(result).map((row) => `${row.repo}#${row.number}`),
    ).toEqual(['platform#87', 'api#12', 'mobile-app#14']);
    expect(readPullRequestUrls(result)[0]?.url).toBe(
      'https://github.com/acme/platform/pull/87',
    );
  });

  it('reads a URL that ends its line in parentheses of its own', () => {
    const result = [
      '(https://github.com/acme/platform/pull/87)',
      'Opened the draft (https://github.com/acme/api/pull/12)',
      'url=(https://gitlab.com/acme/web/-/merge_requests/4)',
    ].join('\n');
    expect(readPullRequestUrls(result).map((row) => row.url)).toEqual([
      'https://github.com/acme/platform/pull/87',
      'https://github.com/acme/api/pull/12',
      'https://gitlab.com/acme/web/-/merge_requests/4',
    ]);
  });

  it('drops a fragment that names no numbered anchor from the URL it keeps', () => {
    const result = [
      'https://github.com/acme/platform/pull/87#top',
      'PR: https://github.com/acme/api/pull/12#',
      '(https://github.com/acme/mobile-app/pull/14#partial-pull-merging)',
    ].join('\n');
    expect(readPullRequestUrls(result).map((row) => row.url)).toEqual([
      'https://github.com/acme/platform/pull/87',
      'https://github.com/acme/api/pull/12',
      'https://github.com/acme/mobile-app/pull/14',
    ]);
  });

  it('does NOT read the link of a comment or review, which names a pull request the call did not open', () => {
    const result = [
      'https://github.com/acme/web/pull/5#issuecomment-4211',
      'https://github.com/acme/web/pull/6#discussion_r17',
      'https://github.com/acme/web/pull/7#pullrequestreview-9',
      '(https://github.com/acme/web/pull/8#issuecomment-4212)',
      'https://gitlab.com/acme/web/-/merge_requests/9#note_3',
    ].join('\n');
    expect(readPullRequestUrls(result)).toEqual([]);
  });

  it('does NOT read a markdown link, a sentence in parentheses or a closing bracket alone', () => {
    const result = [
      'Depends on [#5](https://github.com/acme/web/pull/5)',
      '(see https://github.com/acme/web/pull/6)',
      'https://github.com/acme/web/pull/7)',
      '(https://github.com/acme/web/pull/8).',
      'x(https://github.com/acme/web/pull/9)',
    ].join('\n');
    expect(readPullRequestUrls(result)).toEqual([]);
  });

  it('does NOT read a URL glued to the word in front of it, or a grep -n hit', () => {
    expect(
      readPullRequestUrls('seehttps://github.com/acme/platform/pull/87'),
    ).toEqual([]);
    expect(
      readPullRequestUrls('12:https://github.com/acme/web/pull/5639'),
    ).toEqual([]);
  });

  it('tolerates the whitespace a terminal leaves around the line', () => {
    expect(
      readPullRequestUrls(
        '  https://github.com/acme/platform/pull/87 \r\n',
      ).map((row) => row.number),
    ).toEqual([87]);
  });
});

describe('isPullRequestCreateCall', () => {
  it('is true for the command that opens one', () => {
    expect(
      isPullRequestCreateCall({
        command: 'cd /repo && gh pr create --base main --title "x"',
      }),
    ).toBe(true);
  });

  it('is FALSE for a command that merely reads one', () => {
    // The whole point of the pairing: `gh pr view` puts a pull request URL in a
    // tool result too, and that pull request belongs to whoever opened it.
    expect(
      isPullRequestCreateCall({ command: 'gh pr view 5161 --json url' }),
    ).toBe(false);
  });

  it('reads the command whatever key the CLI wrapped it in', () => {
    // The two transports hand geniro different tool-input shapes, and this must
    // not become a per-CLI branch.
    expect(
      isPullRequestCreateCall({ args: ['sh', '-c', 'gh pr create'] }),
    ).toBe(true);
  });

  it('is false for input that cannot be serialized', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(isPullRequestCreateCall(cyclic)).toBe(false);
  });

  it('is FALSE for a command that searches for, echoes or writes about the words', () => {
    // The measured false positive: a sub-agent reading an exported transcript
    // grepped it for the command, and its output quoted the URL that
    // transcript's thread had opened.
    expect(
      isPullRequestCreateCall({
        command:
          'F="/Users/x/Downloads/export.md"; echo "=== pull/5639 / gh pr create"; grep -n \'gh pr create\\|pull/5639\\|--draft\' "$F" | head -40',
      }),
    ).toBe(false);
    expect(
      isPullRequestCreateCall({ command: "grep -c 'gh pr create' log" }),
    ).toBe(false);
    expect(
      isPullRequestCreateCall({
        file_path: '/tmp/analysis.md',
        content:
          'Draft-only was honoured: `gh pr create --draft` (L86758), URL L86779.\nRun gh pr create when the branch is pushed.',
      }),
    ).toBe(false);
    expect(isPullRequestCreateCall({ command: 'gh pr created --help' })).toBe(
      false,
    );
    // Words that lead up to a command are allowed in front of it; a command
    // that TAKES the marker as its arguments is not one of them.
    for (const command of [
      'echo -n gh pr create',
      'grep -rn gh pr create .',
      'mygh pr create --fill',
      'echo `gh pr create` in backticks',
      'Step 2 gh pr create',
      "grep -n 'pull/5639\\|gh pr create' notes.md",
      'grep -nE "gh pr view|gh pr create" log.txt',
      "grep -nE 'gh pr view|gh pr create|gh pr merge' log.txt",
      "grep -E '(gh pr create)' t.jsonl",
      'How do we compose PR bodies today (gh pr create), and where?',
    ]) {
      expect(isPullRequestCreateCall({ command }), command).toBe(false);
    }
  });

  it('is true behind the words that only lead up to a command', () => {
    // REVIEWED: every one of these returned false under the first cut of the
    // command-position rule, while the substring rule before it caught them —
    // a loop over repositories would open real pull requests no chip showed.
    for (const command of [
      'GH_REPO=o/r gh pr create --fill',
      'git push && GH_PAGER= gh pr create --fill',
      'if git push; then gh pr create --fill; fi',
      'for r in a b; do gh pr create --repo "$r" --fill; done',
      'URL=`gh pr create --fill`',
      'time gh pr create --fill',
      'env GH_REPO=o/r gh pr create --fill',
      'timeout 60 gh pr create --fill',
      'nohup gh pr create --fill',
      '/opt/homebrew/bin/gh pr create --fill',
      'cd /repo && /usr/local/bin/gh pr create --fill',
      'echo x | xargs -I{} gh pr create --title {}',
      'bash -lc "GH_REPO=o/r gh pr create --fill"',
      '! gh pr create --fill',
    ]) {
      expect(isPullRequestCreateCall({ command }), command).toBe(true);
    }
  });

  it('is true wherever a shell would execute the words', () => {
    for (const command of [
      'gh pr create --fill',
      'git push -u origin fix/x && gh pr create --fill',
      'git push; gh pr create --draft',
      'URL=$(gh pr create --fill) && echo "$URL"',
      'bash -lc "cd /repo && gh pr create --fill"',
      'sh -c "gh pr create --fill"',
      '/bin/zsh -lc \'gh pr create --title "x"\'',
      'zsh -c "source ~/.zshrc" -- gh pr create --fill',
      'cd /repo\ngh pr create --fill',
    ]) {
      expect(isPullRequestCreateCall({ command }), command).toBe(true);
    }
  });
});

describe('mergePullRequests', () => {
  const pr = (number: number, seq: number, repo = 'platform') => ({
    owner: 'price-field-ai',
    repo,
    number,
    url: `https://github.com/price-field-ai/${repo}/pull/${number}`,
    seq,
  });

  it('keeps the EARLIEST sighting of the same pull request', () => {
    // A later `gh pr view` of the thread's own pull request must not move it to
    // the end of the list, which is ordered by when the thread opened them.
    const merged = mergePullRequests([pr(87, 10)], [pr(87, 900)]);
    expect(merged).toEqual([pr(87, 10)]);
  });

  it('tells the same number in two repositories apart', () => {
    // One thread routinely spans repositories, and `#3` means a different pull
    // request in each of them.
    const merged = mergePullRequests(
      [],
      [pr(3, 2, 'ux-mockup'), pr(3, 1, 'mobile-app')],
    );
    expect(merged.map((row) => row.repo)).toEqual(['mobile-app', 'ux-mockup']);
  });

  it('caps the list, keeping the oldest', () => {
    const many = Array.from({ length: MAX_RUN_PULL_REQUESTS + 5 }, (_, i) =>
      pr(i + 1, i),
    );
    const merged = mergePullRequests([], many);
    expect(merged).toHaveLength(MAX_RUN_PULL_REQUESTS);
    expect(merged[0]?.number).toBe(1);
  });
});

describe('readDisplayedPullRequests', () => {
  it('shows every opened pull request however many touched ones sort ahead of it', () => {
    const pr = (number: number, seq: number) => ({
      owner: 'acme',
      repo: 'platform',
      number,
      url: `https://github.com/acme/platform/pull/${number}`,
      seq,
    });
    const touched = Array.from({ length: MAX_RUN_PULL_REQUESTS }, (_, i) =>
      pr(1000 + i, i),
    );

    const shown = readDisplayedPullRequests(
      JSON.stringify([pr(87, MAX_RUN_PULL_REQUESTS)]),
      JSON.stringify(touched),
      new Map(),
    );

    expect(shown).toHaveLength(MAX_RUN_PULL_REQUESTS + 1);
    expect(shown.at(-1)?.number).toBe(87);
  });

  it('marks which ones the run opened, also when its CLI recorded that one earlier', () => {
    const pr = (number: number, seq: number) => ({
      owner: 'acme',
      repo: 'platform',
      number,
      url: `https://github.com/acme/platform/pull/${number}`,
      seq,
    });

    const shown = readDisplayedPullRequests(
      JSON.stringify([pr(87, 5)]),
      JSON.stringify([pr(87, 2), pr(7207, 9)]),
      new Map(),
    );

    expect(
      shown.map((row) => ({ number: row.number, opened: row.opened })),
    ).toEqual([
      { number: 87, opened: true },
      { number: 7207, opened: false },
    ]);
  });

  it("attaches each pull request's recorded outcome by identity and null to the rest", () => {
    const pr = (repo: string, number: number, seq: number) => ({
      owner: 'acme',
      repo,
      number,
      url: `https://github.com/acme/${repo}/pull/${number}`,
      seq,
    });
    const outcome = {
      seq: 40,
      draft: false,
      reviewRounds: 2,
      acceptance: 'accepted' as const,
      questionsAsked: 3,
    };

    const shown = readDisplayedPullRequests(
      JSON.stringify([pr('platform', 87, 5), pr('mobile', 87, 6)]),
      null,
      new Map([['acme/platform#87', outcome]]),
    );

    expect(shown.map((row) => [row.repo, row.outcome])).toEqual([
      ['platform', outcome],
      ['mobile', null],
    ]);
  });
});

describe('readRunPullRequests', () => {
  it('reads back what was stored', () => {
    const rows = [
      {
        owner: 'a',
        repo: 'b',
        number: 1,
        url: 'https://github.com/a/b/pull/1',
        seq: 4,
      },
    ];
    expect(readRunPullRequests(JSON.stringify(rows))).toEqual(rows);
  });

  it('answers empty for a row that is not JSON, rather than throwing', () => {
    // This runs inside the chat-list projection: a throw here costs the whole
    // list, and the value is one thread's pull-request row.
    expect(readRunPullRequests('{ truncated')).toEqual([]);
  });

  it('drops an entry missing a field and keeps the rest', () => {
    const raw = JSON.stringify([
      { owner: 'a', repo: 'b', number: 1, url: 'u', seq: 0 },
      { owner: 'a', repo: 'b', url: 'u', seq: 1 },
    ]);
    expect(readRunPullRequests(raw).map((row) => row.number)).toEqual([1]);
  });
});

describe('textNamesPullRequest', () => {
  const pr = { owner: 'manifestlaw-labs', repo: 'ManifestOS', number: 7207 };
  // Rows reach the check as their stored JSON, so every case is JSON text.
  const row = (text: string) => JSON.stringify({ text });

  it('finds the pull request by its URL, whatever case GitHub names the repository in', () => {
    expect(
      textNamesPullRequest(
        row(
          'Review https://github.com/Manifestlaw-Labs/manifestos/pull/7207 please',
        ),
        pr,
      ),
    ).toBe(true);
  });

  it('does not take a longer number, or the same number in another repository, for it', () => {
    expect(
      textNamesPullRequest(
        row('https://github.com/manifestlaw-labs/ManifestOS/pull/72071'),
        pr,
      ),
    ).toBe(false);
    expect(
      textNamesPullRequest(row('https://github.com/acme/web/pull/7207'), pr),
    ).toBe(false);
  });

  it('finds a gh pr command naming its number, behind options or a hash', () => {
    for (const command of [
      'gh pr view 7207 --json url',
      'gh pr comment 7207 --body "done"',
      'gh pr view --repo manifestlaw-labs/ManifestOS 7207',
      'cd wt && gh pr checkout #7207',
      'gh pr comment "7207" --body "done"',
      "gh pr view '#7207' --json url",
      'S=$(gh pr view 7207)',
      'S=`gh pr view 7207`',
      'Use gh pr checkout 7207.',
    ]) {
      expect(textNamesPullRequest(row(command), pr)).toBe(true);
    }
  });

  it('finds the API path of the pull request, and keeps a dot in the repository literal', () => {
    expect(
      textNamesPullRequest(
        row('gh api repos/manifestlaw-labs/ManifestOS/pulls/7207/comments'),
        pr,
      ),
    ).toBe(true);
    const dotted = { owner: 'acme', repo: 'web.app', number: 5 };
    expect(
      textNamesPullRequest(
        row('https://github.com/acme/web.app/pull/5'),
        dotted,
      ),
    ).toBe(true);
    expect(
      textNamesPullRequest(
        row('https://github.com/acme/webXapp/pull/5'),
        dotted,
      ),
    ).toBe(false);
  });

  it('answers repeated gh pr text in linear time', () => {
    const PARTS = 16;
    const MEASURED_MS = 50;
    const flood = (times: number): string =>
      row(`${'gh pr x '.repeat(times)} 72071`);
    const part = flood(300);
    const whole = flood(300 * PARTS);
    // A thread's CPU clock ticks in whole milliseconds on Linux, so a read is
    // repeated until the clock has moved far enough past its step to tell it.
    const meanCpuMs = (read: () => boolean): number => {
      const started = process.threadCpuUsage();
      let reads = 0;
      let named = false;
      let spent: number;
      do {
        named = read() || named;
        reads += 1;
        const { user, system } = process.threadCpuUsage(started);
        spent = (user + system) / 1000;
      } while (spent < MEASURED_MS);
      expect(named).toBe(false);
      return spent / reads;
    };
    const inParts: number[] = [];
    const atOnce: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      inParts.push(
        meanCpuMs(() => {
          let named = false;
          for (let read = 0; read < PARTS; read += 1) {
            named = textNamesPullRequest(part, pr) || named;
          }
          return named;
        }),
      );
      atOnce.push(meanCpuMs(() => textNamesPullRequest(whole, pr)));
    }
    // The same text in one piece costs what it costs in parts when the read is
    // linear, and PARTS times as much when it is quadratic, on any machine.
    expect(Math.min(...atOnce)).toBeLessThan(4 * Math.min(...inParts));
  }, 30_000);

  it('never accepts text the database prefilter would not return', () => {
    const needles = pullRequestNamingNeedles(pr);
    for (const text of [
      'Review https://github.com/Manifestlaw-Labs/manifestos/pull/7207 please',
      'gh api repos/manifestlaw-labs/ManifestOS/pulls/7207/comments',
      'gh pr comment "7207" --body "done"',
      "gh pr view '#7207' --json url",
    ]) {
      const payload = row(text);
      expect(textNamesPullRequest(payload, pr)).toBe(true);
      expect(payload.includes(needles.number)).toBe(true);
      expect(
        payload.toLowerCase().includes(needles.repoPath) ||
          payload.includes(needles.command),
      ).toBe(true);
    }
  });

  it('does not read a number on another line, a longer number, or prose as a command naming it', () => {
    for (const text of [
      'gh pr view --json url\necho 7207',
      'gh pr view 17207',
      'gh pr view 72071',
      'PR #7207 is merged',
      'git -C "$WT" push origin assets/pr-7207',
      'gh pr create --title "Fix" --body "Follow-up to #7207"',
      'gh pr create --title "Fix" --body "Follow-up\n\nto #7207"',
      'gh pr create --title "A & B; see #7207" --fill',
      'gh pr create --body="Follow-up to #7207"',
      "gh pr comment 99 --body 'one; then #7207'",
    ]) {
      expect(textNamesPullRequest(row(text), pr)).toBe(false);
    }
    // Another field of the same tool input is not the command's text.
    expect(
      textNamesPullRequest(
        JSON.stringify({
          input: {
            command: 'gh pr view --json url',
            description: 'Check PR 7207 status',
          },
        }),
        pr,
      ),
    ).toBe(false);
  });
});

describe('GitLab merge requests', () => {
  const mr = 'https://git.acme.dev/acme/platform/web/-/merge_requests/42';

  it('reads a merge request URL on any host, keeping its full path', () => {
    expect(readPullRequestUrls(` ${mr}`)).toEqual([
      {
        owner: 'acme/platform',
        repo: 'web',
        number: 42,
        url: mr,
        kind: 'gitlab',
        host: 'git.acme.dev',
        path: 'acme/platform/web',
      },
    ]);
  });

  it('marks glab mr create and a git push asking for a merge request as create calls', () => {
    expect(
      pullRequestCreateCall({ command: 'glab mr create --fill --yes' }),
    ).toEqual({
      github: false,
      gitlab: true,
      gitlabPush: false,
    });
    expect(
      pullRequestCreateCall({
        command: 'git push -u origin feat/x -o merge_request.create',
      }),
    ).toEqual({ github: false, gitlab: false, gitlabPush: true });
    expect(
      pullRequestCreateCall({
        command:
          'cd web && git -C ../web push --push-option=merge_request.create',
      })?.gitlabPush,
    ).toBe(true);
    expect(
      isPullRequestCreateCall({ command: 'git push -u origin feat/x' }),
    ).toBe(false);
    expect(isPullRequestCreateCall({ command: 'glab mr view 42' })).toBe(false);
    expect(
      isPullRequestCreateCall({ command: "grep -n 'glab mr create' notes.md" }),
    ).toBe(false);
  });

  it('takes what glab mr create printed', () => {
    const output = [
      'Creating merge request for feat/x into main in acme/platform/web',
      '',
      '!42 Fix the badge (feat/x)',
      ` ${mr}`,
    ].join('\n');
    expect(
      readCreatedPullRequests(output, {
        github: false,
        gitlab: true,
        gitlabPush: false,
      }).map((row) => row.url),
    ).toEqual([mr]);
  });

  it('takes the URL under GitLab push notice and never the push hint', () => {
    const output = [
      'remote:',
      'remote: To create a merge request for feat/y, visit:',
      'remote:   https://git.acme.dev/acme/platform/web/-/merge_requests/new?merge_request%5Bsource_branch%5D=feat%2Fy',
      'remote:',
      'remote: View merge request for feat/x:',
      `remote:   ${mr}`,
      'remote:',
      'To git.acme.dev:acme/platform/web.git',
    ].join('\n');
    const push = { github: false, gitlab: false, gitlabPush: true };
    expect(
      readCreatedPullRequests(output, push).map((row) => row.number),
    ).toEqual([42]);
    const elsewhere = ['remote: some other line', `remote:   ${mr}`].join('\n');
    expect(readCreatedPullRequests(elsewhere, push)).toEqual([]);
  });

  it('keeps hosts apart: a GitHub URL needs gh pr create, a GitLab one glab mr create', () => {
    const output = `https://github.com/acme/web/pull/87\n${mr}`;
    expect(
      readCreatedPullRequests(output, {
        github: true,
        gitlab: false,
        gitlabPush: false,
      }).map((row) => row.number),
    ).toEqual([87]);
    expect(
      readCreatedPullRequests(output, {
        github: false,
        gitlab: true,
        gitlabPush: false,
      }).map((row) => row.number),
    ).toEqual([42]);
  });

  it('leaves a merge request quoted mid-line alone', () => {
    expect(readPullRequestUrls(`Opened ${mr} for review.`)).toEqual([]);
  });

  it('names a merge request by its address or a glab mr command, never a GitHub one', () => {
    const ref = {
      owner: 'acme/platform',
      repo: 'web',
      number: 42,
      url: mr,
      kind: 'gitlab' as const,
      host: 'git.acme.dev',
      path: 'acme/platform/web',
    };
    expect(textNamesPullRequest(JSON.stringify({ text: mr }), ref)).toBe(true);
    expect(
      textNamesPullRequest(
        JSON.stringify({ command: 'glab mr view !42 --web' }),
        ref,
      ),
    ).toBe(true);
    expect(
      textNamesPullRequest(
        JSON.stringify({ command: 'glab mr view 420' }),
        ref,
      ),
    ).toBe(false);
    expect(
      textNamesPullRequest(JSON.stringify({ command: 'gh pr view 42' }), ref),
    ).toBe(false);
    expect(pullRequestNamingNeedles(ref)).toEqual({
      number: '42',
      repoPath: 'acme/platform/web/-/merge_requests',
      command: 'glab mr ',
    });
  });

  it('reads a stored GitHub row unchanged and keeps a stored merge request whole', () => {
    const github = {
      owner: 'acme',
      repo: 'web',
      number: 87,
      url: 'https://github.com/acme/web/pull/87',
      seq: 3,
    };
    const gitlab = {
      owner: 'acme/platform',
      repo: 'web',
      number: 42,
      url: mr,
      seq: 9,
      kind: 'gitlab',
      host: 'git.acme.dev',
      path: 'acme/platform/web',
    };
    const raw = JSON.stringify([github, gitlab]);
    expect(readRunPullRequests(raw)).toEqual([github, gitlab]);
    expect(JSON.stringify(readRunPullRequests(JSON.stringify([github])))).toBe(
      JSON.stringify([github]),
    );
  });
});
