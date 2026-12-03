const FACTS = [
  { title: 'On your Mac', detail: 'No cloud, no account, no telemetry.' },
  {
    title: 'Your agents',
    detail: 'Your subscriptions and logins, as they are.',
  },
  { title: 'You decide', detail: 'Nothing runs until you send a task.' },
];

export function OnboardingOverview(): React.JSX.Element {
  return (
    <dl className="grid gap-[18px] sm:grid-cols-3">
      {FACTS.map(({ title, detail }) => (
        <div key={title}>
          <dt className="text-[13px] leading-[18px] font-semibold">{title}</dt>
          <dd className="mt-[5px] text-[12.5px] leading-[1.5] text-muted-foreground">
            {detail}
          </dd>
        </div>
      ))}
    </dl>
  );
}
