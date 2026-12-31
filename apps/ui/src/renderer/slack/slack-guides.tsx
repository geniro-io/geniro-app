import {
  type Guide,
  GuideSent,
  GuideSpot,
  GuideTyped,
} from '../components/guide-scene';
import { cn } from '../components/ui/utils';

export const API = 'api.slack.com';
export const SLACK = 'Slack · Acme';
const BUTTON =
  'inline-flex h-[22px] shrink-0 items-center rounded-md border px-[8px] whitespace-nowrap';
export const PLAIN = cn(BUTTON, 'border-border-strong bg-card');
export const MAIN = cn(
  BUTTON,
  'border-transparent bg-primary text-primary-foreground',
);
export const FIELD =
  'flex h-[24px] min-w-0 items-center justify-between gap-[6px] rounded-md border border-border-strong bg-card px-[8px]';
const CODE = 'min-w-0 flex-1 truncate font-mono text-[11px]';

function Bar({ children }: { children: string }): React.JSX.Element {
  return (
    <div className="flex h-[22px] shrink-0 items-center border-b border-border bg-card px-[9px] text-[11px] text-hint">
      {children}
    </div>
  );
}

export function Page({
  bar,
  title,
  children,
}: {
  bar: string;
  title?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <Bar>{bar}</Bar>
      <div className="flex min-h-0 flex-1 flex-col gap-[7px] px-[11px] py-[9px]">
        {title === undefined ? null : <Title>{title}</Title>}
        {children}
      </div>
    </>
  );
}

export function Window({
  bar,
  title,
  children,
}: {
  bar: string;
  title?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <Bar>{bar}</Bar>
      <div className="m-auto flex w-[86%] flex-col gap-[7px] rounded-lg border border-border bg-card p-[10px] shadow-panel-md">
        {title === undefined ? null : <Title>{title}</Title>}
        {children}
      </div>
    </>
  );
}

/** A page of the app's settings in Slack, the list of its pages at the left. */
export function AppPage({
  pages,
  current,
  children,
}: {
  pages: readonly string[];
  current: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <>
      <Bar>{API}</Bar>
      <div className="grid min-h-0 flex-1 grid-cols-[122px_minmax(0,1fr)] @max-[600px]:grid-cols-[92px_minmax(0,1fr)]">
        <div className="flex flex-col gap-[3px] border-r border-border px-[6px] py-[8px] text-[11px] text-muted-foreground">
          {pages.map((page) =>
            page === current ? (
              <GuideSpot
                key={page}
                name="page"
                className="truncate rounded-sm bg-accent px-[5px] py-[2px] text-foreground">
                {page}
              </GuideSpot>
            ) : (
              <span key={page} className="truncate px-[5px] py-[2px]">
                {page}
              </span>
            ),
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-[7px] px-[11px] py-[9px]">
          {children}
        </div>
      </div>
    </>
  );
}

export function Title({ children }: { children: string }): React.JSX.Element {
  return (
    <span className="text-[12px] leading-[16px] font-semibold">{children}</span>
  );
}

/** Words the scene does not spell out, each line by its width in percent. */
export function Lines({ of }: { of: readonly number[] }): React.JSX.Element[] {
  return of.map((width, index) => (
    <span
      key={index}
      className="h-[5px] shrink-0 rounded-full bg-secondary"
      style={{ width: `${width}%` }}
    />
  ));
}

export function Foot({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return <div className="mt-auto flex justify-end gap-[6px]">{children}</div>;
}

/** The message field of a Slack conversation, at the bottom of its window. */
function Composer({ children }: { children: string }): React.JSX.Element {
  return (
    <div className="mt-auto flex items-center gap-[6px]">
      <GuideSpot name="field" className={cn(FIELD, 'flex-1')}>
        <GuideTyped>{children}</GuideTyped>
      </GuideSpot>
      <GuideSpot name="send" className={MAIN}>
        Send
      </GuideSpot>
    </div>
  );
}

export function Row({
  spot,
  children,
}: {
  spot?: string;
  children: string;
}): React.JSX.Element {
  const inside = (
    <>
      <span className="min-w-0 truncate">{children}</span>
      <span>▸</span>
    </>
  );
  return spot === undefined ? (
    <span className={FIELD}>{inside}</span>
  ) : (
    <GuideSpot name={spot} className={FIELD}>
      {inside}
    </GuideSpot>
  );
}

/** Slack's own tool is signed in with a command and a code. */
export const COMMAND_GUIDE: Guide = {
  screens: {
    chat: (
      <Page bar={SLACK} title="Any chat">
        <Lines of={[70, 50]} />
        <Composer>/slackauthticket ISQWLi…</Composer>
      </Page>
    ),
    ask: (
      <Window bar={SLACK} title="Slack CLI Authentication">
        <Lines of={[90, 75, 60, 80]} />
        <Foot>
          <span className={PLAIN}>Cancel</span>
          <GuideSpot name="confirm" className={MAIN}>
            Confirm
          </GuideSpot>
        </Foot>
      </Window>
    ),
    code: (
      <Window bar={SLACK} title="Submit Challenge Code">
        <GuideSpot name="code" className={cn(FIELD, 'font-mono')}>
          eXaMpLe1
        </GuideSpot>
        <Foot>
          <span className={PLAIN}>Close</span>
        </Foot>
      </Window>
    ),
  },
  steps: [
    {
      screen: 'chat',
      spot: 'field',
      caption: 'Paste the command',
      act: 'type',
    },
    { screen: 'chat', spot: 'send', caption: 'Send it' },
    { screen: 'ask', spot: 'confirm', caption: 'Press Confirm' },
    { screen: 'code', spot: 'code', caption: 'Select and copy it' },
  ],
};

/** Slack's page for a new app, the manifest filled in. */
export function manifestScreen(appName: string): React.JSX.Element {
  return (
    <Page bar={API} title="Create from a manifest">
      <span className={FIELD}>
        <span className="truncate">{`{ "name": "${appName}", … }`}</span>
      </span>
      <span>Workspace</span>
      <GuideSpot name="workspace" className={cn(FIELD, '-mt-[6px]')}>
        <span>Acme</span>
        <span>▾</span>
      </GuideSpot>
      <Foot>
        <GuideSpot name="next" className={MAIN}>
          Next
        </GuideSpot>
      </Foot>
    </Page>
  );
}

export const CREATE_GUIDE: Guide = {
  screens: {
    workspace: manifestScreen('Geniro'),
    review: (
      <Page bar={API} title="Review your app">
        <Lines of={[80, 65, 72, 40]} />
        <Foot>
          <span className={PLAIN}>Create</span>
          <GuideSpot name="create" className={MAIN}>
            Create and Install
          </GuideSpot>
        </Foot>
      </Page>
    ),
    allow: (
      <Page bar="acme.slack.com" title="Geniro wants access to Acme">
        <Lines of={[85, 60, 70]} />
        <Foot>
          <span className={PLAIN}>Cancel</span>
          <GuideSpot name="allow" className={MAIN}>
            Allow
          </GuideSpot>
        </Foot>
      </Page>
    ),
  },
  steps: [
    {
      screen: 'workspace',
      spot: 'workspace',
      caption: 'Choose your workspace',
    },
    { screen: 'workspace', spot: 'next', caption: 'Press Next' },
    { screen: 'review', spot: 'create', caption: 'Press Create and Install' },
    { screen: 'allow', spot: 'allow', caption: 'Press Allow' },
  ],
};

function credentials(copied: 'bot' | 'app'): Guide {
  const row = (name: string, token: string, spot: 'bot' | 'app') => (
    <div className="flex min-h-[24px] items-center gap-[6px]">
      <span className="w-[62px] shrink-0 font-medium whitespace-nowrap">
        {name}
      </span>
      <span className={cn(CODE, 'text-muted-foreground')}>{token}</span>
      <GuideSpot name={spot} className={spot === copied ? MAIN : PLAIN}>
        Copy
      </GuideSpot>
    </div>
  );
  return {
    screens: {
      shut: (
        <Page bar={API} title="Your app is ready">
          <Lines of={[70, 45]} />
          <Row spot="open">Your app credentials</Row>
        </Page>
      ),
      open: (
        <Page bar={API} title="Your app is ready">
          <span className={FIELD}>
            <span>Your app credentials</span>
            <span>▾</span>
          </span>
          {row('Bot token', 'xoxb-…', 'bot')}
          {row('App token', 'xapp-…', 'app')}
        </Page>
      ),
    },
    steps: [
      { screen: 'shut', spot: 'open', caption: 'Open Your app credentials' },
      {
        screen: 'open',
        spot: copied,
        caption: copied === 'bot' ? 'Copy Bot token' : 'Copy App token',
      },
    ],
  };
}

export const BOT_TOKEN_GUIDE = credentials('bot');
export const APP_TOKEN_GUIDE = credentials('app');

const APP_TOKEN_WINDOW = (
  <Window bar={API} title="geniro">
    <div className="flex min-h-[24px] items-center gap-[6px]">
      <span className={cn(CODE, 'text-muted-foreground')}>
        xapp-1-A0123456789-…
      </span>
      <GuideSpot name="copy" className={MAIN}>
        Copy
      </GuideSpot>
    </div>
  </Window>
);

/** The app token once Slack's last screen is closed: it is generated on the app's own page. */
export const NEW_APP_TOKEN_GUIDE: Guide = {
  screens: {
    page: (
      <AppPage
        pages={['Basic Information', 'Install App', 'OAuth & Permissions']}
        current="Basic Information">
        <Lines of={[60, 80]} />
        <Title>App-Level Tokens</Title>
        <GuideSpot
          name="generate"
          className={cn(
            PLAIN,
            'h-auto min-h-[22px] self-start py-[2px] whitespace-normal',
          )}>
          Generate Token and Scopes
        </GuideSpot>
      </AppPage>
    ),
    scope: (
      <Window bar={API}>
        <span className={FIELD}>geniro</span>
        <div className="flex min-h-[24px] items-center gap-[6px]">
          <GuideSpot name="add" className={PLAIN}>
            Add Scope
          </GuideSpot>
          <span className={cn(CODE, 'text-muted-foreground')}>
            connections:write
          </span>
        </div>
        <Foot>
          <GuideSpot name="go" className={MAIN}>
            Generate
          </GuideSpot>
        </Foot>
      </Window>
    ),
    token: APP_TOKEN_WINDOW,
  },
  steps: [
    { screen: 'page', spot: 'page', caption: 'Open Basic Information' },
    { screen: 'page', spot: 'generate', caption: 'Generate Token and Scopes' },
    { screen: 'scope', spot: 'add', caption: 'Add connections:write' },
    { screen: 'scope', spot: 'go', caption: 'Press Generate' },
    { screen: 'token', spot: 'copy', caption: 'Copy the token' },
  ],
};

const APP_PAGES = ['Basic Information', 'Collaborators', 'Install App'];

export const OWN_BOT_TOKEN_GUIDE: Guide = {
  screens: {
    list: (
      <Page bar={API} title="Your Apps">
        <Row spot="app">Your app</Row>
        <Lines of={[60]} />
      </Page>
    ),
    install: (
      <AppPage pages={APP_PAGES} current="Install App">
        <Title>Bot User OAuth Token</Title>
        <span className={cn(FIELD, 'font-mono')}>xoxb-…</span>
        <GuideSpot name="copy" className={cn(MAIN, 'self-start')}>
          Copy
        </GuideSpot>
      </AppPage>
    ),
  },
  steps: [
    { screen: 'list', spot: 'app', caption: 'Open the app' },
    { screen: 'install', spot: 'page', caption: 'Install App' },
    { screen: 'install', spot: 'copy', caption: 'Copy the bot token' },
  ],
};

export const OWN_APP_TOKEN_GUIDE: Guide = {
  screens: {
    page: (
      <AppPage pages={APP_PAGES} current="Basic Information">
        <Title>App-Level Tokens</Title>
        <Row spot="token">geniro</Row>
        <span className={cn(PLAIN, 'self-start')}>Generate</span>
      </AppPage>
    ),
    token: APP_TOKEN_WINDOW,
  },
  steps: [
    { screen: 'page', spot: 'page', caption: 'Basic Information' },
    { screen: 'page', spot: 'token', caption: 'Open the token' },
    { screen: 'token', spot: 'copy', caption: 'Copy the app token' },
  ],
};

export const OWNER_CODE_GUIDE: Guide = {
  screens: {
    chat: (
      <Page bar={SLACK} title="Geniro">
        <GuideSent>K7QMX2RD9P</GuideSent>
        <Composer>K7QMX2RD9P</Composer>
      </Page>
    ),
  },
  steps: [
    { screen: 'chat', spot: 'field', caption: 'Paste the code', act: 'type' },
    { screen: 'chat', spot: 'send', caption: 'Send it', act: 'send' },
  ],
};
