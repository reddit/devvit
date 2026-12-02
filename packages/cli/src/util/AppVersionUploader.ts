import fsp from 'node:fs/promises';
import path from 'node:path';

// eslint-disable-next-line no-restricted-imports
import {
  type AppVersionInfo,
  InstallationType,
  type VersionVisibility,
} from '@devvit/protos/types/devvit/dev_portal/app_version/info/app_version_info.js';
// eslint-disable-next-line no-restricted-imports
import type { Bundle } from '@devvit/protos/types/devvit/plugin/buildpack/buildpack_common.js';
import {
  bundleCodePartSizes,
  bundleTooLargeMessage,
  MAX_LINKED_BUNDLE_SIZE_BYTES,
} from '@devvit/shared-types/BundleSize.js';
import { PRODUCTS_JSON_FILE } from '@devvit/shared-types/constants.js';
import { StringUtil } from '@devvit/shared-types/StringUtil.js';
import type { DevvitVersion } from '@devvit/shared-types/Version.js';
import { ux } from '@oclif/core';
import { default as glob } from 'tiny-glob';

import { AssetUploader } from './AssetUploader.js';
import { createAppVersionClient } from './clientGenerators.js';
import type { DevvitCommand } from './commands/DevvitCommand.js';
import { decodeAsUtf8, decodeAsUtf16 } from './encodings.js';
import { getPaymentsConfig, type JSONProduct, readProducts } from './payments/paymentsConfig.js';
import { handleTwirpError } from './twirp-error-handler.js';

export class AppVersionUploader {
  readonly #cmd: DevvitCommand;
  readonly #verbose: boolean;

  readonly #appVersionClient = createAppVersionClient();

  constructor(cmd: DevvitCommand, { verbose }: { verbose: boolean }) {
    this.#cmd = cmd;
    this.#verbose = verbose;
  }

  async createVersion(
    appInfo: {
      appId: string;
      appSlug: string;
      appSemver: DevvitVersion;
      visibility: VersionVisibility;
      appSourceBuffer?: ArrayBuffer;
    },
    bundles: Bundle[],
    preventSubredditCreation: boolean = false
  ): Promise<AppVersionInfo> {
    bundles.forEach((bundle) => this.#assertBundleCodeWithinSizeLimit(bundle));

    const about = await this.#getReadmeContent();

    // Sync and upload assets
    const assetUploader = new AssetUploader(this.#cmd, appInfo.appSlug, {
      verbose: this.#verbose,
    });
    const syncAssetsResult = await assetUploader.syncAssets();

    let products: JSONProduct[] | undefined;

    try {
      products = await readProducts(this.#cmd.project);
    } catch (err) {
      throw new Error(
        `An error occurred when reading and validating ${PRODUCTS_JSON_FILE}: 

  ${StringUtil.caughtToString(err, 'message')}
  
Please refer to https://developers.reddit.com/docs/capabilities/payments for more details.`
      );
    }

    await Promise.all(
      // Dump these in the assets fields of the bundles
      bundles.map(async (bundle) => {
        bundle.assetIds = syncAssetsResult.assetMap ?? {};
        bundle.webviewAssetIds = syncAssetsResult.webViewAssetMap ?? {};

        if (products) {
          this.#verifyThatDevvitPackagesVersionsMatch(bundle, [
            '@devvit/payments',
            '@devvit/public-api',
          ]);
          bundle.paymentsConfig = getPaymentsConfig(this.#cmd.project.mediaDir, bundle, products);
        }
      })
    );

    const devvitJson = JSON.stringify(this.#cmd.project.appConfig);

    const shouldShowUploadAction = this.#verbose;
    if (shouldShowUploadAction) {
      ux.action.start(`Uploading new version "${appInfo.appSemver.toString()}" to Reddit`);
    }
    try {
      // Actually create the app version
      const appVersionInfo = await this.#appVersionClient.Create({
        appId: appInfo.appId,
        visibility: appInfo.visibility,
        about,
        validInstallTypes: [InstallationType.SUBREDDIT], // TODO: Once we have user/global installs, we'll need to ask about this.
        majorVersion: appInfo.appSemver.major,
        minorVersion: appInfo.appSemver.minor,
        patchVersion: appInfo.appSemver.patch,
        prereleaseVersion: appInfo.appSemver.prerelease,
        actorBundles: bundles,
        preventPlaytestSubredditCreation: preventSubredditCreation,
        marketingInfo: {
          icon: syncAssetsResult.iconAsset,
        },
        devvitJson,
        ...(appInfo.appSourceBuffer ? { sourceSize: appInfo.appSourceBuffer.byteLength } : {}),
      });
      if (shouldShowUploadAction) {
        ux.action.stop();
      }

      // Upload source code if appInfo.appSourceBuffer is provided
      if (appInfo.appSourceBuffer) {
        if (!appVersionInfo.sourceUploadInfo?.uploadUrl) {
          this.#cmd.error(
            `Server did not return source upload info, so I can't upload the source. Contact a Devvit team member.`
          );
        }

        ux.action.start('Uploading app source bundle...');

        const LARGE_BUNDLE_WARNING_THRESHOLD = 50 * 1024 * 1024;
        if (appInfo.appSourceBuffer.byteLength > LARGE_BUNDLE_WARNING_THRESHOLD) {
          // The source code bundle is over ~50mb - warn the user that uploading it might take a couple minutes
          this.#cmd.warn('This is a large file, it may take a couple minutes to upload.');
        }
        try {
          const resp = await fetch(appVersionInfo.sourceUploadInfo.uploadUrl, {
            method: 'PUT',
            body: appInfo.appSourceBuffer,
            headers: appVersionInfo.sourceUploadInfo.requiredHeaders,
          });
          if (!resp.ok) {
            const body = await resp.text();
            const msg = `Failed to upload app source ${appVersionInfo.sourceUploadInfo.uploadUrl} - HTTP ${resp.status}:\n${body}`;
            throw new Error(msg);
          }
        } catch (e) {
          const error = e as Error;
          let errorMessage = error?.message;
          if (errorMessage === 'fetch failed') {
            // This is the most common, and least helpful error message. And it usually has a useful
            // cause, so go get that instead.
            errorMessage = (error.cause as Error)?.message || error.message;
          }
          const msg = `Failed to upload app source: ${appVersionInfo.sourceUploadInfo.uploadUrl}: ${errorMessage}`;
          this.#cmd.error(msg);
        }
        ux.action.stop('Done');
      }

      return appVersionInfo;
    } catch (error) {
      if (shouldShowUploadAction) {
        ux.action.stop('Error');
      }

      return handleTwirpError(error, (message: string) => this.#cmd.error(message));
    }
  }

  /**
   * Fails fast, before syncing assets or contacting the server, when the bundle's code alone is
   * over the size limit. Code is a lower bound on the linked bundle size; the server measures the
   * linked bundle exactly and rejects borderline bundles with the same message.
   */
  #assertBundleCodeWithinSizeLimit(bundle: Bundle): void {
    const codeBytes = bundleCodePartSizes(bundle).reduce((sum, part) => sum + part.bytes, 0);
    if (codeBytes > MAX_LINKED_BUNDLE_SIZE_BYTES) {
      this.#cmd.error(bundleTooLargeMessage(codeBytes, bundle));
    }
  }

  /**
   * Get the 'about' text from a README.md file
   */
  async #getReadmeContent(): Promise<string> {
    const readmeFileName = 'README.md';
    const readmePath = (await glob('*.md', { cwd: this.#cmd.project.root })).filter(
      (file) => file.toLowerCase() === readmeFileName.toLowerCase()
    );

    if (readmePath.length > 1) {
      this.#cmd.log(
        `Found multiple '${readmeFileName}'-looking files - going with '${readmePath[0]}'`
      );
    }

    if (readmePath.length >= 1) {
      const aboutBuffer = await fsp.readFile(path.join(this.#cmd.project.root, readmePath[0]));
      const utf8String = decodeAsUtf8(aboutBuffer);
      if (utf8String) {
        // we're UTF-8, no worries
        return utf8String;
      }

      // Check if we're UTF-16
      const utf16String = decodeAsUtf16(aboutBuffer);
      if (utf16String) {
        return utf16String;
      }

      this.#cmd.error(
        `${readmePath[0]} is not UTF-8 or UTF-16 encoded. Please convert it to UTF-8 or UTF-16.`
      );
    } else {
      this.#cmd.log(
        `Couldn't find ${readmeFileName}, so not setting an 'about' for this app version (you can update this later)`
      );
      return '';
    }
  }

  /**
   * Verify that the versions of the specified Devvit packages match in the bundle.
   * @param bundle The bundle to check.
   * @param packageNames The names of the Devvit packages to check.
   * @throws Error if the versions do not match.
   */
  #verifyThatDevvitPackagesVersionsMatch(
    bundle: Bundle,
    packageNames: `@devvit/${string}`[]
  ): void {
    const uniqueVersions = new Set(
      packageNames.map((pkgName) => bundle.buildInfo?.dependencies?.[pkgName])
    );

    if (uniqueVersions.size !== 1) {
      throw new Error(
        `The versions of the required packages do not match. Please ensure that all packages have the same version: ${packageNames.join(
          ', '
        )}`
      );
    }
  }
}
