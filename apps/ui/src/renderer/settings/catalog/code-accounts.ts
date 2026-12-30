import { defineSettings } from '../settings-catalog';

export const CODE_ACCOUNTS_SETTINGS = defineSettings('code-accounts', {
  github: {
    label: 'GitHub accounts',
    words:
      'gh git sign in sign out login account default push pull requests repository',
  },
  gitlab: {
    label: 'GitLab servers',
    words:
      'glab git sign in sign out login self-hosted access token merge requests repository',
  },
});
