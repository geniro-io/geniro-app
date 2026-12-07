import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DAEMON_PREFERRED_PORT } from '../../../utils/handshake';
import {
  MCP_OAUTH_CALLBACK_PATH,
  MCP_OAUTH_CIMD_URL,
} from './mcp-oauth.service';

const DOCUMENT = join(
  __dirname,
  '../../../../../../site/oauth/client-metadata.json',
);

describe("Geniro's OAuth client metadata document", () => {
  const document = JSON.parse(readFileSync(DOCUMENT, 'utf8')) as {
    client_id: string;
    redirect_uris: string[];
    token_endpoint_auth_method: string;
    grant_types: string[];
  };

  it('names itself by the URL the daemon signs in with', () => {
    expect(document.client_id).toBe(MCP_OAUTH_CIMD_URL);
  });

  it("lists the daemon's return address on its preferred port and without one", () => {
    expect(document.redirect_uris).toEqual([
      `http://127.0.0.1:${DAEMON_PREFERRED_PORT}${MCP_OAUTH_CALLBACK_PATH}`,
      `http://127.0.0.1${MCP_OAUTH_CALLBACK_PATH}`,
    ]);
  });

  it('is a public client that may refresh', () => {
    expect(document.token_endpoint_auth_method).toBe('none');
    expect(document.grant_types).toEqual([
      'authorization_code',
      'refresh_token',
    ]);
  });
});
