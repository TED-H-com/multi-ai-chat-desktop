import { OUTBOX_MAX_BYTES, POLL_PULL_MS, PULL_MAX_DECODED_BYTES } from '../../shared/constants';
import type { AIProvider, BridgeMessage } from '../../shared/types';
import { host } from '../host';
import { ProviderPageReloadedError, ProviderResponseError } from '../workflow/providerResponse';
import { publishBridgeMessage } from './bus';

export const DONE_WATCHDOG_MS = 5000;
// Adjacent batches together fill at least one pull budget. Allow a final partial batch.
const DONE_MAX_BATCHES = 2 * Math.ceil(OUTBOX_MAX_BYTES / PULL_MAX_DECODED_BYTES) + 1;
export const AWAITING_MAX_MS = 10 * 60 * 1000;
export const AWAITING_ABSOLUTE_MAX_MS = 60 * 60 * 1000;

interface AbandonedResponse {
  bootId?: string;
  cancelled: boolean;
  cancellation?: Promise<void>;
}

const lastConsumed = new Map<string, { bootId: string; mid: number }>();
const pending = new Set<AIProvider>();
const abandoned = new Map<AIProvider, AbandonedResponse>();
const degraded = new Set<AIProvider>();
const pollTimers = new Map<AIProvider, ReturnType<typeof globalThis.setInterval>>();
const pullInflight = new Map<AIProvider, { promise: Promise<void>; force: boolean }>();
const activeBoot = new Map<AIProvider, string>();
const bootEpoch = new Map<AIProvider, number>();
// Survives resetProviderBootState so a later check-in can tell a new document from the one the reset dropped.
const lastSeenBoot = new Map<AIProvider, string>();
const bootRotationListeners = new Set<(provider: AIProvider) => void>();
const doneTimers = new Map<AIProvider, ReturnType<typeof globalThis.setTimeout>>();
const awaitingEpoch = new Map<AIProvider, number>();
const synthesizeInflight = new Map<AIProvider, { token: symbol; promise: Promise<void> }>();
let subscriptionPromise: Promise<() => void> | undefined;
let cleanupSubscription: (() => void) | undefined;
let refCount = 0;

export async function startBridgePull(): Promise<() => void> {
  refCount += 1;
  if (!subscriptionPromise) {
    subscriptionPromise = host.bridge.subscribeTitle(handleTitleMessage).then(
      (cleanup) => {
        cleanupSubscription = cleanup;
        return cleanup;
      },
      (error: unknown) => {
        subscriptionPromise = undefined;
        throw error;
      },
    );
  }
  try {
    await subscriptionPromise;
  } catch (error) {
    refCount = Math.max(0, refCount - 1);
    throw error;
  }
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0 && cleanupSubscription) {
      cleanupSubscription();
      cleanupSubscription = undefined;
      subscriptionPromise = undefined;
      for (const provider of [...pending]) setProviderAwaiting(provider, false);
      for (const timer of doneTimers.values()) globalThis.clearTimeout(timer);
      doneTimers.clear();
    }
  };
}

export function onProviderBootRotation(listener: (provider: AIProvider) => void): () => void {
  bootRotationListeners.add(listener);
  return () => bootRotationListeners.delete(listener);
}

export function handleTitleMessage(message: BridgeMessage): void {
  if (message.transport === 'title' && message.action !== 'STATUS_REPORT') return;
  const payload = message.payload as { bulkReady?: number; doneReady?: boolean; doneMid?: number } | undefined;
  if (message.provider && message.bootId) {
    const consumed = lastConsumed.get(message.provider);
    const current = activeBoot.get(message.provider);
    if (current !== message.bootId) {
      // The first boot the host ever sees is startup. A reset clears activeBoot, so fall back to the
      // last bootId this host ever saw. Only a genuinely different document counts as a rotation.
      const previous = current ?? lastSeenBoot.get(message.provider);
      const rotated = previous !== undefined && previous !== message.bootId;
      bootEpoch.set(message.provider, (bootEpoch.get(message.provider) ?? 0) + 1);
      activeBoot.set(message.provider, message.bootId);
      lastSeenBoot.set(message.provider, message.bootId);
      // Polling can beat even the first title for this document.
      if (consumed?.bootId !== message.bootId) lastConsumed.delete(message.provider);
      recoverProvider(message.provider);
      const stoppedBoot = abandoned.get(message.provider)?.bootId;
      if (rotated || (stoppedBoot && stoppedBoot !== message.bootId)) abandoned.delete(message.provider);
      if (rotated) notifyProviderBootRotation(message.provider);
    }
    if (payload?.doneReady === true && typeof payload.doneMid === 'number' &&
        consumed?.bootId === message.bootId && payload.doneMid <= consumed.mid) return;
  }
  publish(message);
  if (!message.provider) return;
  if (typeof payload?.bulkReady === 'number' && payload.bulkReady > 0) {
    void pullProvider(message.provider);
    if (payload.doneReady === true) armDoneWatchdog(message.provider);
  }
}

export function recoverProvider(provider: AIProvider): void {
  clearDoneWatchdog(provider);
  if (!degraded.delete(provider)) return;
  publish({
    v: 1,
    action: 'STATUS_REPORT',
    provider,
    payload: { bridge: 'ok' },
    transport: 'local',
  });
  if (pending.has(provider)) ensurePoll(provider);
}

export function resetProviderPullState(provider: AIProvider): void {
  // Preserve activeBoot/lastConsumed so retry cannot re-deliver already consumed outbox entries.
  recoverProvider(provider);
}

export function resetProviderBootState(provider: AIProvider): void {
  bootEpoch.set(provider, (bootEpoch.get(provider) ?? 0) + 1);
  activeBoot.delete(provider);
  lastConsumed.delete(provider);
  recoverProvider(provider);
}

export function abandonProviderResponse(provider: AIProvider, cancelled = false): AbandonedResponse {
  const bootId = activeBoot.get(provider) ?? lastConsumed.get(provider)?.bootId ?? lastSeenBoot.get(provider);
  const response = { bootId, cancelled };
  abandoned.set(provider, response);
  setProviderAwaiting(provider, false);
  return response;
}

export function expireProviderResponse(provider: AIProvider): void {
  if (!pending.has(provider)) return;
  const response = abandonProviderResponse(provider);
  response.cancellation = cancelCapture(provider, response).catch(() => undefined);
}

async function cancelCapture(provider: AIProvider, response: AbandonedResponse): Promise<void> {
  const boot = response.bootId ?? activeBoot.get(provider);
  const samePage = boot ? `window.__MAC_BRIDGE__.bootId === ${JSON.stringify(boot)} && ` : '';
  const message = JSON.stringify({ v: 1, action: 'CANCEL_WORKFLOW', provider });
  await host.provider.eval(provider, `window.__MAC_BRIDGE__ && ${samePage}window.__MAC_BRIDGE__.dispatch(${message});`);
  response.cancelled = true;
}

// A stopped page can still have unacknowledged replies, including batches beyond
// the first 1 MB. Drain before registering a replacement, even on legacy pages.
export function drainAbandonedResponses(provider: AIProvider): Promise<void> | undefined {
  const response = abandoned.get(provider);
  if (response) return releaseAndDrain(provider, response);
}

async function releaseAndDrain(provider: AIProvider, response: AbandonedResponse): Promise<void> {
  const epoch = bootEpoch.get(provider);
  const checkCurrent = () => {
    if (abandoned.get(provider) !== response || bootEpoch.get(provider) !== epoch) {
      throw new ProviderPageReloadedError(provider);
    }
  };
  // An empty outbox does not mean the old engine wait has ended. Join a
  // pending timeout cancellation and retry a refused cancellation or Stop.
  if (response.cancellation) await response.cancellation;
  checkCurrent();
  if (!response.cancelled) {
    try {
      await cancelCapture(provider, response);
    } catch {
      checkCurrent();
      throw new ProviderResponseError(provider, '[Error: bridge degraded]', 'bridge degraded');
    }
    checkCurrent();
  }
  await pullProviderInner(provider, { force: true, drainAfter: 0 });
  checkCurrent();
  abandoned.delete(provider);
  recoverProvider(provider);
}

export function setProviderAwaiting(provider: AIProvider, awaiting: boolean): void {
  awaitingEpoch.set(provider, (awaitingEpoch.get(provider) ?? 0) + 1);
  clearDoneWatchdog(provider);
  if (awaiting) {
    // Coalesce work within this attempt only. Old completions check their
    // epoch and promise/token before publishing or clearing the new work.
    pullInflight.delete(provider);
    synthesizeInflight.delete(provider);
    pending.add(provider);
    ensurePoll(provider);
    return;
  }
  pending.delete(provider);
  const timer = pollTimers.get(provider);
  if (timer !== undefined) globalThis.clearInterval(timer);
  pollTimers.delete(provider);
}

function ensurePoll(provider: AIProvider): void {
  if (pollTimers.has(provider) || degraded.has(provider)) return;
  const timer = globalThis.setInterval(() => {
    if (pending.has(provider)) void pullProvider(provider);
  }, POLL_PULL_MS);
  pollTimers.set(provider, timer);
}

function armDoneWatchdog(provider: AIProvider): void {
  if (!pending.has(provider) || doneTimers.has(provider)) return;
  const epoch = awaitingEpoch.get(provider);
  const timer = globalThis.setTimeout(() => {
    void (async () => {
      const current = () => doneTimers.get(provider) === timer &&
        pending.has(provider) && awaitingEpoch.get(provider) === epoch;
      // Exclude an overlapping poll's progress from the first forced batch.
      const poll = pullInflight.get(provider);
      if (poll && !poll.force) await poll.promise;
      // The §7.5 final pull can span several capped §7.3 batches.
      for (let batch = 0; batch < DONE_MAX_BATCHES && current(); batch += 1) {
        const before = lastConsumed.get(provider)?.mid ?? 0;
        await pullProvider(provider, { force: true });
        if ((lastConsumed.get(provider)?.mid ?? 0) <= before) break;
      }
      if (current()) await synthesizeDone(provider, '[Error: bridge degraded]');
    })();
  }, DONE_WATCHDOG_MS);
  doneTimers.set(provider, timer);
}

function clearDoneWatchdog(provider: AIProvider): void {
  const doneTimer = doneTimers.get(provider);
  if (doneTimer !== undefined) globalThis.clearTimeout(doneTimer);
  doneTimers.delete(provider);
}

export async function pullProvider(provider: AIProvider, options: { force?: boolean } = {}): Promise<void> {
  if (degraded.has(provider) && !options.force) return;
  const turn = awaitingEpoch.get(provider);
  const existing = pullInflight.get(provider);
  if (existing) {
    if (!options.force || existing.force) return existing.promise;
    await existing.promise;
    if (!pending.has(provider) || awaitingEpoch.get(provider) !== turn) return;
    return pullProvider(provider, options);
  }
  const started = pullProviderInner(provider, options).finally(() => {
    if (pullInflight.get(provider)?.promise === started) pullInflight.delete(provider);
  });
  pullInflight.set(provider, { promise: started, force: options.force === true });
  return started;
}

async function pullProviderInner(provider: AIProvider, options: { force?: boolean; drainAfter?: number }): Promise<void> {
  if (degraded.has(provider) && !options.force) return;
  const epoch = bootEpoch.get(provider);
  const turn = awaitingEpoch.get(provider);
  const batch = await pullWithRetry(provider);
  // A callback from a closed/reloaded document cannot change the new document's state.
  if (bootEpoch.get(provider) !== epoch) {
    if (options.drainAfter !== undefined) throw new ProviderPageReloadedError(provider);
    return;
  }
  // A delayed peek may have run after the next dispatch. Leave that batch
  // untouched for the new turn. Idle pulls and explicit drains still discard.
  if (options.drainAfter === undefined && turn !== awaitingEpoch.get(provider) && pending.has(provider)) return;
  if (!batch) {
    if (turn === awaitingEpoch.get(provider)) markDegraded(provider, 'pull_failed');
    if (options.drainAfter !== undefined) throw new Error('bridge degraded');
    return;
  }
  let maxMid = 0;
  let providerBoot = activeBoot.get(provider);
  for (const message of batch) {
    if (bootEpoch.get(provider) !== epoch) return;
    if (!isBulkMessage(message)) continue;
    providerBoot ??= message.bootId;
    if (message.bootId !== providerBoot) continue;
    maxMid = Math.max(maxMid, message.mid);
    const previous = lastConsumed.get(provider);
    if (!previous || previous.bootId !== message.bootId) {
      lastConsumed.set(provider, { bootId: message.bootId, mid: 0 });
    }
    const current = lastConsumed.get(provider);
    if (current && message.mid <= current.mid) continue;
    lastConsumed.set(provider, { bootId: message.bootId, mid: message.mid });
    // Consume and ACK stale responses without publishing them to either UI or waiter.
    if (message.action !== 'REPORT_BROKEN' && (
      options.drainAfter !== undefined || turn !== awaitingEpoch.get(provider) ||
      (turn !== undefined && !pending.has(provider))
    )) continue;
    // Complete this turn before publishing: subscribers may immediately start another turn.
    if (message.action === 'RESPONSE_DONE' && pending.has(provider)) setProviderAwaiting(provider, false);
    publish({ ...message, provider, transport: 'pull' });
  }
  if (maxMid > 0 && bootEpoch.get(provider) === epoch) {
    try {
      // Navigation may reach the native webview before its HELLO reaches the control pane.
      await host.provider.eval(provider, `window.__MAC_BRIDGE__ && window.__MAC_BRIDGE__.bootId === ${JSON.stringify(providerBoot)} && window.__MAC_BRIDGE__.ackBulk(${maxMid});`);
    } catch {
      // Keep the consumption high-water mark. The next pull retries ACK without redelivery.
    }
    if (options.drainAfter !== undefined) {
      if (bootEpoch.get(provider) !== epoch) throw new ProviderPageReloadedError(provider);
      if (maxMid <= options.drainAfter) {
        markDegraded(provider, 'pull_failed');
        throw new Error('bridge degraded');
      }
      return pullProviderInner(provider, { ...options, drainAfter: maxMid });
    }
  }
}

function isBulkMessage(value: unknown): value is BridgeMessage & { bootId: string; mid: number } {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<BridgeMessage>;
  return message.v === 1 && typeof message.bootId === 'string' && message.bootId.length > 0 &&
    typeof message.mid === 'number' && Number.isSafeInteger(message.mid) && message.mid > 0 &&
    (message.action === 'RESPONSE_CHUNK' || message.action === 'RESPONSE_DONE' || message.action === 'REPORT_BROKEN');
}

function markDegraded(provider: AIProvider, reason: string): void {
  degraded.add(provider);
  // Suspend ordinary polling, but a DONE hint still requires the §7.5 forced pull.
  const timer = pollTimers.get(provider);
  if (timer !== undefined) globalThis.clearInterval(timer);
  pollTimers.delete(provider);
  publish({
    v: 1,
    action: 'STATUS_REPORT',
    provider,
    payload: { bridge: 'degraded', reason },
    transport: 'local',
  });
}

function synthesizeDone(provider: AIProvider, payload: string): Promise<void> {
  const existing = synthesizeInflight.get(provider);
  if (existing) return existing.promise;
  const epoch = awaitingEpoch.get(provider);
  const token = Symbol(provider);
  const operation = Promise.resolve()
    .then(() => {
      if (awaitingEpoch.get(provider) === epoch) return host.provider.stop(provider);
    })
    .then(() => true, () => false)
    .then((stopped) => {
      if (synthesizeInflight.get(provider)?.token !== token || awaitingEpoch.get(provider) !== epoch) return;
      abandonProviderResponse(provider, stopped);
      publish({
        v: 1,
        action: 'RESPONSE_DONE',
        provider,
        payload,
        transport: 'local',
      });
    })
    .finally(() => {
      if (synthesizeInflight.get(provider)?.token === token) synthesizeInflight.delete(provider);
    });
  synthesizeInflight.set(provider, { token, promise: operation });
  return operation;
}

function notifyProviderBootRotation(provider: AIProvider): void {
  for (const listener of [...bootRotationListeners]) listener(provider);
}

function publish(message: BridgeMessage): void {
  publishBridgeMessage(message);
}

export async function pullWithRetry(provider: AIProvider): Promise<BridgeMessage[] | null> {
  const turn = awaitingEpoch.get(provider);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (turn !== awaitingEpoch.get(provider)) return null;
    try {
      const raw = await host.provider.evalWithCallback(
        provider,
        'window.__MAC_BRIDGE__ ? window.__MAC_BRIDGE__.peekOutbox() : []',
      );
      const parsed = parsePullResult(raw);
      if (!Array.isArray(parsed)) throw new Error('pull result is not an array');
      return parsed as BridgeMessage[];
    } catch {
      if (attempt === 0) await sleep(1000);
    }
  }
  return null;
}

export function parsePullResult(raw: string): unknown {
  const parsed = JSON.parse(raw) as unknown;
  return typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

export function resetBridgePullForTests(): void {
  lastConsumed.clear();
  pending.clear();
  abandoned.clear();
  degraded.clear();
  activeBoot.clear();
  bootEpoch.clear();
  lastSeenBoot.clear();
  awaitingEpoch.clear();
  pullInflight.clear();
  synthesizeInflight.clear();
  for (const timer of pollTimers.values()) globalThis.clearInterval(timer);
  pollTimers.clear();
  for (const timer of doneTimers.values()) globalThis.clearTimeout(timer);
  doneTimers.clear();
}
