import {
  type RequestContext,
  RequestSource,
} from '@devvit/protos/json/devvit/platform/v1/request_context.js';
import {
  type BridgeContext,
  Client,
} from '@devvit/protos/json/devvit/ui/effects/web_view/v1alpha/context.js';
import { WebViewImmersiveMode } from '@devvit/protos/json/devvit/ui/effects/web_view/v1alpha/immersive_mode.js';
import {
  ConsentStatus,
  Scope,
} from '@devvit/protos/json/reddit/devvit/app_permission/v1/app_permission.js';
import type { DevvitGlobal } from '@devvit/shared-types/client/devvit-global.js';
import { noWebbitToken } from '@devvit/shared-types/webbit.js';
import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  contextFromRequestContext,
  contextFromWebViewContext,
  getBridgeContext,
  getClient,
  initDevvitGlobal,
  updateConsentStatus,
} from './devvit-global.js';

describe('getBridgeContext()', () => {
  test('hash', () => {
    const testBridgeContext: BridgeContext = {
      webbitToken: noWebbitToken,
      webViewContext: {
        subredditId: 't5_subredditId',
        subredditName: 'subredditName',
        userId: 't2_userId',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_postId',
      },
      devvitDebug: 'hello',
      client: Client.SHREDDIT,
    };
    const hash = `#${encodeURIComponent(JSON.stringify(testBridgeContext))}`;
    const result = getBridgeContext('', hash);
    expect(result).toStrictEqual(testBridgeContext);
  });

  test('Window.name is favored to hash', () => {
    const testBridgeContext: BridgeContext = {
      webbitToken: noWebbitToken,
      webViewContext: {
        subredditId: 't5_subredditId',
        subredditName: 'subredditName',
        userId: 't2_userId',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_postId',
      },
      devvitDebug: 'hello',
      client: Client.SHREDDIT,
    };
    const json = JSON.stringify(testBridgeContext);
    const result = getBridgeContext(json, '#invalid');
    expect(result).toStrictEqual(testBridgeContext);
  });

  test('should throw when there is no name and no hash', () => {
    expect(() => getBridgeContext('', '')).toThrowErrorMatchingInlineSnapshot(
      `[Error: no bridge context]`
    );
  });
});

describe('contextFromRequestContext()', () => {
  afterEach(() => {
    delete (globalThis as { devvit?: DevvitGlobal }).devvit;
  });

  const surfaceContext: RequestContext = {
    installation: { id: 'de771700-7d2f-4d54-8c8b-1f38b0d3c603' },
    app: { id: 'app123', name: 'test-app', slug: 'test-app', version: '1.0.0', status: 1 },
    source: RequestSource.USER_WEBBIT,
  };

  test('supports installation surfaces without post or subreddit context', () => {
    expect(contextFromRequestContext(surfaceContext, undefined, undefined)).toEqual({
      appName: 'test-app',
      appSlug: 'test-app',
      appVersion: '1.0.0',
      client: undefined,
      commentId: undefined,
      loid: undefined,
      postAuthorId: undefined,
      postData: undefined,
      postId: undefined,
      snoovatar: undefined,
      subredditId: undefined,
      subredditName: undefined,
      userId: undefined,
      username: undefined,
    });
  });

  test('preserves subreddit context when provided for a surface', () => {
    const context = contextFromRequestContext(
      {
        ...surfaceContext,
        subreddit: { id: 't5_123', name: 'testSubreddit' },
      },
      undefined,
      undefined
    );
    expect(context.subredditId).toBe('t5_123');
    expect(context.subredditName).toBe('testSubreddit');
  });

  test.each([
    {
      context: { ...surfaceContext, installation: undefined },
      error: 'no RequestContext.post or RequestContext.installation.id',
    },
    {
      context: { ...surfaceContext, installation: { id: '' } },
      error: 'no RequestContext.post or RequestContext.installation.id',
    },
    { context: { ...surfaceContext, app: undefined }, error: 'no RequestContext.app' },
    {
      context: { ...surfaceContext, post: { id: 't3_post', author: 't2_author' } },
      error: 'no RequestContext.subreddit',
    },
  ])('rejects incomplete surface context: $error', ({ context, error }) => {
    expect(() => contextFromRequestContext(context, undefined, undefined)).toThrow(error);
  });

  test('bootstraps an installation surface from its signed context', () => {
    const payload = btoa(JSON.stringify({ devvit: surfaceContext }));
    const token = `header.${payload}.signature`;
    const bridge: BridgeContext = {
      client: Client.SHREDDIT,
      devvitDebug: '',
      signedRequestContext: token,
      webbitToken: '',
      webViewClientData: {
        appConfig: { entrypoints: { default: 'https://app.example.com/index.html' } },
      },
    };
    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });
    expect(devvit.context.postId).toBeUndefined();
    expect(devvit.context.appSlug).toBe('test-app');
    expect(devvit.context.subredditId).toBeUndefined();
    expect(devvit.context.subredditName).toBeUndefined();
    expect(devvit.token).toBe(token);
    expect(devvit.entrypoints).toEqual(bridge.webViewClientData?.appConfig.entrypoints);
  });

  test('creates context from request context', () => {
    const reqCtx: RequestContext = {
      app: {
        id: 'app123',
        name: 'test-app-123',
        version: '1.0.0',
        status: 1,
        slug: 'test-app-123',
      },
      subreddit: { id: 't5_123', name: 'testSubreddit' },
      user: {
        id: 't2_456',
        name: 'testUser',
        snoovatar: 'https://avatar',
        sessionId: '',
        devvitLoid: 'NAntSOVzPGlf5ge0Z0UbDAz-5-r22CdusQb4f9Rfaws',
      },
      post: { id: 't3_789', author: 't2_400' },
      source: RequestSource.USER_WEBBIT,
    };

    const result = contextFromRequestContext(reqCtx, undefined, {
      developerData: { score: 42 },
    });

    expect(result).toMatchInlineSnapshot(`
      {
        "appName": "test-app-123",
        "appSlug": "test-app-123",
        "appVersion": "1.0.0",
        "client": undefined,
        "clientData": undefined,
        "commentId": undefined,
        "loid": "NAntSOVzPGlf5ge0Z0UbDAz-5-r22CdusQb4f9Rfaws",
        "postAuthorId": "t2_400",
        "postData": {
          "score": 42,
        },
        "postId": "t3_789",
        "snoovatar": "https://avatar",
        "subredditId": "t5_123",
        "subredditName": "testSubreddit",
        "userId": "t2_456",
        "username": "testUser",
      }
    `);
  });

  test('handles logged out user', () => {
    const reqCtx: RequestContext = {
      app: {
        id: 'app123',
        name: 'test-app-123',
        version: '1.0.0',
        status: 1,
        slug: 'test-app-123',
      },
      subreddit: { id: 't5_123', name: 'testSubreddit' },
      post: { id: 't3_789', author: 't2_400' },
      user: {
        id: '',
        name: '',
        snoovatar: '',
        sessionId: '',
        devvitLoid: 'NAntSOVzPGlf5ge0Z0UbDAz-5-r22CdusQb4f9Rfaws',
      },
      source: RequestSource.USER_WEBBIT,
    };

    const result = contextFromRequestContext(reqCtx, undefined, undefined);

    expect(result.userId).toBeUndefined();
    expect(result.username).toBe('');
    expect(result.snoovatar).toBe('');
    expect(result.loid).toBe('NAntSOVzPGlf5ge0Z0UbDAz-5-r22CdusQb4f9Rfaws');
  });

  test('handles deleted or inactive post author', () => {
    const reqCtx: RequestContext = {
      app: {
        id: 'app123',
        name: 'test-app-123',
        version: '1.0.0',
        status: 1,
        slug: 'test-app-123',
      },
      subreddit: { id: 't5_123', name: 'testSubreddit' },
      post: { id: 't3_789', author: '' },
      user: {
        id: 't2_123',
        name: 'testUser',
        snoovatar: '',
        sessionId: '',
        devvitLoid: '',
      },
      source: RequestSource.USER_WEBBIT,
    };

    const result = contextFromRequestContext(reqCtx, undefined, undefined);

    expect(result.postId).toBe('t3_789');
    expect(result.postAuthorId).toBeUndefined();
  });
});

describe('contextFromWebViewContext()', () => {
  test('creates context from web view context', () => {
    const result = contextFromWebViewContext(
      {
        subredditId: 't5_123',
        subredditName: 'testSubreddit',
        userId: 't2_456',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_789',
      },
      undefined,
      { developerData: { score: 42 } }
    );

    expect(result).toMatchInlineSnapshot(`
      {
        "appName": "test-app-123",
        "appSlug": "test-app-123",
        "appVersion": "1.0.0",
        "client": undefined,
        "commentId": undefined,
        "loid": undefined,
        "postAuthorId": undefined,
        "postData": {
          "score": 42,
        },
        "postId": "t3_789",
        "snoovatar": undefined,
        "subredditId": "t5_123",
        "subredditName": "testSubreddit",
        "userId": "t2_456",
        "username": undefined,
      }
    `);
  });

  test('handles logged out user', () => {
    const result = contextFromWebViewContext(
      {
        subredditId: 't5_123',
        subredditName: 'testSubreddit',
        userId: '',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_789',
      },
      undefined,
      undefined
    );

    expect(result.userId).toBeUndefined();
  });
});

describe('initContext()', () => {
  afterEach(() => {
    delete (globalThis as { devvit?: DevvitGlobal }).devvit;
  });

  test('context is unpacked', async () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.CLIENT_UNSPECIFIED,
      postData: {
        developerData: {
          leaderboard: {
            topScore: 100,
            user: 'batman',
          },
        },
      },
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        userId: 't2_123',
        appName: 'test-app-123',
        appVersion: '1.2.3',
        postId: 't3_123',
      },
      webbitToken:
        'eyJhbGciOiJIUzI1NiIsImtpZCI6IjRkZjhhM2U1LTcwYmYtNWM5Zi05NzYwLTQyZGQ4ZWVjZmY1NyIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJkZXZ2aXQtZ2F0ZXdheS5zaGFubm9uLWZlbmcuc25vby5kZXYiLCJhdWQiOlsiODlkMjJiODAtNzljNi00NWJiLTk1ZDctZWY2YTlhOWVkMGQxLTEtMC0xLXdlYnZpZXcuZGV2dml0Lm5ldCJdLCJleHAiOjE3NTM0ODk5MDYsIm5iZiI6MTc1MzQwMzUwNiwiaWF0IjoxNzUzNDAzNTA2LCJqdGkiOiIyMTJmMmQ3OC1kZjUyLTRjYTMtODlkMi1jNGFlYzg3OTdjNjQiLCJkZXZ2aXQtcG9zdC1pZCI6InQzXzF3IiwiZGV2dml0LXBvc3QtZGF0YSI6eyJkZXZlbG9wZXJEYXRhIjp7ImxlYWRlcmJvYXJkIjp7InRvcFNjb3JlIjoxMDAsInVzZXIiOiJiYXRtYW4ifX19LCJkZXZ2aXQtdXNlci1pZCI6InQyXzEiLCJkZXZ2aXQtaW5zdGFsbGF0aW9uIjoiODlkMjJiODAtNzljNi00NWJiLTk1ZDctZWY2YTlhOWVkMGQxIn0.LQ_E9AFli0iIyRv01eL_qoNrBijfjoWOZOJkRzxSPlE',
    };

    initDevvitGlobal(
      { currentScript: null },
      { hash: `#${encodeURIComponent(JSON.stringify(bridge))}` },
      { name: '' }
    );

    expect(devvit.context).toMatchInlineSnapshot(`
      {
        "appName": "test-app-123",
        "appSlug": "test-app-123",
        "appVersion": "1.2.3",
        "client": undefined,
        "commentId": undefined,
        "loid": undefined,
        "postAuthorId": undefined,
        "postData": {
          "leaderboard": {
            "topScore": 100,
            "user": "batman",
          },
        },
        "postId": "t3_123",
        "snoovatar": undefined,
        "subredditId": "t5_123",
        "subredditName": "subredditName",
        "userId": "t2_123",
        "username": undefined,
      }
    `);
  });

  test('context is unpacked from Window.name', async () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.CLIENT_UNSPECIFIED,
      postData: {
        developerData: {
          leaderboard: {
            topScore: 100,
            user: 'batman',
          },
        },
      },
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        userId: 't2_123',
        appName: 'test-app-123',
        appVersion: '1.2.3',
        postId: 't3_123',
      },
      webbitToken:
        'eyJhbGciOiJIUzI1NiIsImtpZCI6IjRkZjhhM2U1LTcwYmYtNWM5Zi05NzYwLTQyZGQ4ZWVjZmY1NyIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJkZXZ2aXQtZ2F0ZXdheS5zaGFubm9uLWZlbmcuc25vby5kZXYiLCJhdWQiOlsiODlkMjJiODAtNzljNi00NWJiLTk1ZDctZWY2YTlhOWVkMGQxLTEtMC0xLXdlYnZpZXcuZGV2dml0Lm5ldCJdLCJleHAiOjE3NTM0ODk5MDYsIm5iZiI6MTc1MzQwMzUwNiwiaWF0IjoxNzUzNDAzNTA2LCJqdGkiOiIyMTJmMmQ3OC1kZjUyLTRjYTMtODlkMi1jNGFlYzg3OTdjNjQiLCJkZXZ2aXQtcG9zdC1pZCI6InQzXzF3IiwiZGV2dml0LXBvc3QtZGF0YSI6eyJkZXZlbG9wZXJEYXRhIjp7ImxlYWRlcmJvYXJkIjp7InRvcFNjb3JlIjoxMDAsInVzZXIiOiJiYXRtYW4ifX19LCJkZXZ2aXQtdXNlci1pZCI6InQyXzEiLCJkZXZ2aXQtaW5zdGFsbGF0aW9uIjoiODlkMjJiODAtNzljNi00NWJiLTk1ZDctZWY2YTlhOWVkMGQxIn0.LQ_E9AFli0iIyRv01eL_qoNrBijfjoWOZOJkRzxSPlE',
    };

    initDevvitGlobal(
      { currentScript: null },
      { hash: `#invalid` },
      { name: JSON.stringify(bridge) }
    );

    expect(devvit.context).toMatchInlineSnapshot(`
      {
        "appName": "test-app-123",
        "appSlug": "test-app-123",
        "appVersion": "1.2.3",
        "client": undefined,
        "commentId": undefined,
        "loid": undefined,
        "postAuthorId": undefined,
        "postData": {
          "leaderboard": {
            "topScore": 100,
            "user": "batman",
          },
        },
        "postId": "t3_123",
        "snoovatar": undefined,
        "subredditId": "t5_123",
        "subredditName": "subredditName",
        "userId": "t2_123",
        "username": undefined,
      }
    `);
  });

  test('userId is undefined for logged out users', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.2.3',
        postId: 't3_123',
        userId: '',
      },
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.context.userId).toBeUndefined();
  });

  test('signedRequestContext is decoded and used', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      signedRequestContext:
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJkZXZ2aXQiOnsiYXBwIjp7ImlkIjoiYXBwMTIzIiwibmFtZSI6InRlc3QtYXBwLXNsdWciLCJ2ZXJzaW9uIjoiMS4yLjMiLCJzdGF0dXMiOjEsInNsdWciOiJ0ZXN0LWFwcC1zbHVnIn0sInN1YnJlZGRpdCI6eyJpZCI6InQ1XzEyMyIsIm5hbWUiOiJzdWJyZWRkaXROYW1lIn0sInVzZXIiOnsiaWQiOiJ0Ml80NTYiLCJuYW1lIjoidXNlcm5hbWUiLCJzbm9vdmF0YXIiOiJodHRwczovL2ltYWdlIiwiZGV2dml0X2xvaWQiOiJsb2lkLWZyb20tand0LXNuYWtlIn0sInBvc3QiOnsiaWQiOiJ0M183ODkiLCJhdXRob3IiOiJ0Ml80MDAifX0sImlzcyI6InRlc3QifQ.signature',
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.context).toMatchInlineSnapshot(`
      {
        "appName": "test-app-slug",
        "appSlug": "test-app-slug",
        "appVersion": "1.2.3",
        "client": undefined,
        "clientData": undefined,
        "commentId": undefined,
        "loid": "loid-from-jwt-snake",
        "postAuthorId": "t2_400",
        "postData": undefined,
        "postId": "t3_789",
        "snoovatar": "https://image",
        "subredditId": "t5_123",
        "subredditName": "subredditName",
        "userId": "t2_456",
        "username": "username",
      }
    `);
  });

  test('signedRequestContext is preferred', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      signedRequestContext:
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJkZXZ2aXQiOnsiYXBwIjp7ImlkIjoiYXBwMTIzIiwibmFtZSI6ImZyb21Kd3QiLCJ2ZXJzaW9uIjoiMi4wLjAiLCJzdGF0dXMiOjEsInNsdWciOiJmcm9tSnd0In0sInN1YnJlZGRpdCI6eyJpZCI6InQ1XzEyMyIsIm5hbWUiOiJmcm9tSnd0In0sInVzZXIiOnsiaWQiOiJ0Ml80NTYifSwicG9zdCI6eyJpZCI6InQzXzc4OSIsImF1dGhvciI6InQyXzQwMCJ9fSwiaXNzIjoidGVzdCJ9.signature',
      webViewContext: {
        subredditId: 't5_999',
        subredditName: 'fromContext',
        appName: 'fromContext',
        appVersion: '0.0.1',
        postId: 't3_999',
        userId: 't2_999',
      },
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.context).toMatchInlineSnapshot(`
      {
        "appName": "fromJwt",
        "appSlug": "fromJwt",
        "appVersion": "2.0.0",
        "client": undefined,
        "clientData": undefined,
        "commentId": undefined,
        "loid": undefined,
        "postAuthorId": "t2_400",
        "postData": undefined,
        "postId": "t3_789",
        "snoovatar": undefined,
        "subredditId": "t5_123",
        "subredditName": "fromJwt",
        "userId": "t2_456",
        "username": undefined,
      }
    `);
  });

  test('share parameter is set', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      shareParam: { path: '', params: {}, hash: '', userData: 'shareData' },
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.share).toStrictEqual({ userData: 'shareData' });
  });

  test('adPayload is set', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      adPayload: { data: { clickUrl: 'https://example.com' } },
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.adPayload).toStrictEqual({ data: { clickUrl: 'https://example.com' } });
  });

  test('webViewMode is set', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      viewMode: WebViewImmersiveMode.INLINE_MODE,
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.webViewMode).toBe(WebViewImmersiveMode.INLINE_MODE);
  });

  test('experiments is exposed from featureConfig', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      webViewClientData: {
        appConfig: { entrypoints: { default: 'index.html' } },
        featureConfig: { experiments: { new_scoring: 'enabled', beta_feature: 'v2' } },
      },
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.experiments).toStrictEqual({
      new_scoring: 'enabled',
      beta_feature: 'v2',
    });
  });

  test('experiments falls back to an empty map when featureConfig omits it', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      webViewClientData: { appConfig: { entrypoints: { default: 'index.html' } } },
      webbitToken: noWebbitToken,
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.experiments).toStrictEqual({});
  });

  test('token uses signedRequestContext when available', () => {
    const signedRequestContext =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhcHAiOnsibmFtZSI6ImFwcCJ9fQ.test';
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      signedRequestContext,
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      webbitToken: 'webbitToken',
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.token).toBe(signedRequestContext);
  });

  test('appPermissionState is suppressed on old Android versions', () => {
    // test with newer Android version (2026)
    initDevvitGlobal(
      { currentScript: null },
      { hash: '' },
      {
        name: JSON.stringify({
          devvitDebug: '',
          client: Client.ANDROID,
          nativeVersion: { yyyy: 2026, release: 5, attempt: 0, number: 2605000 },
          webViewContext: {
            subredditId: 't5_123',
            subredditName: 'subredditName',
            appName: 'test-app-123',
            appVersion: '1.0.0',
            postId: 't3_123',
            userId: 't2_123',
          },
          webbitToken: noWebbitToken,
          appPermissionState: {
            consentStatus: ConsentStatus.GRANTED,
            requestedScopes: [Scope.SUBMIT_POST],
            grantedScopes: [Scope.SUBMIT_POST],
          },
        }),
      }
    );

    expect(devvit.appPermissionState).toBeUndefined();

    // test with very old Android version (2025)
    initDevvitGlobal(
      { currentScript: null },
      { hash: '' },
      {
        name: JSON.stringify({
          devvitDebug: '',
          client: Client.ANDROID,
          nativeVersion: { yyyy: 2025, release: 10, attempt: 0, number: 0 },
          webViewContext: {
            subredditId: 't5_123',
            subredditName: 'subredditName',
            appName: 'test-app-123',
            appVersion: '1.0.0',
            postId: 't3_123',
            userId: 't2_123',
          },
          webbitToken: noWebbitToken,
          appPermissionState: {
            consentStatus: ConsentStatus.GRANTED,
            requestedScopes: [Scope.SUBMIT_POST],
            grantedScopes: [Scope.SUBMIT_POST],
          },
        }),
      }
    );

    expect(devvit.appPermissionState).toBeUndefined();
  });

  test('appPermissionState is preserved on new Android versions', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.ANDROID,
      nativeVersion: { yyyy: 2026, release: 6, attempt: 0, number: 2606000 },
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      webbitToken: noWebbitToken,
      appPermissionState: {
        consentStatus: ConsentStatus.GRANTED,
        requestedScopes: [Scope.SUBMIT_POST],
        grantedScopes: [Scope.SUBMIT_POST],
      },
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.appPermissionState).toBeDefined();
  });

  test('appPermissionState is preserved on iOS', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.IOS,
      nativeVersion: { yyyy: 2025, release: 10, attempt: 0, number: 0 },
      webViewContext: {
        subredditId: 't5_123',
        subredditName: 'subredditName',
        appName: 'test-app-123',
        appVersion: '1.0.0',
        postId: 't3_123',
        userId: 't2_123',
      },
      webbitToken: noWebbitToken,
      appPermissionState: {
        consentStatus: ConsentStatus.GRANTED,
        requestedScopes: [Scope.SUBMIT_POST],
        grantedScopes: [Scope.SUBMIT_POST],
      },
    };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, { name: JSON.stringify(bridge) });

    expect(devvit.appPermissionState).toBeDefined();
  });
});

describe('getClient()', () => {
  test('Android client', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.ANDROID,
      nativeVersion: { yyyy: 2025, release: 10, attempt: 0, number: 1234 },
      webbitToken: noWebbitToken,
    };
    const result = getClient(bridge);
    expect(result).toMatchInlineSnapshot(`
      {
        "name": "ANDROID",
        "version": {
          "attempt": 0,
          "number": 1234,
          "release": 10,
          "yyyy": 2025,
        },
      }
    `);
  });

  test('iOS client', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.IOS,
      nativeVersion: { yyyy: 2025, release: 10, attempt: 0, number: 1234 },
      webbitToken: noWebbitToken,
    };
    const result = getClient(bridge);
    expect(result).toMatchInlineSnapshot(`
      {
        "name": "IOS",
        "version": {
          "attempt": 0,
          "number": 1234,
          "release": 10,
          "yyyy": 2025,
        },
      }
    `);
  });

  test('undefined for non-mobile clients', () => {
    const bridge: BridgeContext = {
      devvitDebug: '',
      client: Client.SHREDDIT,
      webbitToken: noWebbitToken,
    };
    const result = getClient(bridge);
    expect(result).toBeUndefined();
  });
});

describe('updateConsentStatus()', () => {
  beforeEach(() => {
    globalThis.devvit = {
      appPermissionState: {
        consentStatus: ConsentStatus.CONSENT_STATUS_UNKNOWN,
        requestedScopes: [],
        grantedScopes: [],
      },
    } as unknown as DevvitGlobal;
  });

  afterEach(() => {
    delete (globalThis as { devvit?: DevvitGlobal }).devvit;
  });

  test('updates consentStatus when appPermissionState exists', () => {
    updateConsentStatus(ConsentStatus.GRANTED);
    expect(globalThis.devvit.appPermissionState?.consentStatus).toBe(ConsentStatus.GRANTED);
  });

  test('does nothing when appPermissionState is missing', () => {
    (globalThis as { devvit: DevvitGlobal }).devvit.appPermissionState = undefined;
    updateConsentStatus(ConsentStatus.REVOKED);
    expect(globalThis.devvit.appPermissionState).toBeUndefined();
  });
});

describe('launch timestamp', () => {
  const clients = [
    Client.SHREDDIT,
    Client.ANDROID,
    Client.IOS,
    Client.CLIENT_UNSPECIFIED,
    undefined,
    99,
  ];
  const makeBridge = (): BridgeContext & { futureField: { enabled: boolean } } => ({
    client: Client.SHREDDIT,
    devvitDebug: 'debug-data',
    startTime: 1000,
    signedRequestContext: `header.${btoa(
      JSON.stringify({
        devvit: {
          app: { id: 'app-id', name: 'test-app', slug: 'test-app', version: '1.0.0' },
          installation: { id: 'installation-id' },
        },
      })
    )}.signature`,
    webbitToken: noWebbitToken,
    postData: { developerData: { score: 42 } },
    shareParam: { userData: 'shared-data', path: '', params: {}, hash: '' },
    webViewClientData: {
      appConfig: { entrypoints: { default: 'https://app.example/index.html' } },
      featureConfig: { experiments: { example: 'enabled' } },
    },
    appPermissionState: {
      consentStatus: ConsentStatus.GRANTED,
      grantedScopes: [],
      requestedScopes: [],
    },
    viewMode: WebViewImmersiveMode.INLINE_MODE,
    futureField: { enabled: true },
  });

  afterEach(() => {
    delete (globalThis as { devvit?: DevvitGlobal }).devvit;
  });

  test.each(clients)(
    'consumes the launch timestamp once and preserves other fields (client: %s)',
    (client) => {
      vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
        { type: 'navigate' } as PerformanceNavigationTiming,
      ]);
      const bridge = { ...makeBridge(), client };
      const window = { name: JSON.stringify(bridge) };
      const { startTime, ...persistedContext } = getBridgeContext(window.name, '');

      initDevvitGlobal({ currentScript: null }, { hash: '' }, window);

      expect(devvit.startTime).toBe(startTime);
      expect(devvit.token).toBe(bridge.signedRequestContext);
      expect(getBridgeContext(window.name, '')).toStrictEqual(persistedContext);

      initDevvitGlobal({ currentScript: null }, { hash: '' }, window);

      expect(devvit.startTime).toBeUndefined();
      expect(getBridgeContext(window.name, '')).toStrictEqual(persistedContext);
    }
  );

  test('preserves the first launch time when navigation timing is unavailable', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([]);
    const window = { name: JSON.stringify(makeBridge()) };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, window);

    expect(devvit.startTime).toBe(1000);
    expect(getBridgeContext(window.name, '').startTime).toBeUndefined();
  });

  test.each(clients)(
    'does not reuse launch time on the first patched reload of an older document (client: %s)',
    (client) => {
      vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
        { type: 'reload' } as PerformanceNavigationTiming,
      ]);
      const window = { name: JSON.stringify({ ...makeBridge(), client }) };

      initDevvitGlobal({ currentScript: null }, { hash: '' }, window);

      expect(devvit.startTime).toBeUndefined();
      expect(devvit.context.appSlug).toBe('test-app');
      expect(getBridgeContext(window.name, '').startTime).toBeUndefined();
    }
  );

  test('does not reuse launch time across repeated document bootstraps', () => {
    const window = { name: JSON.stringify(makeBridge()) };
    initDevvitGlobal({ currentScript: null }, { hash: '' }, window);
    const { startTime, ...initialGlobal } = devvit;
    expect(startTime).toBe(1000);

    for (let document = 0; document < 2; document++) {
      initDevvitGlobal({ currentScript: null }, { hash: '' }, window);

      expect(devvit).toStrictEqual({ ...initialGlobal, startTime: undefined });
    }
  });

  test('accepts a fresh launch timestamp supplied for a new iframe', () => {
    const firstWindow = { name: JSON.stringify(makeBridge()) };
    initDevvitGlobal({ currentScript: null }, { hash: '' }, firstWindow);
    const nextWindow = { name: JSON.stringify({ ...makeBridge(), startTime: 2000 }) };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, nextWindow);

    expect(devvit.startTime).toBe(2000);
    expect(getBridgeContext(nextWindow.name, '').startTime).toBeUndefined();
  });

  test('leaves hash context transport unchanged', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type: 'reload' } as PerformanceNavigationTiming,
    ]);
    const location = { hash: `#${encodeURIComponent(JSON.stringify(makeBridge()))}` };
    const originalHash = location.hash;
    const window = { name: '' };

    initDevvitGlobal({ currentScript: null }, location, window);
    initDevvitGlobal({ currentScript: null }, location, window);

    expect(window.name).toBe('');
    expect(location.hash).toBe(originalHash);
    expect(devvit.startTime).toBe(1000);
  });

  test('does not rewrite a context without a launch timestamp', () => {
    const name = JSON.stringify({ ...makeBridge(), startTime: undefined }, null, 2);
    const window = { name };

    initDevvitGlobal({ currentScript: null }, { hash: '' }, window);

    expect(window.name).toBe(name);
    expect(devvit.startTime).toBeUndefined();
  });

  test('preserves launch time when context initialization fails', () => {
    const name = JSON.stringify({ ...makeBridge(), signedRequestContext: 'invalid' });
    const window = { name };

    expect(() => initDevvitGlobal({ currentScript: null }, { hash: '' }, window)).toThrow(
      'token decode failure'
    );

    expect(window.name).toBe(name);
  });
});
