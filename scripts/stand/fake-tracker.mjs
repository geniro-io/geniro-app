#!/usr/bin/env node
/**
 * An invented Linear and Jira on 127.0.0.1 for a stand: two MCP endpoints, a
 * sign-in that consents at once, and commands that change their issues.
 *
 *   node scripts/stand/fake-tracker.mjs start [--many]
 *   node scripts/stand/fake-tracker.mjs <command> --port <port> [args]
 */
import { randomBytes, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const USAGE = `usage: node scripts/stand/fake-tracker.mjs start [--many]
         prints {"port","pid","env"}; boot the stand with GENIRO_STAND_TRACKERS=<env>
       node scripts/stand/fake-tracker.mjs <command> --port <port> [args]
         rename <key> <title>      change an issue's title
         text <key> <markdown>     change its description
         status <key> <name>       change its status
         trash <key>               delete it; trash <key> again brings it back
         silence <name|off>        answer no call of that tracker (linear, jira) or tool
         fail <tool|off>           answer every call of that tool with an error
         omit <linear|jira> <f,…>  leave these fields out of every answer; none brings them back
         revoke                    end every sign-in given so far
         log                       every tool call so far, one JSON object a line`;

const LINEAR_KINDS = {
  Backlog: 'backlog',
  Todo: 'unstarted',
  'In Progress': 'started',
  'In Review': 'started',
  Done: 'completed',
};
const JIRA_KINDS = { 'To Do': 'new', 'In Progress': 'indeterminate', Done: 'done' };

/** The day `days` from now, as a due date. */
const inDays = (days) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const LINEAR = [
  ['ENG-142', 'Checkout loses the cart after sign-in', 'Todo', 'High', ['Bug', 'checkout']],
  ['ENG-147', 'Show the delivery date in the cart', 'Backlog', 'Medium', ['Feature', 'delivery']],
  ['ENG-151', 'Refund email goes out twice', 'In Progress', 'Urgent', ['Bug', 'payments'], { due: 0 }],
  ['ENG-168', 'Catalogue filters reset after a page reload', 'In Progress', 'High', ['Bug', 'catalogue']],
  ['ENG-155', 'Keep the chosen delivery slot for 15 minutes', 'Todo', 'High', ['Feature', 'delivery', 'checkout'], { due: 8 }],
  [
    'ENG-160',
    'Remember the last used address when the shopper opened the payment step in a second tab, came back to the first one and changed the country before paying',
    'Todo',
    'Medium',
    ['Improvement', 'checkout'],
  ],
  ['ENG-172', 'Coupon field ignores spaces around the code', 'Todo', 'Medium', ['Bug', 'checkout'], { due: -3 }],
  ['ENG-174', 'Gift card balance on the receipt', 'Todo', 'No priority', ['Feature'], { text: '' }],
  ['ENG-139', 'Export orders to CSV', 'Backlog', 'Medium', ['Feature', 'admin']],
  ['ENG-128', 'Drop the old address form', 'Backlog', 'Low', ['cleanup']],
  ['ENG-117', 'Two-line product names on the packing slip', 'Backlog', 'Low', ['Improvement', 'invoices']],
  ['ENG-181', 'Cart total jumps when a coupon is removed', 'In Progress', 'High', ['Bug', 'checkout']],
  ['ENG-176', 'Share a cart by link', 'Todo', 'Medium', ['Feature', 'growth']],
  ['ENG-163', 'Saved cart loses its notes', 'Todo', 'Low', ['Bug']],
  ['ENG-131', 'Empty state for saved carts', 'Backlog', 'Medium', []],
  ['ENG-119', 'Rounding of the discount', 'Todo', 'Medium', ['Bug']],
  ['ENG-120', 'Gift card balance on the receipt', 'Todo', 'Medium', []],
  ['ENG-121', 'Slow search on the catalogue page', 'In Progress', 'High', ['Improvement']],
  ['ENG-122', 'Drop the old coupon field', 'Todo', 'Low', []],
  ['ENG-125', 'Show the delivery date on the order page', 'Todo', 'Medium', []],
  ['ENG-124', 'Two-line product names on the invoice', 'Done', 'Medium', []],
  ['PLATFORMINFRA-10482', 'Move the image proxy to the new region', 'In Review', 'High', []],
];
const JIRA = [
  ['SHOP-88', 'Coupon field ignores spaces', 'To Do', 'High', 'Bug', { labels: ['checkout'], due: 5 }],
  ['SHOP-91', 'Gift card balance on the receipt', 'To Do', 'Medium', 'Story'],
  ['SHOP-73', 'Slow search on the catalogue page', 'In Progress', 'Low', 'Task'],
];
/** Issues of somebody else, which only a search finds. */
const OTHERS = new Set(['ENG-120', 'ENG-121', 'ENG-122', 'ENG-125', 'ENG-163', 'ENG-176', 'ENG-181', 'PLATFORMINFRA-10482']);

/** The id a seeded card holds for an issue; twin of `linkedIssueId` in `stand-linked-tasks.ts`. */
export function linearIdOf(key) {
  return `00000000-0000-4000-8000-${key.split('-').at(-1).padStart(12, '0')}`;
}

function textOf(key) {
  return key === 'ENG-151'
    ? 'A shopper who gets a refund receives the confirmation email twice, a few seconds apart.\n\n**Steps**\n\n1. Open a paid order and press **Refund**\n2. Confirm the full amount\n3. Look at the shopper’s inbox\n\n**Expected:** one email for each refund.\n\nThe second one comes from the retry in `mailer`: it does not check that the first send went through. Seen 14 times since Monday’s release.\n\n- Orders paid by card only\n- Partial refunds are fine\n\n![The two emails](https://uploads.example.com/two-emails.png)'
    : `**What happens.** The shopper reaches the payment step and ${key} shows up.\n\n1. Add two products to the cart\n2. Sign in on the payment step\n3. Look at the cart\n\nExpected: the cart is kept.`;
}

function minutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function issuesOf(many) {
  const linear = [
    ...LINEAR,
    ...Array.from({ length: many ? 55 : 0 }, (_, n) => [
      `ENG-${300 + n}`,
      `Check the copy of screen ${n + 1}`,
      'Todo',
      'Low',
      [],
    ]),
  ].map(([key, title, status, priority, labels, more = {}], n) => ({
    tracker: 'linear',
    id: linearIdOf(key),
    key,
    title,
    text: more.text ?? textOf(key),
    dueDate: more.due === undefined ? null : inDays(more.due),
    status,
    priority,
    labels,
    updatedAt: minutesAgo(n * 37 + 5),
    trashed: key === 'ENG-122',
  }));
  const jira = JIRA.map(([key, title, status, priority, type, more = {}], n) => ({
    tracker: 'jira',
    id: String(10_000 + Number(key.split('-')[1])),
    key,
    title,
    text: textOf(key),
    project: 'Acme shop',
    assignee: more.assignee ?? 'Sam Doe',
    labels: more.labels ?? [],
    dueDate: more.due === undefined ? null : inDays(more.due),
    status,
    priority,
    type,
    updatedAt: minutesAgo(n * 90 + 20),
    trashed: false,
  }));
  return [...linear, ...jira];
}

const linearUrl = (issue) => `https://linear.app/acme/issue/${issue.key}`;

function linearIssue(issue) {
  return {
    id: issue.id,
    identifier: issue.key,
    title: issue.title,
    status: issue.status,
    statusType: LINEAR_KINDS[issue.status] ?? 'started',
    url: linearUrl(issue),
    updatedAt: issue.updatedAt,
  };
}

function jiraIssue(issue) {
  return {
    id: issue.id,
    key: issue.key,
    fields: {
      summary: issue.title,
      description: issue.text,
      status: {
        name: issue.status,
        statusCategory: { key: JIRA_KINDS[issue.status] ?? 'indeterminate' },
      },
      priority: { name: issue.priority },
      issuetype: { name: issue.type },
      duedate: issue.dueDate,
      labels: issue.labels,
      project: { name: issue.project },
      assignee: { displayName: issue.assignee },
      updated: issue.updatedAt,
    },
  };
}

const CLOUD_ID = 'acme-cloud';
const tool = (properties, required) => ({
  type: 'object',
  properties: Object.fromEntries(properties.map((name) => [name, {}])),
  required,
});

/** `fields` without the ones `omit` took out of this tracker's answers. */
const without = (fields, omitted) =>
  Object.fromEntries(
    Object.entries(fields).filter(([name]) => !omitted.has(name)),
  );

function toolsOf(issues, omitted) {
  const jiraShown = (issue, fields) => {
    const whole = jiraIssue(issue);
    return {
      ...whole,
      fields: Object.fromEntries(
        Object.entries(without(whole.fields, omitted.jira)).filter(
          ([name]) => fields === undefined || fields.includes(name),
        ),
      ),
    };
  };
  const live = (tracker) =>
    issues.filter((issue) => issue.tracker === tracker && !issue.trashed);
  return {
    linear: {
      ListIssues: {
        inputSchema: tool(
          ['view', 'filter', 'limit', 'orderBy', 'archiveMode', 'select'],
          ['view'],
        ),
        answer: ({ filter, limit = 25 }) => {
          const words = filter?.title?.$contains?.toLowerCase();
          const found = live('linear')
            .map((issue) => ({ issue, shown: linearIssue(issue) }))
            .filter(({ issue, shown }) =>
              words === undefined
                ? !OTHERS.has(issue.key) &&
                  filter.statusType.$is.includes(shown.statusType)
                : issue.title.toLowerCase().includes(words) &&
                  filter.statusType.$is.includes(shown.statusType),
            )
            .map(({ shown }) => shown)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          return {
            page: { hasMore: found.length > limit },
            issues: found.slice(0, limit),
          };
        },
      },
      RetrieveEntities: {
        inputSchema: tool(['entities', 'selectByType'], ['entities']),
        answer: ({ entities, selectByType }) => ({
          entities: entities.flatMap(({ id }) =>
            issues
              .filter(
                (issue) =>
                  issue.tracker === 'linear' &&
                  (issue.id === id ||
                    issue.key === id.toUpperCase() ||
                    id.startsWith(linearUrl(issue))),
              )
              .map((issue) => {
                const whole = without(
                  {
                    ...linearIssue(issue),
                    description: issue.text,
                    priority: issue.priority,
                    dueDate: issue.dueDate,
                    labels: issue.labels,
                    trashed: issue.trashed,
                  },
                  omitted.linear,
                );
                const asked = selectByType?.Issue;
                return {
                  entityName: 'Issue',
                  id: issue.id,
                  ...Object.fromEntries(
                    Object.entries(whole).filter(
                      ([name]) => asked === undefined || name in asked,
                    ),
                  ),
                };
              }),
          ),
        }),
      },
      SaveIssue: { writes: true, inputSchema: tool(['id'], []), answer: () => ({}) },
    },
    jira: {
      getAccessibleAtlassianResources: {
        inputSchema: tool([], []),
        answer: () => [
          { id: CLOUD_ID, name: 'acme', url: 'https://acme.atlassian.net' },
        ],
      },
      searchJiraIssuesUsingJql: {
        inputSchema: tool(
          ['cloudId', 'jql', 'maxResults', 'fields', 'nextPageToken'],
          ['cloudId', 'jql'],
        ),
        answer: ({ jql, fields }) => {
          const words = /summary ~ "([^"]*)"/.exec(jql)?.[1] ?? '';
          const nodes = live('jira')
            .filter((issue) => issue.title.toLowerCase().includes(words))
            .map((issue) => jiraShown(issue, fields));
          return {
            issues: {
              nodes,
              remainingCount: 0,
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          };
        },
      },
      getJiraIssue: {
        inputSchema: tool(
          ['cloudId', 'issueIdOrKey', 'fields', 'responseContentFormat'],
          ['cloudId', 'issueIdOrKey'],
        ),
        answer: ({ issueIdOrKey, fields }) => {
          const issue = live('jira').find(
            ({ id, key }) => id === issueIdOrKey || key === issueIdOrKey,
          );
          if (issue === undefined) {
            throw new Error(
              'Issue does not exist or you do not have permission to see it.',
            );
          }
          return {
            data: { appliedContentFormat: 'markdown', ...jiraShown(issue, fields) },
          };
        },
      },
    },
  };
}

async function bodyOf(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Starts it on a free port; `log()` and `command()` are what the CLI's commands reach over HTTP. */
export async function startFakeTracker({ many = false } = {}) {
  const issues = issuesOf(many);
  const omitted = { linear: new Set(), jira: new Set() };
  const tools = toolsOf(issues, omitted);
  const calls = [];
  const grants = new Map();
  let tokens = new Set();
  let silent = 'off';
  let failing = 'off';
  let base = '';

  const json = (response, status, value, headers = {}) =>
    response
      .writeHead(status, { 'content-type': 'application/json', ...headers })
      .end(JSON.stringify(value));

  const command = (name, args) => {
    const issue = issues.find(({ key }) => key === args[0]);
    const change = (fields) => {
      if (issue === undefined) {
        throw new Error(`no issue ${args[0]}`);
      }
      Object.assign(issue, fields, { updatedAt: new Date().toISOString() });
      return { key: issue.key, title: issue.title, trashed: issue.trashed };
    };
    switch (name) {
      case 'rename':
        return change({ title: args[1] });
      case 'text':
        return change({ text: args[1] });
      case 'status':
        return change({ status: args[1] });
      case 'trash':
        return change({ trashed: issue?.trashed !== true });
      case 'silence':
        silent = args[0] ?? 'off';
        return { silent };
      case 'fail':
        failing = args[0] ?? 'off';
        return { failing };
      case 'omit': {
        const [tracker, fields = 'none'] = args;
        if (omitted[tracker] === undefined) {
          throw new Error(`no tracker ${tracker}`);
        }
        omitted[tracker].clear();
        if (fields !== 'none') {
          fields.split(',').forEach((name) => omitted[tracker].add(name));
        }
        return { [tracker]: [...omitted[tracker]] };
      }
      case 'revoke':
        tokens = new Set();
        return { revoked: true };
      case 'log':
        return calls;
      default:
        throw new Error(`unknown command ${name}`);
    }
  };

  const rpc = async (tracker, message, response) => {
    const reply = (result) =>
      json(response, 200, { jsonrpc: '2.0', id: message.id, result });
    switch (message.method) {
      case 'initialize':
        return reply({
          protocolVersion: message.params.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: `fake-${tracker}`, version: '1.0.0' },
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({
          tools: Object.entries(tools[tracker]).map(
            ([name, { inputSchema, writes }]) => ({
              name,
              description: `${name} of a tracker that does not exist`,
              inputSchema,
              annotations: { readOnlyHint: writes !== true },
            }),
          ),
        });
      case 'tools/call': {
        const { name, arguments: args = {} } = message.params;
        calls.push({ at: new Date().toISOString(), tracker, tool: name, args });
        if (silent === tracker || silent === name) {
          return undefined;
        }
        try {
          if (failing === name) {
            throw new Error('internal error');
          }
          const data = tools[tracker][name].answer(args);
          return reply({
            content: [{ type: 'text', text: JSON.stringify(data) }],
            ...(Array.isArray(data) ? {} : { structuredContent: data }),
          });
        } catch (error) {
          return reply({
            content: [{ type: 'text', text: error.message }],
            isError: true,
          });
        }
      }
      default:
        return message.id === undefined
          ? response.writeHead(202).end()
          : json(response, 200, {
              jsonrpc: '2.0',
              id: message.id,
              error: { code: -32601, message: 'Method not found' },
            });
    }
  };

  const oauth = async (request, url, response) => {
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      const path = url.pathname.replace(
        '/.well-known/oauth-protected-resource',
        '',
      );
      return json(response, 200, {
        resource: `${base}${path}`,
        authorization_servers: [base],
      });
    }
    switch (url.pathname) {
      case '/.well-known/oauth-authorization-server':
        return json(response, 200, {
          issuer: base,
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          registration_endpoint: `${base}/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none'],
        });
      case '/register': {
        const { redirect_uris: uris } = JSON.parse(await bodyOf(request));
        return json(response, 201, {
          client_id: `fake-${randomBytes(6).toString('hex')}`,
          redirect_uris: uris,
          token_endpoint_auth_method: 'none',
        });
      }
      case '/authorize': {
        const code = randomBytes(12).toString('hex');
        grants.set(code, url.searchParams.get('code_challenge'));
        const back = new URL(url.searchParams.get('redirect_uri'));
        back.searchParams.set('code', code);
        back.searchParams.set('state', url.searchParams.get('state') ?? '');
        return response.writeHead(302, { location: back.toString() }).end();
      }
      case '/token': {
        const form = new URLSearchParams(await bodyOf(request));
        const challenge = createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest('base64url');
        const code = form.get('code') ?? '';
        const good =
          form.get('grant_type') === 'authorization_code' &&
          grants.get(code) === challenge;
        grants.delete(code);
        if (!good) {
          return json(response, 400, { error: 'invalid_grant' });
        }
        const token = randomBytes(16).toString('hex');
        tokens.add(token);
        return json(response, 200, {
          access_token: token,
          token_type: 'Bearer',
          expires_in: 86_400,
        });
      }
      default:
        return json(response, 404, { error: 'not_found' });
    }
  };

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', base);
      if (url.pathname === '/command' && request.method === 'POST') {
        const { name, args } = JSON.parse(await bodyOf(request));
        return json(response, 200, command(name, args));
      }
      const tracker = /^\/(linear|jira)\/mcp$/.exec(url.pathname)?.[1];
      if (tracker === undefined) {
        return await oauth(request, url, response);
      }
      const token = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '');
      if (!tokens.has(token?.[1])) {
        request.resume();
        return json(response, 401, { error: 'unauthorized' }, {
          'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/${tracker}/mcp"`,
        });
      }
      if (request.method !== 'POST') {
        return response.writeHead(405).end();
      }
      return await rpc(tracker, JSON.parse(await bodyOf(request)), response);
    } catch (error) {
      return json(response, 400, { error: error.message });
    }
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  base = `http://127.0.0.1:${port}`;
  return {
    port,
    env: JSON.stringify({
      linear: `${base}/linear/mcp`,
      jira: `${base}/jira/mcp`,
    }),
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

async function main(argv) {
  const [name, ...rest] = argv;
  if (name === undefined || name === '--help') {
    console.log(USAGE);
    process.exit(name === undefined ? 1 : 0);
  }
  if (name === 'start') {
    const { port, env } = await startFakeTracker({
      many: rest.includes('--many'),
    });
    console.log(JSON.stringify({ port, pid: process.pid, env }));
    return;
  }
  const at = rest.indexOf('--port');
  if (at === -1) {
    console.error(USAGE);
    process.exit(1);
  }
  const port = Number(rest[at + 1]);
  const args = rest.toSpliced(at, 2);
  const answer = await fetch(`http://127.0.0.1:${port}/command`, {
    method: 'POST',
    body: JSON.stringify({ name, args }),
  });
  const said = await answer.json();
  if (name === 'log' && answer.ok) {
    said.forEach((call) => console.log(JSON.stringify(call)));
  } else {
    console.log(JSON.stringify(said));
  }
  process.exit(answer.ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main(process.argv.slice(2));
}
