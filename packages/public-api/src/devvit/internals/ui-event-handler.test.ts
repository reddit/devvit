import { EffectType } from '@devvit/protos/json/devvit/ui/effects/v1alpha/effect.js';
import type {
  HandleUIEventRequest,
  HandleUIEventResponse,
} from '@devvit/protos/json/devvit/ui/events/v1alpha/handle_ui.js';
import { ToastAppearance } from '@devvit/protos/json/devvit/ui/toast/toast.js';
import type { Metadata } from '@devvit/protos/lib/Types.js';
import type { Config } from '@devvit/shared-types/Config.js';
import { Header } from '@devvit/shared-types/Header.js';
import type { FormKey } from '@devvit/shared-types/useForm.js';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { FormDefinition } from '../../types/form.js';
import { Devvit } from '../Devvit.js';
import { registerUIEventHandler } from './ui-event-handler.js';

type RegisteredUIEventHandler = {
  HandleUIEvent: (req: HandleUIEventRequest, metadata: Metadata) => Promise<HandleUIEventResponse>;
};

function makeMetadata(): Metadata {
  return {
    [Header.User]: { values: ['t2_user'] },
    [Header.Subreddit]: { values: ['t5_subreddit'] },
    [Header.SubredditName]: { values: ['test_subreddit'] },
    [Header.AppUser]: { values: ['t2_app_user'] },
    [Header.Post]: { values: ['t3_post'] },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('HandleUIEvent', () => {
  test('returns a toast instead of throwing when a submitted form key is not registered', async () => {
    registerUIEventHandler({ provides: vi.fn() } as unknown as Config);
    const handleUIEvent = (Devvit as unknown as { prototype: RegisteredUIEventHandler }).prototype
      .HandleUIEvent;

    const onSubmit = vi.fn();
    vi.spyOn(Devvit, 'formDefinitions', 'get').mockReturnValue(
      new Map<FormKey, FormDefinition>([
        [
          'form.0' as FormKey,
          {
            form: { fields: [], title: 'Existing form' },
            onSubmit,
          },
        ],
      ])
    );

    const response = await handleUIEvent(
      {
        state: {},
        event: {
          formSubmitted: {
            formId: 'nonexistent-form',
            results: {},
          },
        },
      },
      makeMetadata()
    );

    expect(onSubmit).not.toHaveBeenCalled();
    expect(response.effects).toStrictEqual([
      {
        type: EffectType.EFFECT_SHOW_TOAST,
        showToast: {
          toast: {
            text: 'Form not found',
            appearance: ToastAppearance.NEUTRAL,
          },
        },
      },
    ]);
  });
});
