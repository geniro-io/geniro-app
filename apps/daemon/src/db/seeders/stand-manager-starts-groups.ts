import type { HostQuestion } from '../../v1/agents/chat.types';
import type { ThreadStanding } from './stand-manager-starts-threads';
import type { ProjectKey, Worker } from './stand-manager-starts-world';
import { reply, say, turnComplete } from './ui-fixtures.seeder';

export type WorkEnd =
  | { on: 'thread'; standing: ThreadStanding; archived?: boolean }
  | { on: 'starting' }
  | { on: 'waiting' }
  | { on: 'declined' }
  | { on: 'unstartable'; reason: string }
  | { on: 'deleted' };

export interface WorkSpec {
  key: string;
  title: string;
  brief: string;
  project: ProjectKey;
  worker: Worker;
  end: WorkEnd;
}

export interface GroupSpec {
  key: string;
  minutesAgo: number;
  ask: string;
  words: string;
  /** Asked from one execute script rather than two tool calls. */
  script?: boolean;
  /** The one answer the manager gave once every thread was back. */
  conclusion?: string;
  /** No later turn has been told how it ended. */
  untold?: boolean;
  /** Its threads' rows in the chat are written apart from this group. */
  ownRows?: boolean;
  works: WorkSpec[];
}

export const PRICE_QUESTIONS: HostQuestion[] = [
  {
    header: 'Promo order',
    question:
      'Should a promo code apply before or after shipping is added to the total?',
    multiSelect: false,
    options: [
      {
        label: 'Before shipping',
        description: 'The discount never touches the delivery fee.',
      },
      {
        label: 'After shipping',
        description: 'The discount covers the whole amount.',
      },
    ],
  },
];

const byShop: Worker = { projectDefault: 'shop' };
const byBilling: Worker = { projectDefault: 'billing' };
const grace: Worker = { savedAgent: 'grace', argument: 'Grace' };
const ada: Worker = { savedAgent: 'ada', argument: 'Ada' };
const linus: Worker = { savedAgent: 'linus', argument: 'Linus' };
const marie: Worker = { savedAgent: 'marie', argument: 'Marie' };
const marguerite: Worker = {
  savedAgent: 'marguerite',
  argument: 'marguerite',
};

const finished = (
  summary: string,
  report: string,
  needsYou?: string,
): WorkEnd => ({
  on: 'thread',
  standing: { kind: 'finished', summary, report, needsYou },
});

const idle = (words: string): WorkEnd => ({
  on: 'thread',
  standing: { kind: 'idle', words },
});

const working = (words: string | null): WorkEnd => ({
  on: 'thread',
  standing: { kind: 'working', words },
});

const shop = (
  key: string,
  title: string,
  brief: string,
  worker: Worker,
  end: WorkEnd,
): WorkSpec => ({ key, title, brief, project: 'shop', worker, end });

const billing = (
  key: string,
  title: string,
  brief: string,
  worker: Worker,
  end: WorkEnd,
): WorkSpec => ({ key, title, brief, project: 'billing', worker, end });

/** Two hundred characters, the longest title start_thread takes. */
export const LONG_TITLE =
  'Walk the whole checkout with a keyboard and a screen reader, from cart to receipt, and note every place where focus jumps, a button has no name, a price is read twice or an error is never said to them';

const LONG_BRIEF_LINE =
  'Check one more page of the shop against the release checklist: the heading order, the labels on every field, the colour contrast of the small print and the words shown when something fails. ';

/** Twenty thousand characters of brief. */
export const LONG_BRIEF = LONG_BRIEF_LINE.repeat(
  Math.ceil(20_000 / LONG_BRIEF_LINE.length),
).slice(0, 20_000);

const AUDIT_REPORT = [
  '## What the walk-through found',
  '',
  'The cart and the address step can be finished with the keyboard alone. The payment step cannot: focus leaves the form after the card number and returns to the top of the page.',
  '',
  'Three smaller things are worth fixing before the sale:',
  '',
  '- The **quantity** buttons have no accessible name.',
  '- The discounted price is read twice, once struck through and once plain.',
  '- A rejected card is shown in red only; nothing is announced.',
  '',
  'The fix for the focus jump is a one-line change to the payment dialog. I did not make it, because the brief asked for an audit only.',
].join('\n');

export const GROUPS: GroupSpec[] = [
  {
    key: 'a',
    minutesAgo: 300,
    ask: 'Check how the checkout page behaves on a slow connection.',
    words: 'I asked Grace to check it. Press Start on the card.',
    works: [
      shop(
        'slow-checkout',
        'Check checkout on a slow connection',
        'Load the checkout with a throttled network and note what a shopper sees while it waits.',
        grace,
        finished(
          'The checkout stays usable on a slow connection; one spinner never stops.',
          'Checkout is usable on a slow connection. The delivery-date spinner keeps turning when the carrier does not answer.',
        ),
      ),
    ],
  },
  {
    key: 'b',
    minutesAgo: 270,
    ask: 'Review the new promo code flow and finish the order confirmation email.',
    words: 'Grace reviews the promo code and the Dev Team takes the email.',
    untold: true,
    works: [
      shop(
        'promo-review',
        'Review the promo code flow',
        'Review how a promo code changes the order total, including shipping.',
        grace,
        {
          on: 'thread',
          standing: { kind: 'asking', questions: PRICE_QUESTIONS },
        },
      ),
      shop(
        'order-email',
        'Finish the order confirmation email',
        'Finish the template and send it when an order is placed.',
        byShop,
        working(
          'The template is ready; now I am wiring the send step to the order event.',
        ),
      ),
    ],
  },
  {
    key: 'c',
    minutesAgo: 240,
    ask: 'Get the shop ready for the spring sale: seven small jobs.',
    words: 'I asked for all seven. Press Start on the card.',
    untold: true,
    works: [
      shop(
        'sale-banner',
        'Write the sale banner copy',
        'Three short banner lines for the home page, the category pages and the cart.',
        ada,
        { on: 'starting' },
      ),
      shop(
        'search-load',
        'Load-test the product search',
        'Send a day of search traffic at the search page and report the slowest queries.',
        linus,
        working(null),
      ),
      shop(
        'thumbnails',
        'Rebuild the image thumbnails',
        'Rebuild the thumbnails at the two new sizes the sale page uses.',
        marie,
        idle('The rebuild is running; I will check the sizes when it ends.'),
      ),
      shop(
        'rounding',
        'Pick the discount rounding rule',
        'Decide how to round a discounted price and check what the invoices do.',
        grace,
        finished(
          'Both rounding rules work; the invoices already round each line.',
          'Rounding per line matches today’s invoices. Rounding the whole order is one line cheaper for the shopper.',
          'Choose whether to round each line or the whole order.',
        ),
      ),
      shop(
        'shipping-rates',
        'Update the shipping rates',
        'Load the carrier’s new rates and check three parcel sizes.',
        byShop,
        {
          on: 'thread',
          standing: {
            kind: 'failed',
            error:
              'Run interrupted — the CLI exited with code 1: the rates file could not be read.',
          },
        },
      ),
      shop(
        'sale-emails',
        'Translate the sale emails',
        'Translate the three sale emails into German.',
        marie,
        {
          on: 'thread',
          standing: { kind: 'stopped', words: 'Two of three are translated.' },
        },
      ),
      shop(
        'broken-links',
        'Check the catalog for broken links',
        'Open every link in the catalog and list those that answer with an error.',
        ada,
        idle('Every link answers. Two product images are slow but not broken.'),
      ),
    ],
  },
  {
    key: 'd',
    minutesAgo: 190,
    ask: 'Audit the shop before the sale: accessibility, speed, payments and content.',
    words: 'I split the audit into twelve jobs. Press Start on the card.',
    conclusion:
      'Nine jobs are done, one could not start, and one still has a command running. The payment step is the thing to fix first: keyboard users cannot finish it. Shall I ask someone to fix it?',
    works: [
      shop(
        'audit-keyboard',
        LONG_TITLE,
        LONG_BRIEF,
        marguerite,
        finished(
          'The payment step cannot be finished by keyboard.',
          AUDIT_REPORT,
        ),
      ),
      shop(
        'audit-contrast',
        'Check colour contrast on the product pages',
        'Measure the contrast of prices, badges and small print.',
        grace,
        finished(
          'Two badges fail the contrast rule.',
          'The “low stock” and “new” badges fail at 3.1:1. Everything else passes.',
        ),
      ),
      shop(
        'audit-speed',
        'Measure the speed of the home page',
        'Measure the home page on a mid-range phone.',
        linus,
        finished(
          'The home page is interactive in 2.9 s.',
          'The hero image is 1.4 MB; half that size would save about a second.',
        ),
      ),
      shop(
        'audit-payments',
        'Replay the failed payment cases',
        'Run the declined, expired and timed-out card cases.',
        byShop,
        finished(
          'All three payment failures show a message.',
          'Declined, expired and timed-out cards each show their own message and keep the cart.',
        ),
      ),
      shop(
        'audit-copy',
        'Proofread the sale pages',
        'Read every page the sale links to and fix the typos.',
        ada,
        finished('Twelve typos fixed.', 'Fixed twelve typos on five pages.'),
      ),
      billing(
        'audit-invoices',
        'Check the invoice totals',
        'Compare twenty invoices with their orders.',
        byBilling,
        finished(
          'All twenty invoices match.',
          'Twenty of twenty invoices match their orders to the cent.',
        ),
      ),
      shop(
        'audit-emails',
        'Send the test sale emails',
        'Send each sale email to the test inbox.',
        marie,
        finished(
          'All four emails arrived.',
          'The four sale emails arrived and render on a phone.',
        ),
      ),
      shop(
        'audit-robots',
        'Check what search engines may index',
        'Check that drafts and test pages are closed to search engines.',
        linus,
        finished(
          'One draft page was open.',
          'A draft landing page was open to indexing; it is closed now.',
        ),
      ),
      shop(
        'audit-redirects',
        'Check the old sale addresses',
        'Check that last year’s sale addresses lead somewhere useful.',
        ada,
        finished(
          'Old addresses redirect to the new sale page.',
          'All nine old addresses redirect.',
        ),
      ),
      shop(
        'audit-inventory',
        'Sync the inventory with the warehouse',
        'Pull the warehouse stock and compare it with the shop.',
        byShop,
        {
          on: 'unstartable',
          reason:
            'The warehouse connector is not set up on this Mac: Geniro found no MCP server named “warehouse”, and the project folder holds no .mcp.json either. Add the server on the Connections page, sign in, and ask again; nothing was started and nothing in the shop was changed.',
        },
      ),
      shop(
        'audit-header',
        'Repaint the storefront header',
        'Try the sale colours in the header.',
        ada,
        { on: 'declined' },
      ),
      shop(
        'staging-watch',
        'Watch the staging deploy',
        'Deploy the sale pages to staging and watch the first requests.',
        marie,
        idle('The pages are deployed; the log tail is still running.'),
      ),
    ],
  },
  {
    key: 'e',
    minutesAgo: 140,
    ask: 'Clean up the old product feed and the legacy gift cards.',
    words: 'I asked for both.',
    works: [
      shop(
        'legacy-feed',
        'Retire the legacy product feed',
        'Remove the old XML feed and its cron job.',
        byShop,
        {
          on: 'thread',
          standing: {
            kind: 'finished',
            summary: 'The old feed and its job are gone.',
            report:
              'Removed the XML feed and its nightly job. Nothing else read it.',
          },
          archived: true,
        },
      ),
      shop(
        'gift-terms',
        'Draft the gift card terms',
        'Draft the terms that replace the legacy gift card page.',
        grace,
        { on: 'deleted' },
      ),
    ],
  },
  {
    key: 'f',
    minutesAgo: 110,
    ask: 'Fix the cart total when two coupons are stacked.',
    words: 'Linus takes it. Press Start on the card.',
    ownRows: true,
    works: [
      shop(
        'coupons',
        'Fix the cart total with stacked coupons',
        'Two coupons together must never take the total below zero.',
        linus,
        {
          on: 'thread',
          standing: {
            kind: 'finished',
            summary: 'Gift cards stack with coupons too.',
            report:
              'Coupons now apply in a fixed order and a gift card is taken last, so the total never goes below zero.',
            before: [
              reply('Reading the cart code.'),
              {
                kind: 'error',
                payload: {
                  message: 'The test database refused the connection.',
                },
              },
              say('Try again, the test data is fixed now.'),
              reply('The coupons now apply in the right order.'),
              turnComplete(),
              say('Also cover the gift card case.'),
            ],
          },
        },
      ),
    ],
  },
  {
    key: 'g',
    minutesAgo: 70,
    ask: 'Compare our prices with the competitor list and summarise last week’s returns.',
    words: 'Both are on the card.',
    script: true,
    untold: true,
    works: [
      billing(
        'price-check',
        'Compare prices with the competitor list',
        'Compare our twenty best sellers with the competitor list.',
        byBilling,
        finished(
          'Three products are priced above the list.',
          'Seventeen of twenty are at or below the list. Three are above it, the largest by 9%.',
        ),
      ),
      billing(
        'returns',
        'Summarise last week’s returns',
        'Group last week’s returns by reason and product.',
        marie,
        working('Sizing is the most common reason so far; still reading.'),
      ),
    ],
  },
];

/** The group whose Start card still stands: what `manager-starts-asking` adds. */
export const ASKING_GROUP: GroupSpec = {
  key: 'h',
  minutesAgo: 6,
  ask: 'Set up the refund flow and write down how support should use it.',
  words: 'Here are the two jobs. Press Start to run them.',
  untold: true,
  works: [
    billing(
      'refund-flow',
      'Build the refund flow',
      'Let support refund an order in full or in part, with a reason.',
      byBilling,
      { on: 'waiting' },
    ),
    shop(
      'refund-guide',
      'Write the refund guide for support',
      'A one-page guide: when to refund, how much and what the customer is told.',
      grace,
      { on: 'waiting' },
    ),
  ],
};
