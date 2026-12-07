// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  applySettingsDeepPatch,
  DEFAULT_SETTINGS,
  type Settings,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { OnboardingSettings } from './onboarding-settings';
import type * as stepRowModule from './step-row';
import type { SettingsWriteQueue } from './step-row';

const renders = vi.hoisted(() => ({ steps: 0 }));

vi.mock('./step-row', async (importOriginal) => {
  const actual = await importOriginal<typeof stepRowModule>();
  return {
    ...actual,
    StepRow: (props: Parameters<typeof actual.StepRow>[0]) => {
      renders.steps += 1;
      return actual.StepRow(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  container?.remove();
  root = null;
  container = null;
});

beforeEach(() => {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  });
});

function typeText(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')!.set!;
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('onboarding settings — typing redraws the field, not the step rows', () => {
  it('leaves the other rows alone while the reply language is typed, and saves it on leaving', async () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, replyLanguage: '' };
    const patchSettings = vi.fn(async (patch) =>
      applySettingsDeepPatch(settings, patch),
    );
    const enqueue = vi.fn((task: () => Promise<unknown>) =>
      task(),
    ) as unknown as SettingsWriteQueue;
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settings),
      patchSettings,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<OnboardingSettings enqueue={enqueue} onError={vi.fn()} />);
    });
    const field = document.body.querySelector<HTMLInputElement>(
      '#onboarding-reply-language',
    )!;
    const before = renders.steps;

    for (const text of ['R', 'Ru', 'Rus']) {
      typeText(field, text);
    }

    expect(field.value).toBe('Rus');
    expect(renders.steps).toBe(before);
    act(() => {
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(patchSettings).toHaveBeenCalledWith(
      expect.objectContaining({ replyLanguage: 'Rus' }),
    );
  });

  it('leaves the other rows alone while the custom instructions are typed, and saves them on leaving', async () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, customInstructions: '' };
    const patchSettings = vi.fn(async (patch) =>
      applySettingsDeepPatch(settings, patch),
    );
    const enqueue = vi.fn((task: () => Promise<unknown>) =>
      task(),
    ) as unknown as SettingsWriteQueue;
    window.geniro = createPreloadStub({
      getSettings: () => Promise.resolve(settings),
      patchSettings,
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(<OnboardingSettings enqueue={enqueue} onError={vi.fn()} />);
    });
    const field = document.body.querySelector<HTMLTextAreaElement>(
      '#onboarding-custom-instructions',
    )!;
    typeText(field, 'P');
    const before = renders.steps;

    for (const text of ['Pr', 'Pre', 'Prefer']) {
      typeText(field, text);
    }

    expect(field.value).toBe('Prefer');
    expect(renders.steps).toBe(before);
    act(() => {
      field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(patchSettings).toHaveBeenCalledWith(
      expect.objectContaining({ customInstructions: 'Prefer' }),
    );
  });
});
