import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';

import { startFakeTracker } from '../fake-tracker.mjs';

let tracker;
let urls;
before(async () => {
  tracker = await startFakeTracker();
  urls = JSON.parse(tracker.env);
});
after(() => tracker.close());

const command = async (name, ...args) => {
  const answer = await fetch(`http://127.0.0.1:${tracker.port}/command`, {
    method: 'POST',
    body: JSON.stringify({ name, args }),
  });
  return answer.json();
};

async function signIn() {
  const verifier = 'v'.repeat(43);
  const authorize = new URL(`http://127.0.0.1:${tracker.port}/authorize`);
  authorize.search = new URLSearchParams({
    redirect_uri: 'http://127.0.0.1:1/callback',
    state: 's',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
  const consent = await fetch(authorize, { redirect: 'manual' });
  const back = new URL(consent.headers.get('location'));
  assert.equal(back.searchParams.get('state'), 's');
  const issued = await fetch(`http://127.0.0.1:${tracker.port}/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: back.searchParams.get('code'),
      code_verifier: verifier,
    }),
  });
  return (await issued.json()).access_token;
}

const call = (url, token, name, args = {}) =>
  fetch(url, {
    method: 'POST',
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });

test('answers a tool only to a sign-in, ends it on revoke, and logs what was called', async () => {
  assert.equal((await call(urls.jira, null, 'getJiraIssue')).status, 401);
  assert.deepEqual(await command('log'), []);

  const token = await signIn();
  await command('rename', 'SHOP-88', 'Coupons are trimmed');
  const { result } = await (
    await call(urls.jira, token, 'getJiraIssue', { issueIdOrKey: 'SHOP-88' })
  ).json();
  assert.equal(
    result.structuredContent.data.fields.summary,
    'Coupons are trimmed',
  );
  assert.deepEqual(
    (await command('log')).map(({ tool }) => tool),
    ['getJiraIssue'],
  );

  await command('omit', 'jira', 'priority');
  const bare = await (
    await call(urls.jira, token, 'getJiraIssue', { issueIdOrKey: 'SHOP-88' })
  ).json();
  assert.equal('priority' in bare.result.structuredContent.data.fields, false);
  await command('fail', 'getJiraIssue');
  const failed = await (
    await call(urls.jira, token, 'getJiraIssue', { issueIdOrKey: 'SHOP-88' })
  ).json();
  assert.equal(failed.result.isError, true);

  await command('revoke');
  assert.equal((await call(urls.jira, token, 'getJiraIssue')).status, 401);
});
