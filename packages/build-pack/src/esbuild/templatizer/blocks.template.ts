import { Severity } from '@devvit/protos/json/devvit/plugin/logger/logger.js';
import { ScheduledActionManager } from '@devvit/protos/json/devvit/plugin/scheduler/scheduler.js';
// eslint-disable-next-line no-restricted-imports
import { type Logger, LoggerDefinition } from '@devvit/protos/types/devvit/plugin/logger/logger.js';
// eslint-disable-next-line no-restricted-imports
import {
  type Scheduler,
  SchedulerDefinition,
} from '@devvit/protos/types/devvit/plugin/scheduler/scheduler.js';
// eslint-disable-next-line no-restricted-imports
import {
  Devvit,
  type FormKey,
  type InternalUIClient,
  type MenuItem,
  SettingScope,
  type SettingsFormField,
  type SettingsFormFieldValidatorEvent,
  type TriggerEventType,
  type UIClient,
} from '@devvit/public-api';
import { scheduler, type TaskRequest } from '@devvit/scheduler';
import { context } from '@devvit/server';
import type {
  SettingsValidationResponse,
  ShowWebView,
  Toast,
  TriggerRequest,
  UiResponse,
} from '@devvit/shared';
import type { JsonObject, PartialJsonObject } from '@devvit/shared-types/json.js';
import type {
  AppConfig,
  AppFormsConfig,
  AppMenuItemConfig,
  AppPermissionConfig,
  AppSchedulerConfig,
  AppSettingConfig,
  AppTriggersConfig,
} from '@devvit/shared-types/schemas/config-file.v1.js';
import { getDevvitConfig } from '@devvit/shared-types/server/get-devvit-config.js';
import { StringUtil } from '@devvit/shared-types/StringUtil.js';

import { abbreviate } from './error-utils.js';
import { fetchWebbit } from './fetch-webbit.js';
import { configurePayments } from './payments.js';

// __devvit__ is initialized by ESBuildPack and undefined in tests only.
// @ts-expect-error no type.
const config: AppConfig | undefined = globalThis.__devvit__?.config;

/** @internal [state] Map of devvit.json form keys to Devvit-singleton form keys. */
export const formKeyMap: { [formKey: string]: FormKey } = {};

function configurePermissions(permissions: Readonly<AppPermissionConfig>): void {
  // to-do: remove. This is a relic of LinkedBundle generation.
  Devvit.configure({
    http: {
      enabled: permissions.http.enable,
      domains: permissions.http.domains,
    },
    blob: permissions.blob,
    media: permissions.media,
    // to-do: payments permissions.
    redditAPI: permissions.reddit.enable,
    userActions:
      permissions.reddit.asUser.length > 0 ? { scopes: permissions.reddit.asUser } : false,
    redis: permissions.redis,
  });
}

function configureMenuItems(menuItems: Readonly<AppMenuItemConfig[]>): void {
  Devvit._initMenu();
  for (const action of menuItems) {
    const menuItem: MenuItem = {
      label: action.label,
      location: action.location,
      async onPress(ev, { ui }) {
        const rsp = await fetchWebbit(action.endpoint, ev, context.metadata);
        if (!rsp) return;
        assertUiResponse(action.endpoint, rsp);
        handleUiResponse(ui, rsp);
      },
    };

    // "user" type is blank in Devvit classic. So if it's present in
    // devvit.json, we add an extra menu item without forUserType set.
    // "moderator" maps across as expected.
    // "loggedOut" type (Devvit classic) we no longer support
    if (action.forUserType === 'moderator') menuItem.forUserType = 'moderator';
    if (action.postFilter === 'currentApp') menuItem.postFilter = action.postFilter;
    if (action.description) menuItem.description = action.description;

    Devvit.addMenuItem(menuItem);
  }
}

function configureForms(forms: Readonly<AppFormsConfig>): void {
  Devvit._initForms();
  for (const [name, endpoint] of Object.entries(forms)) {
    formKeyMap[name] = Devvit.createForm({ fields: [] }, async (ev, { ui }) => {
      const rsp = await fetchWebbit(endpoint, ev.values, context.metadata);
      if (!rsp) return;
      assertUiResponse(endpoint, rsp);
      handleUiResponse(ui, rsp);
    });
  }
}

// TODO: expand this to include Form definitions.
/** @internal */
export function assertUiResponse(
  endpoint: string,
  rsp: Readonly<PartialJsonObject>
): asserts rsp is UiResponse {
  const preamble = `Node.js server endpoint ${endpoint} returned the wrong UiResponse;`;

  const keyset: { [k in keyof Required<UiResponse>]: undefined } = {
    navigateTo: undefined,
    showToast: undefined,
    showForm: undefined,
    showWebView: undefined,
  };
  for (const k in rsp)
    if (!(k in keyset))
      throw Error(`${preamble} unknown key "${k}": ${abbreviate(JSON.stringify(rsp))}`);

  if ('navigateTo' in rsp) {
    if (
      rsp.navigateTo == null ||
      Array.isArray(rsp.navigateTo) ||
      (typeof rsp.navigateTo !== 'string' && typeof rsp.navigateTo !== 'object') ||
      (typeof rsp.navigateTo === 'object' && typeof rsp.navigateTo.url !== 'string')
    )
      throw Error(
        `${preamble} navigateTo must be a string or \`{"url": string}\`: ${abbreviate(JSON.stringify(rsp.navigateTo))}`
      );

    // navigateTo must be a valid URL or a Post object. (this is validated
    // client-side, so we don't need to validate it here).
  }

  if ('showToast' in rsp) {
    if (
      rsp.showToast == null ||
      Array.isArray(rsp.showToast) ||
      (typeof rsp.showToast !== 'string' && typeof rsp.showToast !== 'object') ||
      (typeof rsp.showToast === 'object' && !isValidToastObject(rsp.showToast))
    )
      throw Error(
        `${preamble} showToast must be a string or \`{"text": string}\`: ${abbreviate(JSON.stringify(rsp.showToast))}`
      );
  }

  if ('showForm' in rsp) {
    if (
      rsp.showForm == null ||
      Array.isArray(rsp.showForm) ||
      typeof rsp.showForm !== 'object' ||
      typeof rsp.showForm.name !== 'string' ||
      typeof rsp.showForm.form !== 'object' ||
      ('data' in rsp.showForm && typeof rsp.showForm.data !== 'object')
    )
      throw Error(
        `${preamble} showForm must be a ShowForm: ${abbreviate(JSON.stringify(rsp.showForm))}`
      );

    if (!formKeyMap[rsp.showForm.name]) {
      throw new Error(
        `${preamble} form with name "${rsp.showForm.name}" not found in devvit.json. Consider adding:\n\n    "forms": {"${rsp.showForm.name}":"/internal/your/endpoint"}\n\n`
      );
    }
  }

  // navigateTo and showForm are mutually exclusive.
  if (rsp.navigateTo && rsp.showForm) {
    throw new Error('navigateTo and showForm cannot be used together in UiResponse');
  }

  if ('showWebView' in rsp) {
    if (!isValidShowWebView(rsp.showWebView))
      throw Error(
        `${preamble} showWebView must be a non-empty entrypoint name or \`{"entrypointName"?: string, "presentation"?: "fullscreen" | "modal"}\`: ${abbreviate(JSON.stringify(rsp.showWebView))}`
      );

    // showWebView opens its own surface, so it can't be combined with other
    // effects that take over the screen.
    if (rsp.navigateTo || rsp.showForm) {
      throw new Error(
        'showWebView cannot be used together with navigateTo or showForm in UiResponse'
      );
    }
  }
}

function isValidShowWebView(
  showWebView: Readonly<PartialJsonObject>[string]
): showWebView is string | ShowWebView {
  if (typeof showWebView === 'string') return showWebView !== '';
  if (showWebView == null || typeof showWebView !== 'object' || Array.isArray(showWebView)) {
    return false;
  }
  if ('entrypointName' in showWebView) {
    if (typeof showWebView.entrypointName !== 'string' || showWebView.entrypointName === '') {
      return false;
    }
  }
  if (
    'presentation' in showWebView &&
    showWebView.presentation !== 'fullscreen' &&
    showWebView.presentation !== 'modal'
  ) {
    return false;
  }
  return Object.keys(showWebView).every((key) => ['entrypointName', 'presentation'].includes(key));
}

function isValidToastObject(showToast: Readonly<PartialJsonObject>): showToast is Toast {
  // Check text
  if (typeof showToast.text !== 'string') {
    return false;
  }
  // Check appearance is either not set, or one of the valid values
  if (
    showToast.appearance !== 'neutral' &&
    showToast.appearance !== 'success' &&
    showToast.appearance != null
  ) {
    return false;
  }
  // Check that no other properties exist
  return Object.keys(showToast).every((key) => ['text', 'appearance'].includes(key));
}

/** @internal */
export function assertSettingsValidationResponse(
  rsp: Readonly<JsonObject>
): asserts rsp is SettingsValidationResponse {
  if (!('success' in rsp) || typeof rsp.success !== 'boolean') {
    throw new Error('SettingsValidationResponse must have a boolean "success" field');
  }
  if ('error' in rsp && typeof rsp.error !== 'string') {
    throw new Error('"error" field in SettingsValidationResponse must be a string');
  }
}

function configureTriggers(triggers: Readonly<AppTriggersConfig>): void {
  for (const [name, endpoint] of Object.entries(triggers)) {
    const ev = name.replace(/^on/, '') as keyof TriggerEventType;
    Devvit.addTrigger({
      event: ev,
      async onEvent(ev) {
        if (!endpoint) return; // Implementation provided by Blocks.
        // Convert the hydrated old Protobuf to JSON. Don't use
        // Protobuf.toJSON() which would omit default values.
        const body: TriggerRequest = JSON.parse(JSON.stringify(ev));
        await fetchWebbit(endpoint, body, context.metadata);
        // Don't care about response.
      },
    });
  }
}

/**
 * Handle a UiResponse from a Webbit handler (menu action or form handler).
 * This is used to create client-side UI effects in Reddit clients as responses
 * to user actions in cases where the Devvit app is not in the direct code path.
 *
 * If multiple effects are present in the UiResponse, they will all be applied.
 *
 * @internal
 */
export function handleUiResponse(ui: UIClient, uiResponse: UiResponse): void {
  if (uiResponse.showToast) {
    ui.showToast(uiResponse.showToast);
  }

  if (uiResponse.navigateTo) {
    ui.navigateTo(uiResponse.navigateTo);
  }

  if (uiResponse.showForm) {
    ui.showFormInternal(
      formKeyMap[uiResponse.showForm.name],
      uiResponse.showForm.data,
      uiResponse.showForm.form
    );
  }

  if (uiResponse.showWebView) {
    const webView =
      typeof uiResponse.showWebView === 'string'
        ? { entrypointName: uiResponse.showWebView }
        : uiResponse.showWebView;
    // `showWebViewInternal` is `@internal` and only exposed via the
    // `InternalUIClient` augmentation in devvit.d.ts.
    (ui as InternalUIClient).showWebViewInternal(
      webView.entrypointName ?? 'default',
      webView.presentation ?? 'modal'
    );
  }
}

/** @internal */
export function configureScheduler(schedulerConfig: Readonly<AppSchedulerConfig>): void {
  Devvit._initScheduler();
  const cronTasks: AppSchedulerConfig['tasks'] = {};
  for (const [name, task] of Object.entries(schedulerConfig.tasks)) {
    Devvit.addSchedulerJob({
      name: name,
      onRun: async (event) => {
        await fetchWebbit(
          task.endpoint,
          { name: event.name, data: event.data } satisfies TaskRequest,
          context.metadata
        );
        // Don't care about response.
      },
    });

    // Tasks with cron specified require a bit more work further down
    if (task.cron) {
      cronTasks[name] = task;
    }
  }

  // Schedule any configured cron tasks on install/upgrade, and always run on upgrade so
  // previously scheduled DEVVIT_JSON cron jobs are cancelled when all cron entries are removed.
  const hasCronTasks = Object.keys(cronTasks).length > 0;
  Devvit.addTrigger({
    events: hasCronTasks ? ['AppInstall', 'AppUpgrade'] : ['AppUpgrade'],
    onEvent: async () => {
      // Get all jobs that are managed by DEVVIT_JSON, as well as legacy actions without a specified manager
      const existingJobs = await scheduler.listJobs([
        ScheduledActionManager.DEVVIT_JSON,
        ScheduledActionManager.MANAGER_UNSPECIFIED,
      ]);
      // Filter down to just cron jobs
      const jobsToCancel = existingJobs.filter((job) => {
        // Only cancel cron jobs
        return 'cron' in job;
      });
      // If there are no jobs to schedule and no jobs scheduled, return early
      if (jobsToCancel.length === 0 && !hasCronTasks) {
        return;
      }

      // Cancel everything we need to
      await Promise.all(jobsToCancel.map((job) => scheduler.cancelJob(job.id)));
      if (!hasCronTasks) {
        return;
      }

      // Get the raw scheduler plugin because we need to schedule apps with a manager other than USER
      const schedulerPlugin = getDevvitConfig().use<Scheduler>(SchedulerDefinition);
      // Schedule all the cron tasks we were given in the config
      await Promise.all(
        Object.entries(cronTasks).map(async ([name, task]) => {
          const logger = getDevvitConfig().use<Logger>(LoggerDefinition);

          try {
            await schedulerPlugin.Schedule(
              {
                action: {
                  type: name,
                  ...(task.data ? { data: task.data } : {}),
                },
                cron: task.cron!,
                manager: ScheduledActionManager.DEVVIT_JSON,
              },
              context.metadata
            );
          } catch (error) {
            await logger.Log(
              {
                message: `Failed to schedule ${name}: ${StringUtil.caughtToString(error, 'message')}`,
                severity: Severity.ERROR,
                tags: [],
              },
              context.metadata
            );
            throw error;
          }
          await logger.Log(
            { message: `Cron task '${name}' scheduled.`, severity: Severity.VERBOSE, tags: [] },
            context.metadata
          );
        })
      );
    },
  });
}

function configureSettings(settings: Readonly<AppConfig['settings']>): void {
  const classicSettings: SettingsFormField[] = [];
  Devvit._initSettings(!!settings?.global, !!settings?.subreddit);
  for (const config of Object.values(settings?.global || {})) {
    classicSettings.push(coerceSettingForClassic(config, SettingScope.App));
  }

  for (const config of Object.values(settings?.subreddit || {})) {
    classicSettings.push(coerceSettingForClassic(config, SettingScope.Installation));
  }

  Devvit.addSettings(classicSettings);
}

function coerceSettingForClassic(
  setting: Readonly<AppSettingConfig>,
  scope: SettingScope
): SettingsFormField {
  let classicSetting: SettingsFormField;
  if (setting.type === 'select') {
    const { defaultValue, ...settingWithoutDefault } = setting;
    classicSetting = {
      ...settingWithoutDefault,
      scope,
    };
    if (defaultValue) {
      classicSetting.defaultValue = [defaultValue];
    }
  } else if (setting.type === 'multiSelect') {
    classicSetting = {
      ...setting,
      type: 'select',
      multiSelect: true,
      scope,
    };
  } else if (setting.type === 'group') {
    classicSetting = {
      ...setting,
      fields: Object.values(setting.fields).map((field) => coerceSettingForClassic(field, scope)),
    };
  } else {
    classicSetting = {
      ...setting,
      scope,
    };
  }

  // Redundant check necessary to keep TS happy
  if (classicSetting.type !== 'group' && setting.type !== 'group' && setting.validationEndpoint) {
    classicSetting.onValidate = async function validateSettingsField(
      event: SettingsFormFieldValidatorEvent<string | boolean | number | string[]>
    ): Promise<string | undefined> {
      const rsp = await fetchWebbit(
        setting.validationEndpoint!,
        { value: event.value, isEditing: event.isEditing },
        context.metadata
      );
      if (!rsp) return; // Assume success.
      assertSettingsValidationResponse(rsp);
      if (rsp.success) {
        return;
      }
      return rsp.error;
    };
  }

  return classicSetting;
}

if (config) {
  configurePermissions(config.permissions);
  // Posts are no longer configured here. Native Blocks apps are no longer supported, and Devvit Web
  // apps no longer use a Blocks bootstrap, opting instead to directly render the entrypoint in
  // an iframe.
  if (config.menu) configureMenuItems(config.menu.items);
  if (config.scheduler) configureScheduler(config.scheduler);
  if (config.forms) configureForms(config.forms);
  if (config.triggers) configureTriggers(config.triggers);
  if (config.settings) configureSettings(config.settings);
  if (config.payments) configurePayments(config.payments);
}

export default Devvit;
