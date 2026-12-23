import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BridgeMessage } from '../../shared/types';
import { POLL_PULL_MS } from '../../shared/constants';
import { decodeTitleFrame } from '../../injected/codec';
import { onBridgeMessage, resetBusForTests } from '../bridge/bus';
import {
  DONE_WATCHDOG_MS,
  drainAbandonedResponses,
  expireProviderResponse,
  handleTitleMessage,
  pullProvider,
  resetBridgePullForTests,
  resetProviderBootState,
  setProviderAwaiting,
  startBridgePull,
} from '../bridge/pull';
import { host } from '../host';

vi.mock('../host', () => ({
  host: {
    provider: { evalWithCallback: vi.fn(), eval: vi.fn(), stop: vi.fn() },
    bridge: { subscribeTitle: vi.fn() },
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function title(bootId = 'boot-a', payload?: unknown): void {
  handleTitleMessage({ v: 1, action: 'STATUS_REPORT', provider: 'chatgpt', bootId, payload, transport: 'title' });
}

function done(bootId = 'boot-a', mid = 1): BridgeMessage {
  return { v: 1, action: 'RESPONSE_DONE', provider: 'chatgpt', bootId, mid, payload: 'answer' };
}

describe('pull lifecycle races', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    resetBusForTests();
    resetBridgePullForTests();
    vi.mocked(host.provider.evalWithCallback).mockResolvedValue('[]');
    vi.mocked(host.provider.eval).mockResolvedValue(undefined);
    vi.mocked(host.provider.stop).mockResolvedValue(undefined);
  });

  afterEach(() => {
    resetBusForTests();
    resetBridgePullForTests();
    vi.useRealTimers();
  });

  it('leaves the replacement turn’s DONE for its own pull when an older peek runs late', async () => {
    const callback = deferred<string>();
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => { if (message.transport === 'pull') messages.push(message); });
    title();
    setProviderAwaiting('chatgpt', true);
    vi.mocked(host.provider.evalWithCallback).mockReturnValueOnce(callback.promise);
    const oldPull = pullProvider('chatgpt');
    setProviderAwaiting('chatgpt', false);
    setProviderAwaiting('chatgpt', true);
    // The old eval executes after the replacement has already queued its answer.
    const batch = JSON.stringify([done()]);
    callback.resolve(batch);
    await oldPull;
    expect(messages).toEqual([]);
    expect(host.provider.eval).not.toHaveBeenCalled();

    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(batch);
    await vi.advanceTimersByTimeAsync(POLL_PULL_MS);
    expect(messages).toEqual([{ ...done(), transport: 'pull' }]);
    expect(host.provider.eval).toHaveBeenCalledExactlyOnceWith('chatgpt', expect.stringContaining('ackBulk(1)'));
  });

  it('acks a cancelled batch while idle without delivering it to the next turn on the same boot', async () => {
    const callback = deferred<string>();
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => { if (message.transport === 'pull') messages.push(message); });
    title();
    setProviderAwaiting('chatgpt', true);
    vi.mocked(host.provider.evalWithCallback).mockReturnValueOnce(callback.promise);
    const oldPull = pullProvider('chatgpt');
    setProviderAwaiting('chatgpt', false);
    const stale = [{ ...done(), action: 'RESPONSE_CHUNK' }, done('boot-a', 2)];
    callback.resolve(JSON.stringify(stale));
    await oldPull;
    expect(messages).toEqual([]);
    expect(host.provider.eval).toHaveBeenCalledWith('chatgpt', expect.stringContaining('ackBulk(2)'));

    setProviderAwaiting('chatgpt', true);
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(JSON.stringify([
      ...stale, done('boot-a', 3), { ...done('boot-a', 4), action: 'RESPONSE_CHUNK' },
    ]));
    await vi.advanceTimersByTimeAsync(POLL_PULL_MS);
    expect(messages.map((message) => message.mid)).toEqual([3]);
    expect(host.provider.eval).toHaveBeenCalledWith('chatgpt', expect.stringContaining('ackBulk(4)'));
  });

  it('waits for a pending passive cancellation before draining and never cancels twice on success', async () => {
    const cancel = deferred<void>();
    vi.mocked(host.provider.eval).mockReturnValueOnce(cancel.promise);
    title();
    setProviderAwaiting('chatgpt', true);
    expireProviderResponse('chatgpt');
    const drain = drainAbandonedResponses('chatgpt');
    await vi.advanceTimersByTimeAsync(0);
    expect(host.provider.evalWithCallback).not.toHaveBeenCalled();
    cancel.resolve();
    await drain;
    expect(host.provider.eval).toHaveBeenCalledTimes(1);
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(1);
    expect(drainAbandonedResponses('chatgpt')).toBeUndefined();
  });

  it('drops a failed cancellation on a new boot and guards the script against a new document', async () => {
    vi.mocked(host.provider.eval).mockRejectedValueOnce(new Error('blocked'));
    title();
    setProviderAwaiting('chatgpt', true);
    expireProviderResponse('chatgpt');
    await vi.advanceTimersByTimeAsync(0);
    resetProviderBootState('chatgpt');
    title('boot-b');
    expect(drainAbandonedResponses('chatgpt')).toBeUndefined();
    const dispatch = vi.fn();
    const script = new Function('window', vi.mocked(host.provider.eval).mock.calls[0][1]);
    script({ __MAC_BRIDGE__: { bootId: 'boot-b', dispatch } });
    expect(dispatch).not.toHaveBeenCalled();
    script({ __MAC_BRIDGE__: { bootId: 'boot-a', dispatch } });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({ v: 1, action: 'CANCEL_WORKFLOW', provider: 'chatgpt' });
  });

  it('does not drain the replacement boot if it rotates while cancellation is retried', async () => {
    const retry = deferred<void>();
    vi.mocked(host.provider.eval).mockRejectedValueOnce(new Error('blocked')).mockReturnValueOnce(retry.promise);
    title();
    setProviderAwaiting('chatgpt', true);
    expireProviderResponse('chatgpt');
    const drain = drainAbandonedResponses('chatgpt');
    await vi.advanceTimersByTimeAsync(0);
    expect(host.provider.eval).toHaveBeenCalledTimes(2);
    title('boot-b');
    retry.resolve();
    await expect(drain).rejects.toMatchObject({ name: 'ProviderPageReloadedError' });
    expect(host.provider.evalWithCallback).not.toHaveBeenCalled();
    expect(drainAbandonedResponses('chatgpt')).toBeUndefined();
  });

  it('does not retry a failed peek for a cancelled turn against its replacement', async () => {
    title();
    setProviderAwaiting('chatgpt', true);
    vi.mocked(host.provider.evalWithCallback).mockRejectedValueOnce(new Error('failed'));
    const oldPull = pullProvider('chatgpt');
    // Put the old retry deadline before the replacement's first independent poll.
    await vi.advanceTimersByTimeAsync(900);
    setProviderAwaiting('chatgpt', false);
    setProviderAwaiting('chatgpt', true);
    await vi.advanceTimersByTimeAsync(100);
    await oldPull;
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(POLL_PULL_MS - 100);
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(2);
  });

  it('keeps polling a new turn when the previous DONE acknowledgement completes late', async () => {
    const ack = deferred<void>();
    vi.mocked(host.provider.eval).mockReturnValueOnce(ack.promise);
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(JSON.stringify([done()]));
    title();
    setProviderAwaiting('chatgpt', true);
    const received = deferred<void>();
    onBridgeMessage((message) => {
      if (message.action === 'RESPONSE_DONE') received.resolve();
    });
    const pull = pullProvider('chatgpt');
    await received.promise;
    setProviderAwaiting('chatgpt', false);
    setProviderAwaiting('chatgpt', true);
    ack.resolve();
    await pull;

    await vi.advanceTimersByTimeAsync(POLL_PULL_MS);
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(2);
  });

  it('does not acknowledge an old document against the replacement document outbox', async () => {
    const ack = vi.fn();
    const replacementWindow = { __MAC_BRIDGE__: { bootId: 'boot-b', ackBulk: ack } };
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(JSON.stringify([done()]));
    vi.mocked(host.provider.eval).mockImplementation(async (_provider, script) => {
      // Navigation can occur in the native webview before its new title reaches the control pane.
      new Function('window', script)(replacementWindow);
    });
    title();
    await pullProvider('chatgpt');

    expect(ack).not.toHaveBeenCalled();
  });

  it('ignores a pull failure from a document that has already reloaded', async () => {
    const callback = deferred<string>();
    vi.mocked(host.provider.evalWithCallback).mockReturnValue(callback.promise);
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => messages.push(message));
    title();
    const pull = pullProvider('chatgpt');
    title('boot-b');
    callback.reject(new Error('old webview closed'));
    await vi.advanceTimersByTimeAsync(1_000);
    await pull;

    expect(messages).not.toContainEqual(expect.objectContaining({ payload: { bridge: 'degraded', reason: 'pull_failed' } }));
    vi.mocked(host.provider.evalWithCallback).mockResolvedValue('[]');
    await pullProvider('chatgpt');
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(3);
  });

  it('discards an in-flight batch invalidated by an explicit boot reset', async () => {
    const callback = deferred<string>();
    vi.mocked(host.provider.evalWithCallback).mockReturnValueOnce(callback.promise);
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => messages.push(message));
    title();
    const pull = pullProvider('chatgpt');
    resetProviderBootState('chatgpt');
    callback.resolve(JSON.stringify([done()]));
    await pull;

    expect(messages.filter((message) => message.transport === 'pull')).toEqual([]);
    expect(host.provider.eval).not.toHaveBeenCalled();
  });

  it.each([true, false])('keeps the five-second DONE deadline after pull degradation (recovered: %s)', async (recovered) => {
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => messages.push(message));
    vi.mocked(host.provider.evalWithCallback)
      .mockRejectedValueOnce(new Error('peek failed'))
      .mockResolvedValueOnce('malformed')
      .mockResolvedValueOnce(recovered ? JSON.stringify([done()]) : '[]');
    title();
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS - 1);
    expect(messages).toContainEqual(expect.objectContaining({ payload: { bridge: 'degraded', reason: 'pull_failed' } }));
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(2);
    expect(host.provider.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(3);
    expect(host.provider.stop).toHaveBeenCalledTimes(recovered ? 0 : 1);
    expect(messages.filter((message) => message.action === 'RESPONSE_DONE')).toEqual([
      expect.objectContaining(recovered
        ? { transport: 'pull', payload: 'answer' }
        : { transport: 'local', payload: '[Error: bridge degraded]' }),
    ]);
  });

  function armDegradedWatchdog() {
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce('malformed').mockResolvedValueOnce('malformed');
    title();
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 2, doneReady: true });
  }

  it('publishes the chunk and the queued DONE across separate forced pulls', async () => {
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => { if (message.action !== 'STATUS_REPORT') messages.push(message); });
    armDegradedWatchdog();
    const text = 'x'.repeat(600 * 1024);
    vi.mocked(host.provider.evalWithCallback)
      .mockResolvedValueOnce(JSON.stringify([{ ...done(), action: 'RESPONSE_CHUNK', payload: text }]))
      .mockResolvedValueOnce(JSON.stringify([{ ...done('boot-a', 2), payload: text + ' final' }]));
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    expect(messages.map(({ transport, action, mid }) => [transport, action, mid])).toEqual([
      ['pull', 'RESPONSE_CHUNK', 1], ['pull', 'RESPONSE_DONE', 2],
    ]);
    expect(messages[1].payload).toBe(text + ' final');
    expect(host.provider.eval).toHaveBeenNthCalledWith(1, 'chatgpt', expect.stringContaining('ackBulk(1)'));
    expect(host.provider.eval).toHaveBeenNthCalledWith(2, 'chatgpt', expect.stringContaining('ackBulk(2)'));
    expect(host.provider.stop).not.toHaveBeenCalled();
  });

  it('stops forced pulls when a failed ACK keeps returning the same chunk', async () => {
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => { if (message.action !== 'STATUS_REPORT') messages.push(message); });
    armDegradedWatchdog();
    vi.mocked(host.provider.eval).mockRejectedValue(new Error('ack failed'));
    vi.mocked(host.provider.evalWithCallback).mockResolvedValue(JSON.stringify([{ ...done(), action: 'RESPONSE_CHUNK' }]));
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS * 2);
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(4);
    expect(messages.map((message) => message.action)).toEqual(['RESPONSE_CHUNK', 'RESPONSE_DONE']);
    expect(messages[1]).toMatchObject({ transport: 'local', payload: '[Error: bridge degraded]' });
    expect(host.provider.stop).toHaveBeenCalledTimes(1);
  });

  it('bounds the forced pulls even if a broken outbox keeps adding chunks', async () => {
    armDegradedWatchdog();
    let mid = 0;
    vi.mocked(host.provider.evalWithCallback).mockImplementation(async () => {
      if (++mid > 32) throw new Error('too many pulls');
      return JSON.stringify([{ ...done('boot-a', mid), action: 'RESPONSE_CHUNK' }]);
    });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    expect(mid).toBeGreaterThanOrEqual(20);
    expect(mid).toBeLessThanOrEqual(32);
    expect(host.provider.stop).toHaveBeenCalledTimes(1);
  });

  it.each(['close', 'rotation', 'replacement'])('ends a forced pull loop on %s during ACK', async (change) => {
    const ack = deferred<void>();
    armDegradedWatchdog();
    vi.mocked(host.provider.evalWithCallback)
      .mockResolvedValueOnce(JSON.stringify([{ ...done(), action: 'RESPONSE_CHUNK' }]));
    vi.mocked(host.provider.eval).mockReturnValueOnce(ack.promise);
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    expect(host.provider.eval).toHaveBeenCalledOnce();
    if (change === 'close') resetProviderBootState('chatgpt');
    else if (change === 'rotation') title('boot-b');
    else setProviderAwaiting('chatgpt', true);
    ack.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(3);
    expect(host.provider.stop).not.toHaveBeenCalled();
  });

  it.each([false, true])('separates an in-flight poll from the final pull (boot reset: %s)', async (reset) => {
    const callback = deferred<string>();
    vi.mocked(host.provider.evalWithCallback).mockReturnValueOnce(callback.promise);
    title();
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    if (reset) resetProviderBootState('chatgpt');
    callback.resolve(JSON.stringify([{ ...done(), action: 'RESPONSE_CHUNK' }]));
    await vi.advanceTimersByTimeAsync(0);
    // If still current, one empty forced batch ends recovery regardless of the poll's progress.
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(reset ? 1 : 2);
    expect(host.provider.stop).toHaveBeenCalledTimes(reset ? 0 : 1);
  });

  it('names the triggering DONE even if another entry is queued before the title is written', async () => {
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'grok.com', pathname: '/' });
    vi.stubGlobal('document', { head: {}, title: '', readyState: 'complete', querySelector: () => null });
    vi.stubGlobal('window', { __MAC_APP_HOSTS__: ['grok.com'], addEventListener: vi.fn(), setTimeout, clearTimeout });
    try {
      await import('../../injected/bootstrap');
      const bridge = window.__MAC_BRIDGE__!;
      bridge.emit({ action: 'RESPONSE_CHUNK' });
      bridge.emit({ action: 'RESPONSE_DONE' });
      bridge.emit({ action: 'RESPONSE_CHUNK' });
      await vi.advanceTimersByTimeAsync(10); // HELLO restored, immediate DONE hint visible.
      expect(document.title.length).toBeLessThanOrEqual(900);
      expect(decodeTitleFrame(document.title)?.json).toMatchObject({
        action: 'STATUS_REPORT', payload: { bulkReady: 3, doneReady: true, doneMid: 2 },
      });
    } finally {
      vi.clearAllTimers();
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])('ignores a delayed DONE hint after a poll delivered the previous answer (HELLO seen: %s)', async (hello) => {
    const replies: unknown[] = [];
    onBridgeMessage((message) => { if (message.action === 'RESPONSE_DONE') replies.push(message.payload); });
    if (hello) title();
    setProviderAwaiting('chatgpt', true);
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(JSON.stringify([done()]));
    await vi.advanceTimersByTimeAsync(POLL_PULL_MS);
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true, doneMid: 1 });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    expect(host.provider.stop).not.toHaveBeenCalled();
    expect(replies).toEqual(['answer']);

    title('boot-a', { bulkReady: 1, doneReady: true, doneMid: 2 });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    expect(host.provider.stop).toHaveBeenCalledTimes(1);
    expect(replies).toEqual(['answer', '[Error: bridge degraded]']);
  });

  it('does not postpone the first DONE deadline on a repeated hint', async () => {
    title();
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS - 100);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(host.provider.stop).toHaveBeenCalledTimes(1);
  });

  it('does not reuse the old forced peek for the replacement DONE deadline', async () => {
    const callback = deferred<string>();
    const replies: unknown[] = [];
    onBridgeMessage((message) => { if (message.action === 'RESPONSE_DONE') replies.push(message.payload); });
    title();
    setProviderAwaiting('chatgpt', true);
    // Offset the watchdog so it does not coincide with the ordinary 500 ms poll.
    await vi.advanceTimersByTimeAsync(1);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS - 1);
    vi.mocked(host.provider.evalWithCallback).mockReturnValueOnce(callback.promise);
    await vi.advanceTimersByTimeAsync(1);
    setProviderAwaiting('chatgpt', false);
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS - 1);
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(JSON.stringify([done('boot-a', 2)]));
    await vi.advanceTimersByTimeAsync(1);
    callback.resolve('[]');
    await vi.advanceTimersByTimeAsync(0);
    expect(replies).toEqual(['answer']);
    expect(host.provider.stop).not.toHaveBeenCalled();
  });

  it('releases capture passively before reuse if the watchdog Stop failed', async () => {
    vi.mocked(host.provider.stop).mockRejectedValueOnce(new Error('blocked'));
    title();
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    await drainAbandonedResponses('chatgpt');
    expect(host.provider.eval).toHaveBeenCalledExactlyOnceWith('chatgpt', expect.stringContaining('CANCEL_WORKFLOW'));
    expect(host.provider.stop).toHaveBeenCalledOnce();
  });

  it('runs the replacement watchdog even while the previous synthetic stop is pending', async () => {
    const stop = deferred<void>();
    vi.mocked(host.provider.stop).mockReturnValueOnce(stop.promise);
    const replies: unknown[] = [];
    onBridgeMessage((message) => { if (message.action === 'RESPONSE_DONE') replies.push(message.payload); });
    title();
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    expect(host.provider.stop).toHaveBeenCalledTimes(1);
    setProviderAwaiting('chatgpt', false);
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS);
    expect(replies).toEqual(['[Error: bridge degraded]']);
    stop.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(replies).toHaveLength(1);
  });

  it('does not let an old DONE watchdog stop a new turn while its forced pull finishes', async () => {
    const callback = deferred<string>();
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => messages.push(message));
    title();
    setProviderAwaiting('chatgpt', true);
    title('boot-a', { bulkReady: 1, doneReady: true });
    await vi.advanceTimersByTimeAsync(DONE_WATCHDOG_MS - 1);
    vi.mocked(host.provider.evalWithCallback).mockReturnValueOnce(callback.promise);
    await vi.advanceTimersByTimeAsync(1);

    setProviderAwaiting('chatgpt', false);
    setProviderAwaiting('chatgpt', true);
    callback.resolve('[]');
    await vi.advanceTimersByTimeAsync(0);

    expect(host.provider.stop).not.toHaveBeenCalled();
    expect(messages.filter((message) => message.action === 'RESPONSE_DONE')).toEqual([]);
  });

  it('retries an acknowledgement failure without redelivering its response', async () => {
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => messages.push(message));
    title();
    vi.mocked(host.provider.evalWithCallback).mockResolvedValue(JSON.stringify([done()]));
    vi.mocked(host.provider.eval).mockRejectedValueOnce(new Error('ack failed'));

    await expect(pullProvider('chatgpt')).resolves.toBeUndefined();
    await pullProvider('chatgpt');
    expect(messages.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(1);
    expect(host.provider.eval).toHaveBeenCalledTimes(2);
  });

  it('skips malformed outbox entries and still delivers the valid response', async () => {
    const messages: BridgeMessage[] = [];
    onBridgeMessage((message) => messages.push(message));
    title();
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(JSON.stringify([
      null, 42, {}, { ...done(), mid: -1 }, { ...done(), mid: 1.5 },
      { ...done(), v: 2 }, { ...done(), action: 'STATUS_REPORT' }, done(),
    ]));

    await expect(pullProvider('chatgpt')).resolves.toBeUndefined();
    expect(messages.filter((message) => message.transport === 'pull')).toEqual([
      { ...done(), transport: 'pull' },
    ]);
  });

  it('can subscribe again after a failed title subscription and disposes once', async () => {
    const cleanup = vi.fn();
    vi.mocked(host.bridge.subscribeTitle)
      .mockRejectedValueOnce(new Error('listener unavailable'))
      .mockResolvedValue(cleanup);

    await expect(startBridgePull()).rejects.toThrow('listener unavailable');
    const dispose = await startBridgePull();
    dispose();
    dispose();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('shares concurrent subscriptions and keeps listening until the last caller disposes', async () => {
    const cleanup = vi.fn();
    const subscription = deferred<() => void>();
    vi.mocked(host.bridge.subscribeTitle).mockReturnValueOnce(subscription.promise);
    const first = startBridgePull();
    const second = startBridgePull();
    subscription.resolve(cleanup);
    const [disposeFirst, disposeSecond] = await Promise.all([first, second]);
    expect(host.bridge.subscribeTitle).toHaveBeenCalledTimes(1);
    disposeFirst();
    expect(cleanup).not.toHaveBeenCalled();
    disposeSecond();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('shares concurrent forced retries after a normal pull completes', async () => {
    setProviderAwaiting('chatgpt', true);
    const callback = deferred<string>();
    vi.mocked(host.provider.evalWithCallback).mockReturnValueOnce(callback.promise);
    const normal = pullProvider('chatgpt');
    const first = pullProvider('chatgpt', { force: true });
    const second = pullProvider('chatgpt', { force: true });
    callback.resolve('[]');
    await Promise.all([normal, first, second]);
    expect(host.provider.evalWithCallback).toHaveBeenCalledTimes(2);
  });

  it('acknowledges the consumed messages in the same document', async () => {
    const ack = vi.fn();
    const currentWindow = { __MAC_BRIDGE__: { bootId: 'boot-a', ackBulk: ack } };
    vi.mocked(host.provider.evalWithCallback).mockResolvedValueOnce(JSON.stringify([done('boot-a', 7)]));
    vi.mocked(host.provider.eval).mockImplementation(async (_provider, script) => {
      new Function('window', script)(currentWindow);
    });
    title();
    await pullProvider('chatgpt');
    expect(ack).toHaveBeenCalledExactlyOnceWith(7);
  });
});
