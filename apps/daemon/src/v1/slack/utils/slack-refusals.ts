/** What to tell the user of a refusal to make or install their app, by Slack's word for it. */
export const APP_REFUSALS: Readonly<Record<string, string>> = {
  service_limits_exceeded:
    'This workspace already has 10 apps, the most Slack’s free plan allows. Remove one in Slack, then try again',
  app_approval_request_denied:
    'An admin of this Slack turned the app down. Ask them, or use an app you have',
  restricted_action:
    'You may not add apps to this Slack. Ask an admin, or use an app you have',
};
