import { Children, isValidElement, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App, { ChatArea } from '../App';
import { InputBar } from '../ui/InputBar';
import { formatInsertedFilePrompt, readTextFileForInsert } from '../ui/fileInsert';
import { ReplayPanel } from '../ui/ReplayPanel';
import { getLastSnapshot } from '../workflow/snapshot/recorder';
import { replaySnapshot } from '../workflow/snapshot/replay';
import { ConversationSidebar } from '../ui/ConversationSidebar';
import { createConversationSession } from '../ui/conversationSessions';
import * as history from '../ui/conversationSessions';
import { buildConversationReplayContext } from '../ui/conversationContinuity';
import { publishBridgeMessage } from '../bridge/bus';
import { abandonProviderResponse, resetBridgePullForTests } from '../bridge/pull';
import { chooseStepTimeoutAction } from '../workflow';
import { STEP_TIMEOUT_MS } from '../workflow/waitForResponse';
import { DEFAULT_CONSULT_ROLES, DEFAULT_FREE_TARGET_PROVIDERS } from '../../shared/constants';
import { host } from '../host';
import { t } from '../i18n/t';
import { FocusPane } from '../ui/FocusPane';
import * as presentationCommands from '../ui/presentationCommands';
import { ReportPreviewDialog } from '../ui/ReportPreviewDialog';
import * as reportBroken from '../ui/reportBroken';
import { defaultSettings } from '../ui/settingsModel';
import * as overlay from '../ui/useOverlayGuard';

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: vi.fn(),
  useRef: vi.fn(),
  useState: vi.fn(),
}));
vi.mock('../i18n/context', () => ({
  useI18n: () => ({ t: (key: Parameters<typeof t>[0]) => t(key, 'en'), setLanguage: vi.fn(), locale: 'en' }),
}));
vi.mock('../bridge/pull', async (importOriginal) => ({
  ...await importOriginal<typeof import('../bridge/pull')>(), startBridgePull: async () => vi.fn(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', {
    innerWidth: 1280, setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  });
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  vi.stubGlobal('document', { documentElement: { classList: { toggle: vi.fn() }, style: {} } });
  vi.spyOn(host.settings, 'get').mockResolvedValue(defaultSettings());
  vi.spyOn(host.settings, 'set').mockResolvedValue(undefined);
  vi.spyOn(host.connections, 'get').mockResolvedValue([]);
  vi.spyOn(host.connections, 'onUpdate').mockResolvedValue(vi.fn());
  vi.spyOn(host, 'onNavBlocked').mockResolvedValue(vi.fn());
  vi.spyOn(host.adapter, 'onNotice').mockResolvedValue(vi.fn());
  vi.spyOn(host.dev, 'log').mockResolvedValue(undefined);
  vi.spyOn(host.sessionCheckpoint, 'load').mockResolvedValue(null);
  vi.spyOn(host.provider, 'open').mockResolvedValue({
    provider: 'chatgpt', webview: 'loaded', dom: 'unknown', login: 'unknown', thinking: false, lastStatusAt: 0,
  });
  vi.spyOn(host.provider, 'park').mockResolvedValue(undefined);
});

afterEach(() => {
  resetBridgePullForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Run mount effects once, then inspect the next render before passive effects run.
function mountApp() {
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const effects: Parameters<typeof useEffect>[0][] = [];
  const render = () => {
    let index = 0;
    let refIndex = 0;
    vi.mocked(useState).mockImplementation((initial?: unknown) => {
      const i = index++;
      if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial;
      return [states[i], (next: unknown) => {
        states[i] = typeof next === 'function' ? next(states[i]) : next;
      }];
    });
    vi.mocked(useRef).mockImplementation((initial) => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }));
    return App();
  };
  vi.mocked(useEffect).mockImplementation((effect) => { effects.push(effect); });
  render();
  vi.mocked(useEffect).mockImplementation(() => {});
  const cleanup = effects.map((effect) => effect());
  return {
    unmount: () => cleanup.forEach((fn) => fn?.()),
    render: () => {
      const alerts: ReactNode[] = [];
      const statuses: ReactNode[] = [];
      let focus!: ComponentProps<typeof FocusPane>;
      let input!: ComponentProps<typeof InputBar>;
      let replay!: ComponentProps<typeof ReplayPanel>;
      let report: ComponentProps<typeof ReportPreviewDialog> | undefined;
      let exportMarkdown!: () => void;
      const headerLabels: ReactNode[] = [];
      let sidebar!: ComponentProps<typeof ConversationSidebar>;
      let messages!: ComponentProps<typeof ChatArea>['messages'];
      function visit(node: ReactNode) {
        if (!isValidElement<{ children?: ReactNode; role?: string }>(node)) return;
        if (node.type === FocusPane) focus = node.props as ComponentProps<typeof FocusPane>;
        if (node.type === InputBar) input = node.props as typeof input;
        if (node.type === ReplayPanel) replay = node.props as typeof replay;
        if (node.type === ReportPreviewDialog) report = node.props as typeof report;
        if (node.type === 'button' && node.props.children === t('header.exportMarkdown', 'en')) {
          exportMarkdown = (node.props as { onClick: () => void }).onClick;
        }
        if (node.type === ConversationSidebar) sidebar = node.props as typeof sidebar;
        if (node.type === ChatArea) messages = (node.props as ComponentProps<typeof ChatArea>).messages;
        if (node.type === 'span' && typeof node.props.children === 'string') headerLabels.push(node.props.children);
        if (node.props.role === 'alert') alerts.push(node.props.children);
        if (node.props.role === 'status') statuses.push(node.props.children);
        Children.forEach(node.props.children, visit);
      }
      const effects = vi.mocked(useEffect);
      effects.mockClear();
      visit(render());
      // Synchronize the live provider ref for callbacks invoked after this render.
      for (const [effect, deps] of effects.mock.calls) {
        if (deps?.length === 1 && deps[0] === focus.states) effect();
      }
      return { focus, alerts, statuses, input, sidebar, messages, replay, report, exportMarkdown, headerLabels };
    },
  };
}

it('keeps opening an unopened provider and warns if its presentation cannot be saved', async () => {
  vi.mocked(host.settings.set).mockRejectedValue(new Error('disk full'));
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  await app.render().focus.changeProviderPresentation('chatgpt', 'center');
  expect(host.provider.open).toHaveBeenCalledWith('chatgpt', expect.anything());
  expect(app.render().focus.centeredProvider).toBe('chatgpt');
  expect(app.render().alerts).toContain(t('settings.saveFailed', 'en'));
  app.unmount();
});

// Run the real overlay guard's open effect and its cleanup on changes after mount.
function runOverlayGuardEffects() {
  const { useOverlayGuard } = overlay;
  let close: (() => void) | undefined;
  vi.spyOn(overlay, 'useOverlayGuard').mockImplementation((open, providers) => {
    vi.mocked(useEffect).mockImplementationOnce((effect) => {
      if (open === Boolean(close)) return;
      close?.();
      close = effect() || undefined;
    });
    useOverlayGuard(open, providers);
  });
}

it('hides only the centered real page while the provider menu is open and restores it on close', async () => {
  const hide = vi.spyOn(host.provider, 'hide').mockResolvedValue(undefined);
  const show = vi.spyOn(host.provider, 'show').mockResolvedValue(undefined);
  vi.mocked(host.connections.get).mockResolvedValue(DEFAULT_FREE_TARGET_PROVIDERS.map((provider) => ({
    provider, webview: 'loaded', login: 'logged_in', dom: 'ready', thinking: false, lastStatusAt: 1,
  })));
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  await app.render().focus.changeProviderPresentation('claude', 'center');

  runOverlayGuardEffects();

  const { focus } = app.render();
  focus.onMoreMenuOpenChange!(true);
  app.render();
  focus.onMoreMenuOpenChange!(false);
  app.render();
  expect(hide).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();

  vi.spyOn(presentationCommands, 'applyPresentationTransitionCommand').mockResolvedValue(undefined);
  focus.setCenterStageRef({ getBoundingClientRect: () => ({ width: 480, height: 320 }) } as HTMLDivElement);
  focus.onEnlargeCenter();
  await vi.advanceTimersByTimeAsync(0);
  const native = app.render().focus;
  expect(native.centerSurface).toBe('native');
  native.onMoreMenuOpenChange!(true);
  app.render();
  expect(hide.mock.calls).toEqual([['claude']]);
  expect(show).not.toHaveBeenCalled();
  native.onMoreMenuOpenChange!(false);
  app.render();
  await vi.advanceTimersByTimeAsync(0);
  expect(show.mock.calls).toEqual([['claude']]);
  app.unmount();
});

it('keeps the real page hidden from the provider menu until the report preview closes', async () => {
  const hide = vi.spyOn(host.provider, 'hide').mockResolvedValue(undefined);
  const show = vi.spyOn(host.provider, 'show').mockResolvedValue(undefined);
  vi.mocked(host.connections.get).mockResolvedValue(DEFAULT_FREE_TARGET_PROVIDERS.map((provider) => ({
    provider, webview: 'loaded', login: 'logged_in', dom: 'ready', thinking: false, lastStatusAt: 1,
  })));
  let finishReport!: (reply: reportBroken.ReportReply) => void;
  vi.spyOn(host.adapter, 'reportBroken').mockReturnValue(new Promise((resolve) => { finishReport = resolve; }));
  vi.spyOn(reportBroken, 'parseReportDigest').mockReturnValue({ provider: 'claude' } as reportBroken.ReportDigest);
  vi.spyOn(reportBroken, 'formatReportBody').mockReturnValue('report body');
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  await app.render().focus.changeProviderPresentation('claude', 'center');
  runOverlayGuardEffects();
  vi.spyOn(presentationCommands, 'applyPresentationTransitionCommand').mockResolvedValue(undefined);
  const { focus } = app.render();
  focus.setCenterStageRef({ getBoundingClientRect: () => ({ width: 480, height: 320 }) } as HTMLDivElement);
  focus.onEnlargeCenter();
  await vi.advanceTimersByTimeAsync(0);
  const native = app.render().focus;
  expect(native.centerSurface).toBe('native');
  native.onMoreMenuOpenChange!(true);
  app.render();
  expect(hide.mock.calls).toEqual([['claude']]);

  // Choosing Report closes the menu and starts collecting the report in the same click.
  const reporting = native.reportProvider('claude');
  native.onMoreMenuOpenChange!(false);
  app.render();
  await vi.advanceTimersByTimeAsync(0);
  expect(show).not.toHaveBeenCalled();
  finishReport({ raw: '{}', appVersion: '1.9.9', adapterVersion: 6, selectorCounts: [1, 1, 1, 1] });
  await reporting;
  const { report } = app.render();
  expect(report?.preview.provider).toBe('claude');
  await vi.advanceTimersByTimeAsync(0);
  expect(show).not.toHaveBeenCalled();

  report!.onCancel();
  expect(app.render().report).toBeUndefined();
  await vi.advanceTimersByTimeAsync(0);
  expect(hide.mock.calls).toEqual([['claude']]);
  expect(show.mock.calls).toEqual([['claude']]);
  app.unmount();
});

it.each(['cache-failed', 'downgraded'])('keeps a %s adapter notice visible when a parallel update succeeds', (kind) => {
  const app = mountApp();
  const notify = vi.mocked(host.adapter.onNotice).mock.calls[0][0];
  notify({ provider: 'claude', kind, version: 5 });
  notify({ provider: 'grok', kind: 'updated', version: 9 });
  const { alerts, statuses } = app.render();
  if (kind === 'cache-failed') {
    expect(alerts).toContain(`Claude: ${t('provider.adapterCacheFailed', 'en')}`);
  } else {
    expect(statuses).toContain('Claude adapter downgraded to v5.');
  }
  app.unmount();
});

it('retries failed connection updates, resyncs missed changes and cleans up once', async () => {
  const stop = vi.fn();
  const subscribe = vi.mocked(host.connections.onUpdate)
    .mockRejectedValueOnce(new Error('listener unavailable'))
    .mockResolvedValue(stop);
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  expect(app.render().alerts).toHaveLength(1);
  const state = { ...app.render().focus.states.chatgpt, webview: 'loaded' as const, login: 'logged_in' as const };
  vi.mocked(host.connections.get).mockResolvedValue([state]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(subscribe).toHaveBeenCalledTimes(2);
  expect(app.render().alerts).toHaveLength(0);
  expect(app.render().focus.states.chatgpt.login).toBe('logged_in');
  subscribe.mock.calls[1][0]({ ...state, login: 'logged_out' });
  expect(app.render().focus.states.chatgpt.login).toBe('logged_out');
  app.unmount();
  expect(stop).toHaveBeenCalledTimes(1);
});

it('keeps live updates while retrying the initial snapshot and cancels retry on unmount', async () => {
  vi.mocked(host.connections.get).mockRejectedValue(new Error('snapshot unavailable'));
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(1000);
  expect(host.connections.get).toHaveBeenCalledTimes(2);
  expect(host.connections.onUpdate).toHaveBeenCalledTimes(1);
  expect(app.render().alerts).toHaveLength(1);
  app.unmount();
  await vi.advanceTimersByTimeAsync(5000);
  expect(host.connections.get).toHaveBeenCalledTimes(2);
});

it('retains a login change that arrives while the snapshot is in flight', async () => {
  let resolve!: (snapshot: Awaited<ReturnType<typeof host.connections.get>>) => void;
  vi.mocked(host.connections.get).mockReturnValue(new Promise((done) => { resolve = done; }));
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  const before = app.render().focus.states.chatgpt;
  vi.mocked(host.connections.onUpdate).mock.calls[0][0]({ ...before, login: 'logged_in' });
  resolve([before]);
  await vi.advanceTimersByTimeAsync(0);
  expect(app.render().focus.states.chatgpt.login).toBe('logged_in');
  app.unmount();
});

it.each(['side', 'center'] as const)('restores a saved Meta %s pane when its ref mounts before effects', async (meta) => {
  const settings = defaultSettings();
  vi.mocked(host.settings.get).mockResolvedValue({
    ...settings, standbyProvider: 'grok', openProviders: ['meta', 'grok'],
    presentation: { ...settings.presentation, meta },
  });
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  const { focus } = app.render();
  expect(focus.providers).toContain('meta');
  expect(focus.presentation.meta).toBe(meta);
  focus.setPaneRef('meta', {} as HTMLElement);
  focus.setPaneRef('meta', {} as HTMLElement);
  await vi.advanceTimersByTimeAsync(0);
  expect(host.provider.open).toHaveBeenCalledTimes(1);
  expect(host.provider.open).toHaveBeenCalledWith('meta', expect.anything());
  app.unmount();
});

async function mountReadyApp() {
  vi.mocked(host.connections.get).mockResolvedValue([{
    provider: 'claude', webview: 'loaded', login: 'logged_in', dom: 'ready', thinking: false, lastStatusAt: 1,
  }]);
  vi.spyOn(host.app, 'version').mockResolvedValue('test');
  vi.spyOn(host.provider, 'send').mockImplementation(async (provider) => {
    publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: 'answer', transport: 'pull' });
  });
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  expect(await app.render().input.onSend('question')).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  return app;
}

it.each(['stop', 'blocked', 'error'] as const)('offers Stop throughout replay preflight and releases it on %s', async (outcome) => {
  const app = await mountReadyApp();
  const current = app.render();
  const panel = new ReplayPanel(current.replay);
  let finish!: () => void;
  vi.mocked(host.connections.get).mockReturnValueOnce(new Promise((resolve, reject) => {
    finish = () => {
      if (outcome === 'error') reject(new Error('preflight unavailable'));
      else resolve(outcome === 'blocked' ? [] : [current.focus.states.claude]);
    };
  }));
  const replay = panel.startReplay({ kind: 'last', snapshot: getLastSnapshot()! });
  await vi.advanceTimersByTimeAsync(0);
  const duringPreflight = app.render();
  if (outcome === 'stop') duringPreflight.input.onCancel();
  finish();
  await replay;
  expect(duringPreflight.input.isProcessing).toBe(true);
  expect(duringPreflight.messages).toEqual(current.messages);
  expect(app.render().input.isProcessing).toBe(false);
  expect(app.render().messages).toEqual(current.messages);
  expect(host.provider.send).toHaveBeenCalledTimes(1);
  app.unmount();
});

it('keeps the replacement send locked when a stopped Free replay finishes teardown', async () => {
  const app = await mountReadyApp();
  let releaseStop!: () => void;
  vi.spyOn(host.provider, 'stop').mockReturnValue(new Promise((resolve) => { releaseStop = resolve; }));
  vi.mocked(host.provider.send).mockResolvedValueOnce(undefined);
  const replay = replaySnapshot({ snapshot: getLastSnapshot()! }, app.render().replay).catch((error: Error) => error);
  await vi.advanceTimersByTimeAsync(0);
  expect(host.provider.send).toHaveBeenCalledTimes(2);
  app.render().input.onCancel();
  let finishLookup!: () => void;
  vi.mocked(host.connections.get).mockReturnValueOnce(new Promise((resolve) => { finishLookup = () => resolve([]); }));
  await app.render().input.onSend('replacement');
  await vi.advanceTimersByTimeAsync(0);
  releaseStop();
  const outcome = await replay;
  await vi.advanceTimersByTimeAsync(0);
  const replacement = app.render();
  finishLookup();
  await vi.advanceTimersByTimeAsync(0);
  expect(replacement.input.isProcessing).toBe(true);
  expect(replacement.focus.processTrace?.steps.at(-1)?.status).toBe('pending');
  expect(outcome).toBeInstanceOf(Error);
  app.unmount();
});

it('clears the active header and trace when a serial replay fails', async () => {
  vi.mocked(host.connections.get).mockResolvedValue(DEFAULT_FREE_TARGET_PROVIDERS.map((provider) => ({
    provider, webview: 'loaded', login: 'logged_in', dom: 'ready', thinking: false, lastStatusAt: 1,
  })));
  const send = vi.spyOn(host.provider, 'send').mockImplementation(async (provider) => {
    publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: 'answer', transport: 'pull' });
  });
  vi.spyOn(history, 'loadConversationSessions').mockReturnValue([createConversationSession({ mode: 'debate' })]);
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  await app.render().input.onSend('debate');
  await vi.advanceTimersByTimeAsync(0);
  const original = getLastSnapshot()!;
  expect(original.graphId).toBe('debate');
  send.mockImplementationOnce(async (provider) => {
    publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: '[Error: offline]', transport: 'pull' });
  });
  await expect(replaySnapshot({ snapshot: original }, app.render().replay)).rejects.toThrow('offline');
  const settled = app.render();
  expect(settled.input.isProcessing).toBe(false);
  expect(settled.focus.processTrace?.currentStatus).toBe('');
  expect(settled.focus.processTrace?.steps[0].status).toBe('error');
  expect(settled.headerLabels).toContain(t('processTrace.settled', 'en'));
  app.unmount();
});

it.each([true, false])('keeps restored history for the first ordinary send after replay (success %s)', async (success) => {
  const first = await mountReadyApp();
  const snapshot = getLastSnapshot()!;
  const saved = createConversationSession({ id: 'restored', messages: [
    { id: 'old', role: 'user', content: 'earlier topic' }, ...first.render().messages,
  ] });
  const claude = first.render().focus.states.claude;
  first.unmount();
  vi.spyOn(history, 'loadConversationSessions').mockReturnValue([createConversationSession({ id: 'other' }), saved]);
  vi.mocked(host.connections.get).mockResolvedValue([claude, { ...claude, provider: 'gemini' }]);
  const reset = vi.spyOn(host.provider, 'newSession').mockResolvedValue(undefined);
  const send = vi.mocked(host.provider.send).mockClear();
  send.mockImplementationOnce(async (provider) => {
    publishBridgeMessage({
      v: 1, action: 'RESPONSE_DONE', provider, transport: 'pull',
      payload: success ? 'replay only' : '[Error: unavailable]',
    });
  });
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  app.render().sidebar.onSelectSession(saved);
  await replaySnapshot({ snapshot }, app.render().replay);
  expect(reset.mock.calls).toEqual([['claude']]);
  expect(send.mock.calls[0][1]).not.toContain('earlier topic');
  expect(await app.render().input.onSend('next question')).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(reset.mock.calls).toEqual([['claude'], ['gemini']]);
  expect(send.mock.calls.slice(1)).toEqual([
    ['claude', expect.stringContaining('earlier topic')],
    ['gemini', expect.stringContaining('earlier topic')],
  ]);
  expect(send.mock.calls.at(-1)?.[1]).not.toContain('replay only');
  app.unmount();
});

it('exports the new snapshot after replay only in the originating conversation', async () => {
  const app = await mountReadyApp();
  const original = getLastSnapshot()!;
  expect(await replaySnapshot({ snapshot: original }, app.render().replay)).toMatchObject({ ok: true });
  const replayed = getLastSnapshot()!;
  expect(replayed.snapshotId).not.toBe(original.snapshotId);
  const save = vi.spyOn(host.share, 'exportMarkdown').mockResolvedValue('chat.md');
  app.render().exportMarkdown();
  await vi.advanceTimersByTimeAsync(0);
  expect(save.mock.calls[0][1]).toContain(`Latest snapshot: ${replayed.snapshotId}`);
  expect(save.mock.calls[0][1]).toContain('Latest workflow: free');
  app.render().sidebar.onSelectSession(createConversationSession({ id: 'copy', messages: app.render().messages }));
  app.render().exportMarkdown();
  await vi.advanceTimersByTimeAsync(0);
  expect(save.mock.calls[1][1]).not.toContain('Latest snapshot:');
  app.unmount();
});

it('keeps the complete provider answer starting with Error: in chat and restored context', async () => {
  const app = await mountReadyApp();
  const answer = 'Error: ENOENT\nThe requested file does not exist.';
  vi.mocked(host.provider.send).mockImplementationOnce(async (provider) => {
    publishBridgeMessage({ v: 1, action: 'RESPONSE_CHUNK', provider, payload: 'Error: ENOENT', transport: 'pull' });
    publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: answer, transport: 'pull' });
  });
  await app.render().input.onSend('Explain this error');
  await vi.advanceTimersByTimeAsync(0);
  const { focus, messages } = app.render();
  expect(messages.at(-1)).toMatchObject({ provider: 'claude', content: answer, final: true });
  expect(messages.at(-1)?.modeRole).toBeUndefined();
  expect(focus.processTrace?.steps.at(-1)).toMatchObject({ provider: 'claude', status: 'done', content: answer });
  expect(buildConversationReplayContext(createConversationSession({ messages }).messages)).toContain(answer);
  app.unmount();
});

it.each(['provider error', 'dispatch rejection'] as const)('preserves a failed Free partial on %s', async (failure) => {
  const app = await mountReadyApp();
  vi.mocked(host.provider.send).mockImplementationOnce(async (provider) => {
    publishBridgeMessage({ v: 1, action: 'RESPONSE_CHUNK', provider, payload: 'partial', transport: 'pull' });
    if (failure === 'dispatch rejection') throw new Error('send failed');
    publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: '[Error: bridge degraded]', transport: 'pull' });
  });
  await app.render().input.onSend('next');
  await vi.advanceTimersByTimeAsync(0);
  const { focus, messages } = app.render();
  expect(messages.at(-1)).toMatchObject({ content: 'partial', final: true, modeRole: expect.stringContaining('Failed') });
  expect(buildConversationReplayContext(messages)).not.toContain('partial');
  expect(focus.processTrace?.steps.map((step) => step.status)).toEqual(['error', 'error']);
  app.unmount();
});

it('reports a failed pre-send drain instead of completing a wholly unsent replay', async () => {
  const app = await mountReadyApp();
  abandonProviderResponse('claude');
  vi.spyOn(host.provider, 'evalWithCallback').mockRejectedValue(new Error('unreadable outbox'));
  const replay = replaySnapshot({ snapshot: getLastSnapshot()! }, app.render().replay).catch((error: Error) => error);
  await vi.advanceTimersByTimeAsync(1000);
  const result = await replay;
  expect(host.provider.send).toHaveBeenCalledTimes(1);
  const { focus, messages } = app.render();
  expect(focus.processTrace?.steps.map((step) => step.status)).toEqual(['error', 'error']);
  expect(messages.at(-1)).toMatchObject({ provider: 'claude', final: true, content: expect.stringContaining('[Error:') });
  expect(messages.at(-2)).toMatchObject({ role: 'user', final: false });
  expect(result).toBeInstanceOf(Error);
  app.unmount();
});

it.each(['debate', 'consult'] as const)('finalizes interrupted %s partials on timeout cancellation or peer failure', async (mode) => {
  vi.mocked(host.connections.get).mockResolvedValue(DEFAULT_FREE_TARGET_PROVIDERS.map((provider) => ({
    provider, webview: 'loaded', login: 'logged_in', dom: 'ready', thinking: false, lastStatusAt: 1,
  })));
  vi.spyOn(host.provider, 'stop').mockResolvedValue(undefined);
  vi.spyOn(host.provider, 'eval').mockResolvedValue(undefined);
  vi.spyOn(host.provider, 'evalWithCallback').mockResolvedValue('[]');
  vi.spyOn(host.provider, 'send').mockImplementation(async (provider) => {
    if (mode === 'consult' && provider === DEFAULT_CONSULT_ROLES.first) {
      publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: '[Error: adapter not installed]', transport: 'pull' });
    } else {
      publishBridgeMessage({ v: 1, action: 'RESPONSE_CHUNK', provider, payload: 'partial', transport: 'pull' });
    }
  });
  const app = mountApp();
  app.render().sidebar.onSelectSession(createConversationSession({ mode }));
  await vi.advanceTimersByTimeAsync(0);
  expect(await app.render().input.onSend('question')).toBe(true);
  if (mode === 'debate') {
    await vi.advanceTimersByTimeAsync(STEP_TIMEOUT_MS);
    expect(chooseStepTimeoutAction('cancel')).toBe(true);
  }
  await vi.advanceTimersByTimeAsync(0);
  const { focus, messages } = app.render();
  expect(messages.find((message) => message.content === 'partial')).toMatchObject({
    final: true, modeRole: expect.stringContaining('Cancelled'),
  });
  expect(buildConversationReplayContext(messages)).toBe('User:\nquestion');
  expect(focus.processTrace?.steps.map((step) => step.status)).toEqual(mode === 'debate' ? ['error'] : ['error', 'error']);
  app.unmount();
});

it('shows a late Free recipient as skipped and resets it before its first restored prompt', async () => {
  const claude = {
    provider: 'claude' as const, webview: 'loaded' as const, login: 'logged_in' as const,
    dom: 'ready' as const, thinking: false, lastStatusAt: 1,
  };
  const grok = { ...claude, provider: 'grok' as const };
  vi.mocked(host.connections.get).mockResolvedValueOnce([claude, { ...grok, login: 'logged_out' }])
    .mockResolvedValue([claude, grok]);
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  app.render().sidebar.onSelectSession(createConversationSession({
    messages: [{ role: 'user', id: 'old', content: 'saved topic' }],
  }));
  const reset = vi.spyOn(host.provider, 'newSession').mockImplementation(async (provider) => {
    if (provider === 'claude') {
      vi.mocked(host.connections.onUpdate).mock.calls[0][0](grok);
      app.render();
    }
  });
  const send = vi.spyOn(host.provider, 'send').mockImplementation(async (provider) => {
    publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: 'answer', transport: 'pull' });
  });
  await app.render().input.onSend('first');
  await vi.advanceTimersByTimeAsync(0);
  expect(send.mock.calls.map(([provider]) => provider)).toEqual(['claude']);
  const trace = app.render().focus.processTrace;
  expect(trace?.steps.find((step) => step.provider === 'grok')?.status).toBe('skipped');
  await app.render().input.onSend('second');
  await vi.advanceTimersByTimeAsync(0);
  expect(reset.mock.calls).toEqual([['claude'], ['grok']]);
  expect(send.mock.calls.at(-1)).toEqual(['grok', expect.stringContaining('saved topic')]);
  app.unmount();
});

it('keeps the queued composer text and attachment local when stopped during the previous save', async () => {
  vi.mocked(host.settings.get).mockResolvedValue({ ...defaultSettings(), snapshotPersistence: true });
  let finishSave!: () => void;
  const save = vi.spyOn(host.snapshot, 'save').mockReturnValueOnce(new Promise((resolve) => { finishSave = resolve; }));
  const app = await mountReadyApp();
  const previous = app.render();

  // Render InputBar immediately after App so its hooks keep their slots across renders.
  function composer() {
    let textarea!: { value: string; onChange: (event: unknown) => void };
    let fileInput!: { onChange: (event: unknown) => Promise<void> };
    const buttons = new Map<ReactNode, () => void>();
    function visit(node: ReactNode) {
      if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return;
      if (node.type === 'textarea') textarea = node.props as typeof textarea;
      if (node.type === 'input') fileInput = node.props as typeof fileInput;
      if (node.type === 'button' && node.props.onClick) buttons.set(node.props.children, node.props.onClick);
      Children.forEach(node.props.children, visit);
    }
    visit(InputBar(app.render().input));
    return { textarea, fileInput, buttons };
  }

  const file = new File(['private contents'], 'notes.txt');
  const question = 'Summarize these notes';
  const content = formatInsertedFilePrompt(await readTextFileForInsert(file), question);
  try {
    expect(save).toHaveBeenCalledOnce();
    expect(previous.input.isProcessing).toBe(false);
    const draft = composer();
    draft.textarea.onChange({ target: { value: question } });
    await draft.fileInput.onChange({ currentTarget: { files: [file] } });
    composer().buttons.get(t('input.send', 'en'))!();
    await vi.advanceTimersByTimeAsync(0);
    const queued = composer();
    expect(queued.textarea.value).toBe('');
    const accepted = app.render();
    queued.buttons.get(t('input.stop', 'en'))!();
    expect(accepted.focus.processTrace).toEqual(previous.focus.processTrace);
    expect(accepted.messages.at(-1)).toMatchObject({ role: 'user', content, final: false });
  } finally {
    finishSave();
    await vi.advanceTimersByTimeAsync(0);
  }
  const { messages } = app.render();
  expect(host.provider.send).toHaveBeenCalledOnce();
  expect(messages).toEqual([...previous.messages, expect.objectContaining({ role: 'user', content, final: false })]);
  expect(buildConversationReplayContext(messages)).toBe(buildConversationReplayContext(previous.messages));
  app.unmount();
});

it('stores the finished turn on its own before appending a follow-up inside the save delay', async () => {
  const writes: string[] = [];
  let stored: string | null = null;
  Object.assign(window, {
    localStorage: {
      getItem: (key: string) => key === history.CONVERSATION_SESSIONS_STORAGE_KEY ? stored : null,
      setItem: (key: string, value: string) => {
        if (key !== history.CONVERSATION_SESSIONS_STORAGE_KEY) return;
        writes.push(value);
        stored = value;
      },
    },
  });
  const app = await mountReadyApp();
  const answered = app.render();
  // Schedule the delayed save for this render, as the browser does once the answer is final.
  const [schedule] = vi.mocked(useEffect).mock.calls.find(([, deps]) => deps?.includes(answered.sidebar.sessions))!;
  const cancel = schedule();
  expect(writes).toEqual([]);
  expect(await answered.input.onSend('follow-up')).toBe(true);
  // A follow-up that cannot fit must not take the finished answer down with it.
  expect(writes).toHaveLength(1);
  expect(history.loadConversationSessions()[0].messages.map(({ content }) => content)).toEqual(['question', 'answer']);
  expect(app.render().messages.at(-1)).toMatchObject({ role: 'user', content: 'follow-up' });
  await vi.advanceTimersByTimeAsync(0);
  if (typeof cancel === 'function') cancel();
  app.unmount();
});

it('keeps a stopped question local across a switch and a follow-up to another provider', async () => {
  const claude = {
    provider: 'claude' as const, webview: 'loaded' as const, login: 'logged_in' as const,
    dom: 'ready' as const, thinking: false, lastStatusAt: 1,
  };
  const gemini = { ...claude, provider: 'gemini' as const };
  vi.mocked(host.connections.get).mockResolvedValue([claude]);
  vi.spyOn(host.app, 'version').mockResolvedValue('test');
  vi.spyOn(host.provider, 'newSession').mockResolvedValue(undefined);
  const send = vi.spyOn(host.provider, 'send').mockImplementation(async (provider) => {
    publishBridgeMessage({ v: 1, action: 'RESPONSE_DONE', provider, payload: 'answer', transport: 'pull' });
  });
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  let finish!: () => void;
  vi.mocked(host.connections.get).mockReturnValueOnce(new Promise((resolve) => { finish = () => resolve([claude]); }));
  expect(await app.render().input.onSend('private draft')).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  app.render().input.onCancel();
  const saved = createConversationSession({ id: 'saved', messages: app.render().messages });
  expect(saved.messages.map((message) => message.content)).toEqual(['private draft']);
  app.render().sidebar.onSelectSession(createConversationSession({ id: 'other' }));
  finish();
  await vi.advanceTimersByTimeAsync(0);
  expect(app.render().messages).toEqual([]);
  expect(send).not.toHaveBeenCalled();

  app.render().sidebar.onSelectSession(saved);
  const update = vi.mocked(host.connections.onUpdate).mock.calls[0][0];
  update({ ...claude, login: 'logged_out' });
  update(gemini);
  vi.mocked(host.connections.get).mockResolvedValue([gemini]);
  expect(await app.render().input.onSend('follow up')).toBe(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenCalledWith('gemini', expect.stringContaining('follow up'));
  expect(send.mock.calls[0][1]).not.toContain('private draft');
  expect(buildConversationReplayContext(app.render().messages)).toBe('User:\nfollow up\n\nGemini:\nanswer');
  app.unmount();
});

it('keeps malformed title status fields out of the provider state used by diagnostics', async () => {
  const app = mountApp();
  await vi.advanceTimersByTimeAsync(0);
  const status = (payload: unknown) => publishBridgeMessage({
    v: 1, action: 'STATUS_REPORT', provider: 'chatgpt', transport: 'title', payload,
  });
  status({ bridge: 'degraded', reason: 'pull_failed' });
  for (const bridge of [{ unexpected: true }, 'invalid', 1]) {
    status({ bridge, reason: 'wrong' });
    expect(app.render().focus.states.chatgpt).toMatchObject({ bridge: 'degraded', bridgeReason: 'pull_failed' });
  }
  status({ bridge: 'ok', reason: { unexpected: true } });
  expect(app.render().focus.states.chatgpt.bridge).toBe('ok');
  expect(app.render().focus.states.chatgpt.bridgeReason).toBeUndefined();
  app.unmount();
});
