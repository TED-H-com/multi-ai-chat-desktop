import type { AIProvider, ChatMode, ModeRoles, WorkflowPresetId } from '../../shared/types';
import { AI_PROVIDERS, DEFAULT_FREE_TARGET_PROVIDERS } from '../../shared/constants';
import { getRuntimeAppVersion } from '../appVersion';
import { onBridgeMessage } from '../bridge/bus';
import { host } from '../host';
import type { Locale } from '../i18n/resolve';
import { formatI18n, t } from '../i18n/t';
import { abortWorkflow, checkAborted, getInFlightProviders } from './cancel';
import { emitSystemError, sendWorkflowStatus } from './events';
import { executeGraph, preflightGraph, workflowGraphs } from './graph';
import type { PreflightResult } from './preflight';
import { prepareWorkflowRun } from './runtime';
import type { ResponseLanguagePolicy } from './responseLanguage';
import { isProviderPageReloadedError } from './providerResponse';
import { isSendable } from './sendability';
import { persistSnapshotIfEnabled, type SnapshotPersistenceOptions } from './snapshot/persistence';
import type { SnapshotRedactionTier } from './snapshot/types';
import { tearDownWaiters } from './teardown';
import { cancelPendingStepTimeoutAction } from './stepTimeout';

export interface RunWorkflowParams {
  isCurrent?: () => boolean;
  text: string;
  context?: string;
  pendingContextProviders?: Set<AIProvider>;
  mode: ChatMode;
  presetId?: WorkflowPresetId;
  roles?: ModeRoles;
  targets?: AIProvider[];
  activeProviders?: readonly AIProvider[];
  checkpoints?: boolean;
  locale?: Locale;
  snapshotId?: string;
  snapshotPersistence?: boolean;
  onSnapshotSaveFailed?: SnapshotPersistenceOptions['onFailure'];
  snapshotRedactionTier?: SnapshotRedactionTier;
  onSnapshotRecorded?: (snapshotId: string) => void;
  responseLanguagePolicy?: ResponseLanguagePolicy;
}

export type RunWorkflowResult = { ok: true } | { ok: false; preflight: PreflightResult };

interface ActiveWorkflowRun {
  settled: Promise<void>;
  finish: () => void;
}

let activeWorkflowRun: ActiveWorkflowRun | undefined;
let workflowStartGate = Promise.resolve();

export async function runWorkflow(params: RunWorkflowParams): Promise<RunWorkflowResult> {
  // The start gate can wait for a previous run. Its eventual reset must not erase Stop.
  let cancelled = false;
  const unsubscribe = onBridgeMessage((message) => {
    if (message.action === 'CANCEL_WORKFLOW') cancelled = true;
  });
  const isCurrent = () => !cancelled && params.isCurrent?.() !== false;
  try {
    const run = await beginWorkflowRun();
    try {
      if (!isCurrent()) return { ok: true };
      return await runPreparedWorkflow({ ...params, isCurrent });
    } finally {
      run.finish();
    }
  } finally {
    unsubscribe();
  }
}

async function runPreparedWorkflow({
  isCurrent,
  text,
  context,
  pendingContextProviders,
  mode,
  presetId,
  roles,
  targets,
  activeProviders,
  checkpoints,
  locale,
  snapshotId,
  snapshotPersistence,
  onSnapshotSaveFailed,
  snapshotRedactionTier,
  onSnapshotRecorded,
  responseLanguagePolicy,
}: RunWorkflowParams): Promise<RunWorkflowResult> {
  const snapshotOptions = {
    enabled: snapshotPersistence,
    onFailure: onSnapshotSaveFailed,
    tier: snapshotRedactionTier,
    context,
  };
  try {
    const appVersion = await getRuntimeAppVersion();
    if (isCurrent?.() === false) return { ok: true };
    checkAborted();
    const graphOptions = {
      snapshotId,
      isCurrent,
      onSnapshotComplete: (snapshot: Parameters<typeof persistSnapshotIfEnabled>[0]) => {
        onSnapshotRecorded?.(snapshot.snapshotId);
        return persistSnapshotIfEnabled(snapshot, snapshotOptions);
      },
      ...(appVersion ? { appVersion } : {}),
    };
    const graph = workflowGraphs[presetId === 'brainstorm' ? presetId : mode];
    const common = { text, context, pendingContextProviders, checkpoints, locale, responseLanguagePolicy };
    if (graph.preflight.kind === 'free') {
      const snapshot = await host.connections.get();
      if (isCurrent?.() === false) return { ok: true };
      checkAborted();
      const sendable = new Set(snapshot.filter(isSendable).map((state) => state.provider));
      const active = activeProviders ?? DEFAULT_FREE_TARGET_PROVIDERS;
      const selected = [...new Set(targets ?? sendable)].filter(
        (provider) => sendable.has(provider) && active.includes(provider),
      );
      if (selected.length === 0) {
        sendWorkflowStatus('');
        if (!targets?.length) return { ok: true };
        emitSystemError(t('input.sendFailed', locale ?? 'en'));
        return { ok: false, preflight: { ok: false, unavailable: [...new Set(targets)], aliased: [] } };
      }
      await executeGraph(graph, { ...common, targets: selected }, graphOptions);
    } else {
      const preflight = await preflightGraph(graph, roles, activeProviders);
      if (isCurrent?.() === false) return { ok: true };
      checkAborted();
      if (!preflight.ok) return { ok: false, preflight };
      await executeGraph(graph, { ...common, roles }, graphOptions);
    }
    return { ok: true };
  } catch (error) {
    await tearDownWaiters(getInFlightProviders(), { stopClick: true });
    // Stop has already released the controls. A different session may be open.
    if (isCurrent?.() === false) return { ok: true };
    emitSystemError(workflowFailureText(error, locale));
    sendWorkflowStatus('');
    return { ok: true };
  }
}

function workflowFailureText(error: unknown, locale: Locale | undefined): string {
  if (isProviderPageReloadedError(error)) {
    return formatI18n(t('workflow.providerPageReloaded', locale ?? 'en'), {
      provider: AI_PROVIDERS[error.provider].name,
    });
  }
  return error instanceof Error ? error.message : String(error);
}

export function beginWorkflowRun(): Promise<ActiveWorkflowRun>;
export function beginWorkflowRun(ifBusy: 'refuse'): Promise<ActiveWorkflowRun | undefined>;
export async function beginWorkflowRun(ifBusy?: 'refuse'): Promise<ActiveWorkflowRun | undefined> {
  const releaseStartGate = await acquireWorkflowStartGate();
  try {
    const previous = activeWorkflowRun;
    if (previous && ifBusy === 'refuse') return undefined;
    if (previous) {
      const previousProviders = getInFlightProviders();
      abortWorkflow();
      cancelPendingStepTimeoutAction();
      const cleanup = tearDownWaiters(previousProviders, { stopClick: true });
      await Promise.allSettled([previous.settled, cleanup]);
    }

    prepareWorkflowRun();
    let resolveSettled = () => {};
    const run: ActiveWorkflowRun = {
      settled: new Promise<void>((resolve) => {
        resolveSettled = resolve;
      }),
      finish: () => {
        if (activeWorkflowRun === run) activeWorkflowRun = undefined;
        resolveSettled();
      },
    };
    activeWorkflowRun = run;
    return run;
  } finally {
    releaseStartGate();
  }
}

async function acquireWorkflowStartGate(): Promise<() => void> {
  const previous = workflowStartGate;
  let release = () => {};
  workflowStartGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  return release;
}

export { isSendable } from './sendability';
export { resetWorkflowRuntimeForTests } from './runtime';
export { chooseStepTimeoutAction, onStepTimeoutEvent } from './stepTimeout';
