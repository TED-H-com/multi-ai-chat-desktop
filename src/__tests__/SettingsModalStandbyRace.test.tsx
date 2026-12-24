import { Children, isValidElement, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AIProvider, ProviderState } from '../../shared/types';
import { host } from '../host';
import { t } from '../i18n/t';
import { SettingsModal } from '../ui/SettingsModal';
import * as updateCheck from '../ui/updateCheck';
import { defaultSettings, type AppSettings } from '../ui/settingsModel';
import { createSettingsPersistence } from '../ui/settingsPersistence';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return { ...react, useEffect: vi.fn(), useState: vi.fn(react.useState), useRef: vi.fn(react.useRef) };
});
vi.mock('../i18n/context', () => ({
  useI18n: () => ({ t: (key: Parameters<typeof t>[0]) => t(key, 'en'), setLanguage: vi.fn(), locale: 'en' }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface ControlProps {
  children?: ReactNode;
  value?: string;
  onChange?: (event: { target: { value: string } }) => void;
  onClick?: () => void;
}

function control(node: ReactNode, matches: (element: ReactElement<ControlProps>) => boolean): ReactElement<ControlProps> | undefined {
  if (!isValidElement<ControlProps>(node)) return undefined;
  if (matches(node)) return node;
  for (const child of Children.toArray(node.props.children)) {
    const found = control(child, matches);
    if (found) return found;
  }
}

function harness(initial: AppSettings) {
  const states: unknown[] = [initial];
  const refs: { current: unknown }[] = [];
  const persistence = createSettingsPersistence(host.settings);
  persistence.replaceCurrent(initial);
  refs[1] = { current: persistence };
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const render = () => {
    let stateIndex = 0;
    let refIndex = 0;
    vi.mocked(useState).mockImplementation((initialValue?: unknown) => {
      const index = stateIndex++;
      if (!(index in states)) states[index] = typeof initialValue === 'function' ? initialValue() : initialValue;
      return [states[index], (next: unknown) => {
        states[index] = typeof next === 'function' ? next(states[index]) : next;
      }] as [unknown, (next: unknown) => void];
    });
    vi.mocked(useRef).mockImplementation((initialValue) => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initialValue }));
    return SettingsModal({
      open: true,
      openProviders: initial.openProviders,
      focusPaneWidth: initial.focusPaneWidth,
      presentation: initial.presentation,
      providerStates: {} as Record<AIProvider, ProviderState>,
      onClose,
      onSaved,
    });
  };
  return { render, onSaved, onClose };
}

it('does not start fetch when aborted between version and release lookup', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  // The helper also checks for aborts, so observe calls to it as well as network requests.
  const lookup = vi.spyOn(updateCheck, 'fetchLatestRelease');
  let resolveVersion!: (version: string) => void;
  const version = vi.spyOn(host.app, 'version').mockReturnValue(new Promise((resolve) => { resolveVersion = resolve; }));
  const ui = harness(defaultSettings());
  const tree = ui.render();
  const click = (label: string) => control(tree, (element) =>
    element.type === 'button' && element.props.children === label)!.props.onClick!();

  click(t('settings.checkForUpdates', 'en'));
  expect(version).toHaveBeenCalledOnce();
  await click(t('settings.close', 'en'));
  expect(ui.onClose).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
  resolveVersion('1.9.8');
  await vi.advanceTimersByTimeAsync(0);
  expect(lookup).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('aborts a stalled update check and makes the Settings action available again', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.spyOn(host.app, 'version').mockResolvedValue('1.9.8');
  const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  vi.stubGlobal('fetch', fetchMock);
  const ui = harness(defaultSettings());
  const checkButton = () => control(ui.render(), element =>
    element.type === 'button' && element.props.children === t('settings.checkForUpdates', 'en'));
  checkButton()!.props.onClick!();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
  expect(checkButton()).toBeDefined();
  expect(control(ui.render(), element => element.props.children === t('settings.releasesUnavailable', 'en'))).toBeDefined();
  expect(vi.getTimerCount()).toBe(0);
});

describe('SettingsModal standby save ordering', () => {
  it('coalesces Save clicks and keeps the modal open while a standby save is in flight', async () => {
    vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
    let finishSwap!: () => void;
    const write = vi.spyOn(host.settings, 'set').mockReturnValue(new Promise<void>((resolve) => { finishSwap = resolve; }));
    const ui = harness(defaultSettings());
    control(ui.render(), (element) => element.type === 'select' && element.props.value === 'meta')!
      .props.onChange!({ target: { value: 'grok' } });
    const tree = ui.render();
    const save = control(tree, (element) => element.type === 'button' && element.props.children === t('settings.save', 'en'))!
      .props.onClick!;
    save();
    save();
    await control(tree, (element) => element.type === 'button' && element.props.children === t('settings.close', 'en'))!
      .props.onClick!();
    expect(ui.onClose).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledTimes(1);
    finishSwap();
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1));
    expect(write).toHaveBeenCalledTimes(1);
    await control(ui.render(), (element) => element.type === 'button' && element.props.children === t('settings.close', 'en'))!
      .props.onClick!();
    expect(ui.onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the newly activated provider visible through an autosave queued before the parent renders', async () => {
    vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
    let finishSwap!: () => void;
    const swap = new Promise<void>((resolve) => { finishSwap = resolve; });
    const write = vi.spyOn(host.settings, 'set').mockResolvedValue(undefined).mockReturnValueOnce(swap);
    const ui = harness(defaultSettings());

    control(ui.render(), (element) => element.type === 'select' && element.props.value === 'meta')!
      .props.onChange!({ target: { value: 'grok' } });
    const tree = ui.render();
    control(tree, (element) => element.type === 'button' && element.props.children === t('settings.save', 'en'))!
      .props.onClick!();
    control(tree, (element) => element.type === 'select' && element.props.value === 'system')!
      .props.onChange!({ target: { value: 'ja' } });

    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    finishSwap();
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(2));
    const persisted = write.mock.calls.map(([settings]) => settings as AppSettings);
    expect(persisted.map((settings) => settings.standbyProvider)).toEqual(['grok', 'grok']);
    expect(persisted.map((settings) => settings.presentation.meta)).toEqual(['side', 'side']);
    expect(persisted[1].presentation.grok).toBe('chip');
    expect(persisted[1].language).toBe('ja');
  });

  it('does not finish closing if Save starts while the font-size flush is pending', async () => {
    vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
    let finishFont!: () => void;
    let finishSwap!: () => void;
    const font = new Promise<void>((resolve) => { finishFont = resolve; });
    const swap = new Promise<void>((resolve) => { finishSwap = resolve; });
    const write = vi.spyOn(host.settings, 'set').mockReturnValueOnce(font).mockReturnValueOnce(swap);
    const ui = harness(defaultSettings());
    control(ui.render(), (element) => element.type === 'select' && element.props.value === 'meta')!
      .props.onChange!({ target: { value: 'grok' } });
    control(ui.render(), (element) => element.type === 'input' && element.props.value === '16')!
      .props.onChange!({ target: { value: '18' } });
    const tree = ui.render();
    const close = control(tree, (element) => element.type === 'button' && element.props.children === t('settings.close', 'en'))!
      .props.onClick!();
    control(tree, (element) => element.type === 'button' && element.props.children === t('settings.save', 'en'))!
      .props.onClick!();
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    finishFont();
    await close;
    expect(ui.onClose).not.toHaveBeenCalled();
    finishSwap();
    await vi.waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(2));
  });
});

describe('SettingsModal experimental provider label', () => {
  const textOf = (node: ReactNode): string => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!isValidElement<ControlProps>(node)) return '';
    return Children.toArray(node.props.children).map(textOf).join('');
  };
  const providerChips = (tree: ReactNode) =>
    Children.toArray(control(tree, (element) =>
      (element.props as { role?: string }).role === 'group' &&
      (element.props as { 'aria-label'?: string })['aria-label'] === t('settings.providers', 'en'))!.props.children)
      .flat()
      .map(textOf);
  const experimental = 'Meta AI (experimental)';

  it('marks Meta AI as experimental in the standby list and the standby chip', () => {
    vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
    const tree = harness(defaultSettings()).render();
    const standbySelect = control(tree, (element) => element.type === 'select' && element.props.value === 'meta')!;
    expect(Children.toArray(standbySelect.props.children).map(textOf)).toEqual([
      'ChatGPT',
      'Claude',
      'Gemini',
      'Grok',
      `${experimental} — ${t('settings.providersDefault', 'en')}`,
    ]);
    expect(providerChips(tree)).toEqual([
      `ChatGPT · ${t('settings.providerActive', 'en')}`,
      `Claude · ${t('settings.providerActive', 'en')}`,
      `Gemini · ${t('settings.providerActive', 'en')}`,
      `Grok · ${t('settings.providerActive', 'en')}`,
      `${experimental} · ${t('settings.providerStandby', 'en')}`,
    ]);
  });

  it('keeps the label on Meta AI when it is active', () => {
    vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
    const tree = harness({ ...defaultSettings(), standbyProvider: 'grok' }).render();
    const chips = providerChips(tree);
    expect(chips).toContain(`${experimental} · ${t('settings.providerActive', 'en')}`);
    expect(chips.at(-1)).toBe(`Grok · ${t('settings.providerStandby', 'en')}`);
    expect(chips.filter((chip) => chip.includes('(experimental)'))).toHaveLength(1);
  });

  it('has a translated label with the provider placeholder in every language', () => {
    expect(t('settings.providerExperimentalName', 'zh-TW')).toBe('{provider}（實驗性）');
    expect(t('settings.providerExperimentalName', 'ja')).toBe('{provider}（実験的）');
    expect(t('settings.providerExperimentalName', 'de')).toBe('{provider} (experimentell)');
  });
});
