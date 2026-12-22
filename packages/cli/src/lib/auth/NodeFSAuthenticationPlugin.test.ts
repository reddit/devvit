import inquirer from 'inquirer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { R2OAuthConfig, R2OAuthGrant } from '../http/oauth.js';
import { NodeFSAuthenticationPlugin } from './NodeFSAuthenticationPlugin.js';
import { StoredToken } from './StoredToken.js';

const mockAuthConfig: R2OAuthConfig = {
  apiV1Url: 'https://www.reddit.com/api/v1',
  redirectUri: 'http://localhost:65010/authorize_callback',
  callbackListenerPort: 65010,
  clientId: 'default-client-id',
  devvitOAuthClientHeaders: { Authorization: 'Basic ZGVmYXVsdA==' },
  copyPasteClientId: 'copypaste-client-id',
  copyPasteRedirectUri: 'https://developers.reddit.com/cli-auth-callback',
  copyPasteClientHeaders: { Authorization: 'Basic Y29weXBhc3Rl' },
  scopes: '*',
  tokenDuration: 'permanent',
};

const sampleGrant: R2OAuthGrant = {
  access_token: 'access-1',
  expires_in: 3600,
  refresh_token: 'refresh-1',
  scope: '*',
  token_type: 'bearer',
};

describe('NodeFSAuthenticationPlugin', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('persists copyPaste=true on loginViaCopyPaste so refresh uses copyPasteClientHeaders', async () => {
    const plugin = new NodeFSAuthenticationPlugin({
      dotDevvitDir: '/tmp/devvit-test-auth',
      auth: mockAuthConfig,
    });

    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(inquirer, 'prompt').mockResolvedValue({ code: 'auth-code-123' });
    const writeSpy = vi.spyOn(plugin.authTokenStore, 'writeFSToken').mockResolvedValue();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => sampleGrant,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...sampleGrant, access_token: 'access-2' }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const token = await plugin.loginViaCopyPaste();

    expect(writeSpy).toHaveBeenCalledWith(token, true);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `${mockAuthConfig.apiV1Url}/access_token`,
      expect.objectContaining({
        method: 'POST',
        headers: mockAuthConfig.copyPasteClientHeaders,
      })
    );

    // Simulate reading the stored token back after expiry and validating.
    const expiredToken = new StoredToken({
      accessToken: token.accessToken,
      refreshToken: token.refreshToken,
      expiresAt: Date.now() - 1000,
      scope: token.scope,
      tokenType: token.tokenType,
    });
    vi.spyOn(plugin.authTokenStore, 'readFSToken').mockResolvedValue({
      token: expiredToken,
      copyPaste: true,
    });

    const refreshed = await plugin.Validate();

    expect(refreshed?.accessToken).toBe('access-2');
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${mockAuthConfig.apiV1Url}/access_token`,
      expect.objectContaining({
        method: 'POST',
        headers: mockAuthConfig.copyPasteClientHeaders,
      })
    );
    expect(writeSpy).toHaveBeenLastCalledWith(refreshed, true);
  });

  it('passes tokenInfo.copyPaste when revoking a token on Logout', async () => {
    const plugin = new NodeFSAuthenticationPlugin({
      dotDevvitDir: '/tmp/devvit-test-auth',
      auth: mockAuthConfig,
    });

    const stored = StoredToken.fromGrant(sampleGrant);
    vi.spyOn(plugin.authTokenStore, 'readFSToken').mockResolvedValue({
      token: stored,
      copyPaste: true,
    });
    const clearSpy = vi.spyOn(plugin.authTokenStore, 'clearToken').mockResolvedValue();

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => '',
    });
    vi.stubGlobal('fetch', fetchMock);

    await plugin.Logout();

    expect(fetchMock).toHaveBeenCalledWith(
      `${mockAuthConfig.apiV1Url}/revoke_token`,
      expect.objectContaining({
        method: 'POST',
        headers: mockAuthConfig.copyPasteClientHeaders,
      })
    );
    expect(clearSpy).toHaveBeenCalledTimes(1);
  });
});
