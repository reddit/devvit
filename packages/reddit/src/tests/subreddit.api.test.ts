import { HighlightedPostLabel } from '@devvit/protos/json/devvit/plugin/redditapi/common/common_msg.js';
import type { SubredditAboutResponse_AboutData } from '@devvit/protos/json/devvit/plugin/redditapi/subreddits/subreddits_msg.js';
// eslint-disable-next-line no-restricted-imports
import type { Listing } from '@devvit/protos/types/devvit/plugin/redditapi/common/common_msg.js';
import { context } from '@devvit/server';
import { RichTextBuilder } from '@devvit/shared-types/richtext/RichTextBuilder.js';
import { describe, expect, test, vi } from 'vitest';

import { AboutLocations, Subreddit } from '../models/Subreddit.js';
import { RedditClient } from '../RedditClient.js';
import { redditApiPlugins } from './utils/redditApiPluginsMock.js';
import { runWithTestContext } from './utils/runWithTestContext.js';
import { userActionsPlugin } from './utils/userActionsPluginMock.js';

vi.mock('../plugin.js', () => {
  return {
    getRedditApiPlugins: () => redditApiPlugins,
    getUserActionsPlugin: () => userActionsPlugin,
  };
});

vi.mock('../common.js', () => {
  return {
    assertUserScope: vi.fn(),
    RunAs: {
      APP: 0,
      USER: 1,
      UNSPECIFIED: 2,
    },
  };
});

function createTestSub(options: Partial<SubredditAboutResponse_AboutData>): Subreddit {
  return new Subreddit({
    id: 'someId',
    displayName: 'askReddit',
    subredditType: 'public',
    createdUtc: Date.parse('2022-01-03'),
    lang: 'en',
    allowedMediaInComments: [],
    userFlairRichtext: [],
    submissionType: 'any',
    ...options,
  });
}

describe('Subreddit API', () => {
  const redditAPI = new RedditClient();
  const username = 'unusual_setup';
  const subredditId = 't5_abc123';

  const mockListingWithPostsAndComments: Listing = {
    kind: 'Listing',
    data: {
      children: [
        {
          kind: 't1',
          data: {
            id: 'abc123',
            body: 'This is a comment',
            createdUtc: Date.parse('2022-01-01'),
            author: username,
            parentId: 't3_abc123',
            subreddit: 'pics',
            subredditId: subredditId,
            linkId: 't3_abc123',
            permalink: 'permalink://',
            allAwardings: [],
            authorFlairRichtext: [],
            awarders: [],
            treatmentTags: [],
            modPermissions: [],
            linkFlairRichtext: [],
            spoiler: false,
            modReports: [],
            userReports: [],
            gallery: [],
          },
        },
        {
          kind: 't3',
          data: {
            id: 'abc123',
            title: 'This is a post',
            createdUtc: Date.parse('2022-01-02'),
            author: username,
            subreddit: 'pics',
            subredditId: subredditId,
            url: 'url://',
            permalink: 'permalink://',
            removed: true,
            removedBy: 'spez',
            removedByCategory: 'moderator',
            allAwardings: [],
            authorFlairRichtext: [],
            awarders: [],
            treatmentTags: [],
            modPermissions: [],
            linkFlairRichtext: [],
            spoiler: false,
            modReports: [],
            userReports: [],
            gallery: [],
          },
        },
      ],
    },
  };

  test('community highlight methods', async () => {
    const subreddit = createTestSub({ id: 'abc123' });
    const getHighlights = redditApiPlugins.Subreddits.GetHighlightedPosts;
    const reorderHighlights = redditApiPlugins.Subreddits.ReorderHighlightedPosts;
    const expiresAt = 1_788_956_096;

    getHighlights.mockResolvedValueOnce({
      highlightedPosts: [
        {
          postId: 't3_first',
          expiresAt,
          label: HighlightedPostLabel.EVENT,
        },
        { postId: 't3_second' },
      ],
    });
    reorderHighlights.mockResolvedValueOnce({});

    await runWithTestContext(async () => {
      await expect(subreddit.getHighlightedPosts()).resolves.toEqual([
        {
          postId: 't3_first',
          highlightedUntil: new Date(expiresAt * 1000),
          highlightLabel: 'EVENT',
        },
        { postId: 't3_second' },
      ]);
      expect(getHighlights).toHaveBeenCalledWith({ subredditId: 't5_abc123' }, context.metadata);

      await subreddit.reorderHighlightedPosts(['t3_second', 't3_first']);
      expect(reorderHighlights).toHaveBeenCalledWith(
        {
          subredditId: 't5_abc123',
          postIdsHighlightOrder: ['t3_second', 't3_first'],
        },
        context.metadata
      );
    });
  });

  describe('community status methods', () => {
    const expiresAt = 1_788_956_096;
    const richtext = '{"document":[{"e":"par","c":[{"e":"text","t":"Game day"}]}]}';

    test.each([
      {
        name: 'status with description and expiration',
        status: { emojiName: 'snoo_smile', richtextJson: richtext, expiresAt },
        want: { emojiName: 'snoo_smile', richtext, expiresAt: new Date(expiresAt * 1000) },
      },
      {
        name: 'status with only an emoji',
        status: { emojiName: 'snoo_smile' },
        want: { emojiName: 'snoo_smile' },
      },
      { name: 'no status', status: undefined, want: undefined },
    ])('getCommunityStatus: $name', async ({ status, want }) => {
      const subreddit = createTestSub({ id: 'abc123' });
      const getStatus = redditApiPlugins.Subreddits.GetCommunityStatus;
      getStatus.mockResolvedValueOnce({ status });

      await runWithTestContext(async () => {
        await expect(subreddit.getCommunityStatus()).resolves.toEqual(want);
        expect(getStatus).toHaveBeenCalledWith({ subredditId: 't5_abc123' }, context.metadata);
      });
    });

    test.each([
      {
        name: 'plain text is sent as a rich text paragraph',
        options: {
          emojiName: 'snoo_smile',
          text: 'Game day',
          expiresAt: new Date(expiresAt * 1000),
        },
        want: { emojiName: 'snoo_smile', richtextJson: richtext, expiresAt },
      },
      {
        name: 'rich text builder is serialized',
        options: {
          emojiName: 'snoo_smile',
          richtext: new RichTextBuilder().paragraph((paragraph) => {
            paragraph.text({ text: 'Game day' });
          }),
        },
        want: { emojiName: 'snoo_smile', richtextJson: richtext, expiresAt: undefined },
      },
      {
        name: 'emoji only',
        options: { emojiName: 'snoo_smile' },
        want: { emojiName: 'snoo_smile', richtextJson: undefined, expiresAt: undefined },
      },
    ])('setCommunityStatus: $name', async ({ options, want }) => {
      const subreddit = createTestSub({ id: 'abc123' });
      const setStatus = redditApiPlugins.Subreddits.SetCommunityStatus;
      setStatus.mockResolvedValueOnce({});

      await runWithTestContext(async () => {
        await subreddit.setCommunityStatus(options);
        expect(setStatus).toHaveBeenCalledWith(
          { subredditId: 't5_abc123', ...want },
          context.metadata
        );
      });
    });

    test('setCommunityStatus rejects both text and richtext', async () => {
      const subreddit = createTestSub({ id: 'abc123' });
      const setStatus = redditApiPlugins.Subreddits.SetCommunityStatus;

      await runWithTestContext(async () => {
        await expect(
          subreddit.setCommunityStatus({
            emojiName: 'snoo_smile',
            text: 'Game day',
            richtext: JSON.parse(richtext),
          })
        ).rejects.toThrow('text or richtext, not both');
        expect(setStatus).not.toHaveBeenCalled();
      });
    });

    test('clearCommunityStatus', async () => {
      const subreddit = createTestSub({ id: 'abc123' });
      const deleteStatus = redditApiPlugins.Subreddits.DeleteCommunityStatus;
      deleteStatus.mockResolvedValueOnce({});

      await runWithTestContext(async () => {
        await subreddit.clearCommunityStatus();
        expect(deleteStatus).toHaveBeenCalledWith({ subredditId: 't5_abc123' }, context.metadata);
      });
    });
  });

  describe('RedditClient:Subreddit', () => {
    test('getCommentsAndPostsByUser()', async () => {
      const spyPlugin = redditApiPlugins.Users.UserWhere;
      spyPlugin.mockImplementationOnce(async () => mockListingWithPostsAndComments);

      await runWithTestContext(async () => {
        const result = redditAPI.getCommentsAndPostsByUser({
          username,
        });

        const items = await result.all();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            after: undefined,
            before: undefined,
            limit: 100,
            more: undefined,
            username: 'unusual_setup',
            where: 'overview',
          },
          context.metadata
        );

        expect(items).toMatchSnapshot();
      });
    });

    test('getSubredditRemovalReasons()', async () => {
      const removalReasonId = 'uuid-abc';
      const spyPlugin = redditApiPlugins.Subreddits.SubredditGetRemovalReasons;
      spyPlugin.mockImplementationOnce(async () => {
        return {
          data: {
            [removalReasonId]: {
              id: removalReasonId,
              title: 'Spam',
              message: 'This is spam!',
            },
          },
          order: [removalReasonId],
        };
      });

      await runWithTestContext(async () => {
        const result = await redditAPI.getSubredditRemovalReasons('askReddit');

        expect(spyPlugin).toHaveBeenCalledWith({ subreddit: 'askReddit' }, context.metadata);
        expect(result).toHaveLength(1);
        expect(result[0].id).toBe(removalReasonId);
        expect(result[0].title).toBe('Spam');
        expect(result[0].message).toBe('This is spam!');
      });
    });

    test('addSubredditRemovalReason()', async () => {
      const spyPlugin = redditApiPlugins.Subreddits.SubredditAddRemovalReason;
      spyPlugin.mockImplementationOnce(async () => {
        return {
          id: 'uuid-abc',
        };
      });

      await runWithTestContext(async () => {
        const result = await redditAPI.addSubredditRemovalReason('askReddit', {
          title: 'Spam',
          message: 'This is spam!',
        });

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            message: 'This is spam!',
            subreddit: 'askReddit',
            title: 'Spam',
          },
          context.metadata
        );

        expect(result).toEqual('uuid-abc');
      });
    });

    test('updateSubredditRemovalReason()', async () => {
      const spyPlugin = redditApiPlugins.Subreddits.SubredditUpdateRemovalReason;
      spyPlugin.mockImplementationOnce(async () => undefined);

      await runWithTestContext(async () => {
        await redditAPI.updateSubredditRemovalReason('askReddit', 'uuid-abc', {
          title: 'Spam',
          message: 'This post was removed for spam.',
        });

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            subreddit: 'askReddit',
            reasonId: 'uuid-abc',
            title: 'Spam',
            message: 'This post was removed for spam.',
          },
          context.metadata
        );
      });
    });

    test('deleteSubredditRemovalReason()', async () => {
      const spyPlugin = redditApiPlugins.Subreddits.SubredditDeleteRemovalReason;
      spyPlugin.mockImplementationOnce(async () => undefined);

      await runWithTestContext(async () => {
        await redditAPI.deleteSubredditRemovalReason('askReddit', 'uuid-abc');

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            subreddit: 'askReddit',
            reasonId: 'uuid-abc',
          },
          context.metadata
        );
      });
    });

    test('removal reason methods accept subredditName with optional r/ prefix', async () => {
      const getSpy = redditApiPlugins.Subreddits.SubredditGetRemovalReasons;
      getSpy.mockImplementationOnce(async () => ({ data: {}, order: [] }));

      await runWithTestContext(async () => {
        await redditAPI.getSubredditRemovalReasons('r/askReddit');
        expect(getSpy).toHaveBeenCalledWith({ subreddit: 'askReddit' }, context.metadata);
      });
    });

    test('subreddit instance getRemovalReasons()', async () => {
      const subreddit = createTestSub({ name: 'askReddit' });
      const spyPlugin = redditApiPlugins.Subreddits.SubredditGetRemovalReasons;
      const removalReasonId = 'uuid-abc';
      spyPlugin.mockImplementationOnce(async () => ({
        data: {
          [removalReasonId]: {
            id: removalReasonId,
            title: 'Spam',
            message: 'This is spam!',
          },
        },
        order: [removalReasonId],
      }));

      await runWithTestContext(async () => {
        const result = await subreddit.getRemovalReasons();

        expect(spyPlugin).toHaveBeenCalledWith({ subreddit: 'askReddit' }, context.metadata);
        expect(result).toHaveLength(1);
        expect(result[0].id).toBe(removalReasonId);
        expect(result[0].title).toBe('Spam');
      });
    });

    test('subreddit instance addRemovalReason()', async () => {
      const subreddit = createTestSub({ name: 'askReddit' });
      const spyPlugin = redditApiPlugins.Subreddits.SubredditAddRemovalReason;
      spyPlugin.mockImplementationOnce(async () => ({ id: 'uuid-xyz' }));

      await runWithTestContext(async () => {
        const id = await subreddit.addRemovalReason({
          title: 'Spam',
          message: 'This is spam!',
        });

        expect(spyPlugin).toHaveBeenCalledWith(
          { subreddit: 'askReddit', title: 'Spam', message: 'This is spam!' },
          context.metadata
        );
        expect(id).toBe('uuid-xyz');
      });
    });

    test('Subreddit updateRemovalReason() and deleteRemovalReason()', async () => {
      const subreddit = createTestSub({ name: 'askReddit' });
      const getSpy = redditApiPlugins.Subreddits.SubredditGetRemovalReasons;
      const updateSpy = redditApiPlugins.Subreddits.SubredditUpdateRemovalReason;
      const deleteSpy = redditApiPlugins.Subreddits.SubredditDeleteRemovalReason;
      const removalReasonId = 'uuid-abc';
      getSpy.mockImplementationOnce(async () => ({
        data: {
          [removalReasonId]: {
            id: removalReasonId,
            title: 'Spam',
            message: 'Original',
          },
        },
        order: [removalReasonId],
      }));
      updateSpy.mockImplementationOnce(async () => undefined);
      deleteSpy.mockImplementationOnce(async () => undefined);

      await runWithTestContext(async () => {
        const reasons = await subreddit.getRemovalReasons();
        const reason = reasons[0];

        await subreddit.updateRemovalReason(reason.id, {
          title: 'Spam',
          message: 'Updated message.',
        });
        expect(updateSpy).toHaveBeenCalledWith(
          {
            subreddit: 'askReddit',
            reasonId: removalReasonId,
            title: 'Spam',
            message: 'Updated message.',
          },
          context.metadata
        );

        await subreddit.deleteRemovalReason(reason.id);
        expect(deleteSpy).toHaveBeenCalledWith(
          { subreddit: 'askReddit', reasonId: removalReasonId },
          context.metadata
        );
      });
    });

    test.each([
      { description: undefined, descriptionHtml: undefined },
      { description: '', descriptionHtml: '' },
      { description: 'Be kind', descriptionHtml: undefined },
      { description: undefined, descriptionHtml: '<p>Be kind</p>' },
    ])('getRules() with optional descriptions: %j', async (optionalDescriptions) => {
      const subreddit = createTestSub({ name: 'askReddit' });
      const spyPlugin = redditApiPlugins.Subreddits.SubredditAboutRules;
      spyPlugin.mockImplementationOnce(async () => ({
        rules: [
          {
            shortName: 'No spam',
            description: 'No spammy posts',
            kind: 'link',
            violationReason: 'Spam',
            priority: 0,
            createdUtc: 1773419801,
            descriptionHtml: '<p>No spammy posts</p>',
          },
          {
            shortName: 'Be kind',
            kind: 'all',
            priority: 1,
            createdUtc: 1773419801,
            ...optionalDescriptions,
          },
        ],
      }));

      await runWithTestContext(async () => {
        const rules = await subreddit.getRules();

        expect(spyPlugin).toHaveBeenCalledWith({ subreddit: 'askReddit' }, context.metadata);
        expect(rules).toHaveLength(2);
        expect(rules[0].shortName).toBe('No spam');
        expect(rules[0].description).toBe('No spammy posts');
        expect(rules[0].descriptionHtml).toBe('<p>No spammy posts</p>');
        expect(rules[1].shortName).toBe('Be kind');
        expect(rules[1].description).toBe(optionalDescriptions.description ?? '');
        expect(rules[1].descriptionHtml).toBe(optionalDescriptions.descriptionHtml ?? '');
      });
    });

    test.each([
      { options: { description: 'No spammy posts' }, expectedDescription: 'No spammy posts' },
      { options: { description: '' }, expectedDescription: '' },
      { options: {}, expectedDescription: '' },
    ])('createRule() with options $options', async ({ options, expectedDescription }) => {
      const subreddit = createTestSub({ name: 'askReddit' });
      const spyPlugin = redditApiPlugins.Subreddits.AddSubredditRule;
      spyPlugin.mockImplementationOnce(async () => ({}));

      await runWithTestContext(async () => {
        await subreddit.createRule({
          ...options,
          kind: 'link',
          shortName: 'No spam',
        });

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            r: 'askReddit',
            description: expectedDescription,
            kind: 'link',
            shortName: 'No spam',
            violationReason: '',
          },
          context.metadata
        );
      });
    });

    test('subscribe()', async () => {
      const subreddit = new Subreddit({
        id: subredditId,
        displayName: 'askReddit',
        subredditType: 'public',
        createdUtc: Date.parse('2022-01-03'),
        lang: 'en',
        allowedMediaInComments: [],
        userFlairRichtext: [],
        submissionType: 'any',
      });
      vi.spyOn(Subreddit, 'getFromMetadata').mockImplementationOnce(async () => {
        return subreddit;
      });

      const spyPlugin = redditApiPlugins.Subreddits.Subscribe;
      spyPlugin.mockImplementationOnce(async () => {
        return {};
      });

      await runWithTestContext(async () => {
        await redditAPI.subscribeToCurrentSubreddit();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            action: 'sub',
            actionSource: '',
            srName: 'askReddit',
            sr: '',
            skipInitialDefaults: true,
          },
          context.metadata
        );
      });
    });

    test('unsubscribe()', async () => {
      const subreddit = new Subreddit({
        id: subredditId,
        displayName: 'askReddit',
        subredditType: 'public',
        createdUtc: Date.parse('2022-01-03'),
        lang: 'en',
        allowedMediaInComments: [],
        userFlairRichtext: [],
        submissionType: 'any',
      });
      vi.spyOn(Subreddit, 'getFromMetadata').mockImplementationOnce(async () => {
        return subreddit;
      });

      const spyPlugin = redditApiPlugins.Subreddits.Subscribe;
      spyPlugin.mockImplementationOnce(async () => {
        return {};
      });

      await runWithTestContext(async () => {
        await redditAPI.unsubscribeFromCurrentSubreddit();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            action: 'unsub',
            actionSource: '',
            srName: 'askReddit',
            sr: '',
            skipInitialDefaults: false,
          },
          context.metadata
        );
      });
    });
  });

  describe('Subreddit api model', () => {
    test('updateSettings() sends only the settings being changed', async () => {
      const subreddit = createTestSub({
        title: 'Old title',
        restrictPosting: false,
        allowImages: true,
        communityIcon: 'https://styles.redditmedia.com/old.png',
      });
      const spyPlugin = redditApiPlugins.Subreddits.UpdateSubredditSettings;
      spyPlugin.mockResolvedValueOnce({});

      await runWithTestContext(async () => {
        await subreddit.updateSettings({
          title: 'New title',
          restrictPosting: true,
          allowImages: false,
          allowedPostType: 'self',
          allowedMediaInComments: ['giphy', 'static'],
          // @ts-expect-error communityIcon can't be updated through the settings API, so the type
          // rejects it and untyped callers have it dropped.
          communityIcon: 'https://i.redd.it/new.png',
        });

        // toHaveBeenCalledWith treats undefined fields as absent, so any other field with a value
        // (e.g. a reset `false` or `''`) fails this assertion.
        expect(spyPlugin).toHaveBeenCalledWith(
          {
            sr: 't5_someId',
            title: 'New title',
            restrictPosting: true,
            allowImages: false,
            linkType: 'self',
            commentContributionSettings: { allowedMediaTypes: ['giphy', 'static'] },
          },
          context.metadata
        );
      });

      expect(subreddit.title).toBe('New title');
      expect(subreddit.settings).toMatchObject({
        restrictPosting: true,
        allowImages: false,
        allowedPostType: 'self',
        allowedMediaInComments: ['giphy', 'static'],
        communityIcon: 'https://styles.redditmedia.com/old.png',
      });
    });

    test('searchPosts()', async () => {
      const subreddit = createTestSub({ displayName: 'askReddit' });
      const spyPlugin = redditApiPlugins.Listings.SearchPosts;
      spyPlugin.mockResolvedValueOnce({ data: { children: [] } });

      await runWithTestContext(async () => {
        await subreddit.searchPosts({ query: 'cats' }).get(1);

        expect(spyPlugin).toHaveBeenLastCalledWith(
          expect.objectContaining({
            q: 'cats',
            restrictSr: true,
            subreddit: 'askReddit',
          }),
          context.metadata
        );
      });
    });

    test('getCommentsAndPostsByIds()', async () => {
      const subreddit = new Subreddit({
        id: subredditId,
        displayName: 'askReddit',
        subredditType: 'public',
        createdUtc: Date.parse('2022-01-03'),
        lang: 'en',
        allowedMediaInComments: [],
        userFlairRichtext: [],
        submissionType: 'any',
      });

      const spyPlugin = redditApiPlugins.LinksAndComments.Info;
      spyPlugin.mockImplementationOnce(async () => mockListingWithPostsAndComments);

      await runWithTestContext(async () => {
        const listing = subreddit.getCommentsAndPostsByIds(['t3_abc123', 't1_xyz123']);
        const items = await listing.all();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            subreddits: ['t5_t5_abc123'],
            thingIds: ['t3_abc123', 't1_xyz123'],
          },
          context.metadata
        );

        expect(items).toMatchSnapshot();
      });
    });

    test('getUserFlair()', async () => {
      const subredditName = 'askReddit';
      const subreddit = createTestSub({ name: subredditName });

      const mockUserFliar = {
        flairCssClass: undefined,
        flairText: 'Moderator',
        user: username,
      };

      const mockFlairListResponse = {
        users: [mockUserFliar],
      };

      const spyPlugin = redditApiPlugins.Flair.FlairList;
      spyPlugin.mockImplementationOnce(async () => mockFlairListResponse);

      await runWithTestContext(async () => {
        const response = await subreddit.getUserFlair();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            subreddit: subredditName,
          },
          context.metadata
        );

        expect(response.users).toEqual([
          {
            flairCssClass: mockUserFliar.flairCssClass,
            user: mockUserFliar.user,
            flairText: mockUserFliar.flairText,
          },
        ]);
      });
    });

    test('getUserFlair({ usernames: ["user1, user2"] })', async () => {
      const subredditName = 'askReddit';
      const subreddit = createTestSub({ name: subredditName });

      const mockUserFliar1 = {
        flairCssClass: undefined,
        flairText: 'Moderator',
        user: 'user1',
      };

      const mockUserFliar2 = {
        flairCssClass: undefined,
        flairText: 'Moderator',
        user: 'user2',
      };

      const spyPlugin = redditApiPlugins.Flair.FlairList;
      spyPlugin.mockImplementation(async ({ name }) => ({
        users: [
          {
            flairCssClass: undefined,
            flairText: 'Moderator',
            user: name,
          },
        ],
      }));

      await runWithTestContext(async () => {
        const response = await subreddit.getUserFlair({ usernames: ['user1', 'user2'] });

        expect(spyPlugin).toHaveBeenNthCalledWith(
          1,
          {
            subreddit: subredditName,
            name: 'user1',
          },
          context.metadata
        );

        expect(spyPlugin).toHaveBeenNthCalledWith(
          2,
          {
            subreddit: subredditName,
            name: 'user2',
          },
          context.metadata
        );

        expect(response.users).toEqual([
          {
            flairCssClass: mockUserFliar1.flairCssClass,
            user: mockUserFliar1.user,
            flairText: mockUserFliar1.flairText,
          },
          {
            flairCssClass: mockUserFliar2.flairCssClass,
            user: mockUserFliar2.user,
            flairText: mockUserFliar2.flairText,
          },
        ]);
      });
    });

    test('getModqueue()', async () => {
      const subredditName = 'askReddit';
      const subreddit = createTestSub({ name: subredditName });

      const spyPlugin = redditApiPlugins.Moderation.AboutLocation;
      spyPlugin.mockImplementationOnce(async () => mockListingWithPostsAndComments);

      await runWithTestContext(async () => {
        const listing = subreddit.getModQueue();
        await listing.all();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            subreddit: subredditName,
            location: AboutLocations.Modqueue,
            type: 'all',
            limit: 100,
            after: undefined,
            before: undefined,
            more: undefined,
            only: undefined,
          },
          context.metadata
        );
      });
    });

    test('getModqueue({ type: "post" })', async () => {
      const subredditName = 'askReddit';
      const subreddit = createTestSub({ name: subredditName });

      const spyPlugin = redditApiPlugins.Moderation.AboutLocation;
      spyPlugin.mockImplementationOnce(async () => mockListingWithPostsAndComments);

      await runWithTestContext(async () => {
        const listing = subreddit.getModQueue({ type: 'post' });
        await listing.all();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            subreddit: subredditName,
            location: AboutLocations.Modqueue,
            type: 'post',
            only: 'links',
            limit: 100,
            after: undefined,
            before: undefined,
            more: undefined,
          },
          context.metadata
        );
      });
    });

    test('getModqueue({ type: "comment" })', async () => {
      const subredditName = 'askReddit';
      const subreddit = createTestSub({ name: subredditName });

      const spyPlugin = redditApiPlugins.Moderation.AboutLocation;
      spyPlugin.mockImplementationOnce(async () => mockListingWithPostsAndComments);

      await runWithTestContext(async () => {
        const listing = subreddit.getModQueue({ type: 'comment' });
        await listing.all();

        expect(spyPlugin).toHaveBeenCalledWith(
          {
            subreddit: subredditName,
            location: AboutLocations.Modqueue,
            type: 'comment',
            only: 'comments',
            limit: 100,
            after: undefined,
            before: undefined,
            more: undefined,
          },
          context.metadata
        );
      });
    });
  });
});
