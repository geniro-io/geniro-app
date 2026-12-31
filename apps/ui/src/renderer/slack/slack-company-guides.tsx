import { Check } from 'lucide-react';

import { type Guide, GuideSpot, GuideTyped } from '../components/guide-scene';
import { cn } from '../components/ui/utils';
import {
  API,
  AppPage,
  CREATE_GUIDE,
  FIELD,
  Foot,
  Lines,
  MAIN,
  manifestScreen,
  Page,
  PLAIN,
  Row,
  SLACK,
  Title,
  Window,
} from './slack-guides';

const WORKSPACE = 'acme.slack.com';
const COMPANY_APP = 'Geniro company app';
const LINE = 'geniro://slack/13034493…';

const PERMISSIONS = [
  'View the configuration of Slack apps',
  'Create and manage the configuration of Slack apps',
  'Install apps it manages',
];

/** A colleague lets the company's app make them a bot. */
export const ALLOW_GUIDE: Guide = {
  screens: {
    message: (
      <Page bar={SLACK} title="Maria">
        <Lines of={[55]} />
        <GuideSpot name="line" className={FIELD}>
          <span className="truncate font-mono">{LINE}</span>
        </GuideSpot>
        <Lines of={[40]} />
      </Page>
    ),
    ask: (
      <Page bar={WORKSPACE} title={`Allow ${COMPANY_APP} to access Slack`}>
        <GuideSpot
          name="permissions"
          className="-mx-[7px] flex flex-col gap-[4px] rounded-md px-[7px] py-[5px] text-[11px] leading-[14px] text-muted-foreground">
          {PERMISSIONS.map((words) => (
            <span key={words} className="truncate">
              {words}
            </span>
          ))}
        </GuideSpot>
        <Foot>
          <span className={PLAIN}>Cancel</span>
          <GuideSpot name="allow" className={MAIN}>
            Allow
          </GuideSpot>
        </Foot>
      </Page>
    ),
    back: (
      <Page bar="localhost">
        <GuideSpot name="done" className="self-start rounded-sm">
          <Title>Done. You can close this tab.</Title>
        </GuideSpot>
        <Lines of={[50]} />
      </Page>
    ),
  },
  steps: [
    { screen: 'message', spot: 'line', caption: 'Copy the line you were sent' },
    { screen: 'ask', spot: 'permissions', caption: 'The three permissions' },
    { screen: 'ask', spot: 'allow', caption: 'Press Allow' },
    { screen: 'back', spot: 'done', caption: 'Come back to Geniro' },
  ],
};

/** One person makes the app of the company; it needs no access of its own. */
export const COMPANY_APP_GUIDE: Guide = {
  screens: {
    workspace: manifestScreen(COMPANY_APP),
    review: CREATE_GUIDE.screens.review,
    ask: (
      <>
        <div className="flex h-[22px] shrink-0 items-center gap-[6px] border-b border-border bg-card px-[9px] text-[11px] text-hint">
          <GuideSpot name="close" className="rounded-sm px-[5px]">
            ✕
          </GuideSpot>
          {WORKSPACE}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-[7px] px-[11px] py-[9px]">
          <Title>{`Allow ${COMPANY_APP} to access Slack`}</Title>
          <Lines of={[85, 60]} />
          <Foot>
            <span className={PLAIN}>Cancel</span>
            <span className={MAIN}>Allow</span>
          </Foot>
        </div>
      </>
    ),
  },
  steps: [
    ...CREATE_GUIDE.steps.slice(0, 3),
    { screen: 'ask', spot: 'close', caption: 'Close this window' },
  ],
};

export const CLIENT_ID_GUIDE: Guide = {
  screens: {
    list: (
      <Page bar={API} title="Your Apps">
        <Row spot="app">{COMPANY_APP}</Row>
        <Lines of={[60]} />
      </Page>
    ),
    page: (
      <AppPage
        pages={['Basic Information', 'Collaborators', 'Install App']}
        current="Basic Information">
        <Title>App Credentials</Title>
        <span>Client ID</span>
        <GuideSpot name="id" className={cn(FIELD, '-mt-[6px]')}>
          <span className="truncate font-mono">1303449302130.13…</span>
        </GuideSpot>
        <span className="flex items-center justify-between gap-[6px] whitespace-nowrap">
          Client Secret
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            ••••••••
          </span>
        </span>
      </AppPage>
    ),
  },
  steps: [
    { screen: 'list', spot: 'app', caption: 'Open the app' },
    { screen: 'page', spot: 'page', caption: 'Basic Information' },
    { screen: 'page', spot: 'id', caption: 'Copy the Client ID' },
  ],
};

export const SHARE_LINE_GUIDE: Guide = {
  screens: {
    geniro: (
      <Page bar="Geniro on a colleague’s Mac">
        <span className="flex w-fit max-w-full gap-[2px] rounded-md bg-card p-[2px] text-[11px] whitespace-nowrap text-muted-foreground">
          <span className="min-w-0 truncate px-[6px] py-[1px]">
            Make a new app
          </span>
          <GuideSpot
            name="tab"
            className="shrink-0 rounded-sm bg-accent px-[6px] py-[1px] text-foreground">
            Join my company
          </GuideSpot>
        </span>
        <Title>Join with your company’s line</Title>
        <Lines of={[70]} />
        <GuideSpot name="field" className={cn(FIELD, 'font-mono')}>
          <GuideTyped>{LINE}</GuideTyped>
        </GuideSpot>
      </Page>
    ),
  },
  steps: [
    { screen: 'geniro', spot: 'tab', caption: 'They open this tab' },
    {
      screen: 'geniro',
      spot: 'field',
      caption: 'They paste your line',
      act: 'type',
    },
  ],
};

/** An admin approves the company's app so that it may install each colleague's bot. */
export const APPROVE_GUIDE: Guide = {
  screens: {
    ask: (
      <Window bar={SLACK} title={`Approve ${COMPANY_APP}`}>
        <Lines of={[80, 60]} />
        <GuideSpot
          name="managed"
          className="flex items-start gap-[6px] rounded-sm leading-[14px]">
          <span className="flex size-[12px] shrink-0 items-center justify-center rounded-sm bg-primary text-primary-foreground">
            <Check className="size-[9px]" strokeWidth={3} />
          </span>
          Allow this app to install managed agent apps
        </GuideSpot>
        <Foot>
          <GuideSpot name="approve" className={MAIN}>
            Approve
          </GuideSpot>
        </Foot>
      </Window>
    ),
  },
  steps: [
    { screen: 'ask', spot: 'managed', caption: 'Keep this ticked' },
    { screen: 'ask', spot: 'approve', caption: 'Approve' },
  ],
};
