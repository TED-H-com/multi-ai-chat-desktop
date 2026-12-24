import { AI_PROVIDERS, DEFAULT_FREE_TARGET_PROVIDERS } from '../../../shared/constants';
import type { AIProvider } from '../../../shared/types';
import { getRuntimeAppVersion } from '../../appVersion';
import { host } from '../../host';
import type { Locale } from '../../i18n/resolve';
import { t } from '../../i18n/t';
import { loadConversationSessions } from '../../ui/conversationSessions';
import { hasDispatched } from '../state';
import { executeGraph, preflightGraph, resolveRequiredRoles, workflowGraphs } from '../graph';
import type { WorkflowGraph } from '../graph';
import type { PreflightResult } from '../preflight';
import { beginWorkflowRun } from '../index';
import { checkAborted } from '../cancel';
import { responseLanguagePolicyFromPrompt, type ResponseLanguagePolicy } from '../responseLanguage';
import { sha256Hex, type SessionCheckpoint } from '../sessionCheckpoint';
import { isSendable } from '../sendability';
import { getLastSnapshot } from './recorder';
import { createLinkedSnapshotId, linkedQuestions } from './conversation';
import type { ExecutionSnapshot, RedactedValueRef } from './types';
import { isSnapshotRedactionTier } from './types';

export type SnapshotReplayErrorKind = 'parse' | 'schema' | 'not-found';

export class SnapshotReplayError extends Error {
  readonly kind: SnapshotReplayErrorKind;

  constructor(kind: SnapshotReplayErrorKind, message: string) {
    super(message);
    this.name = 'SnapshotReplayError';
    this.kind = kind;
  }
}

export type ReplayBlockReason =
  | 'unknown-graph'
  | 'graph-version-mismatch'
  | 'question-required'
  | 'checkpoint-mismatch'
  | 'wrong-conversation'
  | 'reset-failed'
  | 'busy'
  | 'missing-recipients'
  | 'preflight'
  | 'not-found';

export interface ReplayPlan {
  graph?: WorkflowGraph;
  roles: Partial<Record<string, AIProvider>>;
  targets?: AIProvider[];
  question?: string;
  needsQuestion: boolean;
  textComparable: boolean;
  priorOutputs?: Record<string, string>;
  priorHashes?: Record<string, string>;
  responseLanguagePolicy?: ResponseLanguagePolicy;
  blocked?: ReplayBlockReason;
  detail?: unknown;
}

export type ReplayResult =
  | { ok: true; plan: ReplayPlan; newSnapshotId?: string }
  | { ok: false; blocked: ReplayBlockReason; preflight?: PreflightResult; detail?: unknown };

export type PrepareReplay = (
  snapshot: ExecutionSnapshot,
  question: string,
  participants: AIProvider[],
) => Promise<'wrong-conversation' | 'reset-failed' | undefined>;

interface ReplayOptions {
  onReplayPreparing?: () => () => void;
  prepareReplay?: PrepareReplay;
  onSnapshotStart?: (snapshot: ExecutionSnapshot) => void;
  replayWithCurrentGraph?: boolean;
  onReplayWillRun?: (plan: ReplayPlan) => void;
  onReplaySettled?: () => void;
  onSnapshotComplete?: (snapshot: ExecutionSnapshot) => void | Promise<void>;
  locale?: Locale;
  responseLanguagePolicy?: ResponseLanguagePolicy;
  activeProviders?: readonly AIProvider[];
}

type ReplayInput = { snapshotId: string; question?: string; checkpoint?: SessionCheckpoint } | { snapshot: ExecutionSnapshot; question?: string };

const RESPONSE_LANGUAGE_POLICY_GRAPH_VERSION = 2;

export function parseStoredSnapshot(json: string): ExecutionSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new SnapshotReplayError('parse', 'Stored snapshot is not valid JSON.');
  }

  if (!isRecord(parsed)) throwSchemaError('Stored snapshot must be an object.');
  if (typeof parsed.snapshotId !== 'string') throwSchemaError('Stored snapshot snapshotId must be a string.');
  if (typeof parsed.graphId !== 'string') throwSchemaError('Stored snapshot graphId must be a string.');
  if (typeof parsed.graphVersion !== 'number' || !Number.isFinite(parsed.graphVersion)) {
    throwSchemaError('Stored snapshot graphVersion must be a finite number.');
  }
  if (!isSnapshotRedactionTier(parsed.redactionTier)) {
    throwSchemaError('Stored snapshot redactionTier is not recognized.');
  }
  if (!isRecord(parsed.roleMap)) throwSchemaError('Stored snapshot roleMap must be an object.');
  if (!Object.values(parsed.roleMap).every(isAIProvider)) {
    throwSchemaError('Stored snapshot roleMap values must be recognized providers.');
  }
  if (!Array.isArray(parsed.steps)) throwSchemaError('Stored snapshot steps must be an array.');
  if (!isRecord(parsed.userQuestion)) throwSchemaError('Stored snapshot userQuestion must be an object.');
  parsed.steps.forEach((step, index) => {
    if (!isRecord(step)) throwSchemaError(`Stored snapshot steps[${index}] must be an object.`);
    if (typeof step.nodeId !== 'string') throwSchemaError(`Stored snapshot steps[${index}].nodeId must be a string.`);
    if (step.provider !== undefined && !isAIProvider(step.provider)) {
      throwSchemaError(`Stored snapshot steps[${index}].provider must be a recognized provider.`);
    }
    if (!isRecord(step.inputRef)) throwSchemaError(`Stored snapshot steps[${index}].inputRef must be an object.`);
    if (!isRecord(step.outputRef)) throwSchemaError(`Stored snapshot steps[${index}].outputRef must be an object.`);
  });

  return parsed as unknown as ExecutionSnapshot;
}

export function planReplay(snapshot: ExecutionSnapshot, opts: { replayWithCurrentGraph?: boolean } = {}): ReplayPlan {
  const roles = runnableRoles(snapshot);
  const question = inlineText(snapshot.userQuestion);
  const needsQuestion = question === undefined;
  const textComparable = !needsQuestion;
  const basePlan: ReplayPlan = {
    roles,
    needsQuestion,
    textComparable,
    priorOutputs: snapshot.redactionTier === 'full-local' ? priorOutputs(snapshot) : undefined,
    priorHashes: snapshot.redactionTier === 'hashes' ? priorHashes(snapshot) : undefined,
    responseLanguagePolicy: retainedResponseLanguagePolicy(snapshot),
  };

  const liveGraph = (workflowGraphs as Partial<Record<string, WorkflowGraph>>)[snapshot.graphId];
  if (!liveGraph || !Object.prototype.hasOwnProperty.call(workflowGraphs, snapshot.graphId)) {
    return { ...basePlan, blocked: 'unknown-graph', detail: { graphId: snapshot.graphId } };
  }

  const targets = liveGraph.preflight.kind === 'free' ? freeTargets(snapshot) : undefined;
  if (targets?.length === 0) return { ...basePlan, blocked: 'missing-recipients' };

  const currentVersion = liveGraph.version ?? 1;
  if (snapshot.graphVersion !== currentVersion && !opts.replayWithCurrentGraph) {
    return {
      ...basePlan,
      graph: liveGraph,
      blocked: 'graph-version-mismatch',
      detail: { snapshotVersion: snapshot.graphVersion, currentVersion },
    };
  }

  if (liveGraph.preflight.kind !== 'free' && resolveRequiredRoles(liveGraph).some((role) => !roles[role])) {
    return { ...basePlan, blocked: 'missing-recipients' };
  }

  return {
    ...basePlan,
    graph: liveGraph,
    targets,
    question,
  };
}

export async function replaySnapshot(input: ReplayInput, options: ReplayOptions = {}): Promise<ReplayResult> {
  const run = await beginWorkflowRun('refuse');
  if (!run) return { ok: false, blocked: 'busy' };
  let releasePreparation: (() => void) | undefined;
  try {
    releasePreparation = options.onReplayPreparing?.();
    return await replayPreparedSnapshot(input, options);
  } finally {
    run.finish();
    releasePreparation?.();
  }
}

async function replayPreparedSnapshot(input: ReplayInput, options: ReplayOptions): Promise<ReplayResult> {
  const snapshot = await replayInputSnapshot(input);
  if (!snapshot) return { ok: false, blocked: 'not-found' };

  if ('snapshotId' in input && input.checkpoint) {
    if (input.snapshotId !== snapshot.snapshotId || !(await matchesCheckpoint(snapshot, input.checkpoint, input.question))) {
      return { ok: false, blocked: 'checkpoint-mismatch' };
    }
  }

  const plan = planReplay(snapshot, { replayWithCurrentGraph: options.replayWithCurrentGraph });
  if (plan.blocked) return { ok: false, blocked: plan.blocked, detail: plan.detail };

  const question = plan.question ?? input.question;
  if (plan.needsQuestion && !input.question) return { ok: false, blocked: 'question-required' };
  if (!question) return { ok: false, blocked: 'question-required' };
  if (snapshot.userQuestion.kind === 'hash' && await sha256Hex(question) !== snapshot.userQuestion.sha256) {
    return { ok: false, blocked: 'wrong-conversation' };
  }
  if ('snapshotId' in input && input.snapshotId !== snapshot.snapshotId) return { ok: false, blocked: 'not-found' };

  checkAborted();

  const preflight = await preflightGraph(plan.graph!, plan.roles, options.activeProviders);
  checkAborted();
  if (!preflight.ok) return { ok: false, blocked: 'preflight', preflight };

  const targets = await replayTargets(plan, options.activeProviders);
  checkAborted();
  if (targets?.length === 0) {
    return { ok: false, blocked: 'preflight', preflight: { ok: false, unavailable: plan.targets ?? [], aliased: [] } };
  }
  const appVersion = await getRuntimeAppVersion();
  const responseLanguagePolicy = plan.responseLanguagePolicy ?? options.responseLanguagePolicy;

  checkAborted();
  if (options.prepareReplay) {
    const participants = targets ?? [...new Set(resolveRequiredRoles(plan.graph!).map((role) => plan.roles[role]!))];
    const blocked = await options.prepareReplay(snapshot, question, participants);
    if (blocked) return { ok: false, blocked };
    checkAborted();
  }
  try {
    options.onReplayWillRun?.({ ...plan, question, targets });
    await executeGraph(
      plan.graph!,
      {
        text: question,
        roles: plan.roles,
        targets,
        locale: options.locale,
        ...(responseLanguagePolicy ? { responseLanguagePolicy } : {}),
      },
      {
        snapshotId: options.onSnapshotStart ? createLinkedSnapshotId() : undefined,
        onSnapshotStart: options.onSnapshotStart,
        onSnapshotComplete: options.onSnapshotComplete,
        ...(appVersion ? { appVersion } : {}),
      },
    );

    // Free isolates individual errors, but every target can fail before dispatch.
    if (targets?.length && !hasDispatched()) throw new Error(t('input.sendFailed', options.locale ?? 'en'));
    return { ok: true, plan, newSnapshotId: getLastSnapshot()?.snapshotId };
  } finally {
    options.onReplaySettled?.();
  }
}

export async function matchesCheckpoint(
  snapshot: ExecutionSnapshot,
  checkpoint: SessionCheckpoint,
  question?: string,
): Promise<boolean> {
  if (snapshot.graphId !== checkpoint.graphId || snapshot.graphVersion !== checkpoint.graphVersion) return false;
  if (!/^[a-f0-9]{64}$/.test(checkpoint.questionHash)) return false;
  // The executor starts the checkpoint with the snapshot and
  // writes the completed snapshot only after the final checkpoint update.
  const created = Date.parse(snapshot.createdAt);
  const updated = Date.parse(checkpoint.updatedAt);
  if (!(Date.parse(checkpoint.startedAt) <= created && created <= updated)) return false;
  if (snapshot.completedAt !== undefined && !(Date.parse(snapshot.completedAt) >= updated)) return false;
  // A process can exit after saving a successful snapshot but before the
  // checkpoint clear reaches disk. Never suggest resending a finished turn.
  if (snapshot.completedAt && snapshot.steps.length > 0
    && snapshot.steps.every(({ status }) => status === 'done' || status === 'skipped')) return false;
  const ref = snapshot.userQuestion;
  if (ref.truncated) return false;
  if (ref.kind === 'omitted' && snapshot.redactionTier === 'metadata-only') {
    // Re-read on replay as well as startup. The snapshot itself must never
    // acquire question text or a digest at this tier.
    const links = linkedQuestions(snapshot.snapshotId, loadConversationSessions());
    if (links.length !== 1 || !links[0].content) return false;
    if (question !== undefined && question !== links[0].content) return false;
    return await sha256Hex(links[0].content) === checkpoint.questionHash;
  }
  const hash = ref.kind === 'hash' ? ref.sha256
    : ref.kind === 'inline' && ref.text ? await sha256Hex(ref.text) : undefined;
  return hash === checkpoint.questionHash && (question === undefined || await sha256Hex(question) === hash);
}

async function replayInputSnapshot(input: ReplayInput): Promise<ExecutionSnapshot | undefined> {
  if ('snapshot' in input) return input.snapshot;
  const json = await host.snapshot.load(input.snapshotId);
  if (json === null) return undefined;
  return parseStoredSnapshot(json);
}

function throwSchemaError(message: string): never {
  throw new SnapshotReplayError('schema', message);
}

function runnableRoles(snapshot: ExecutionSnapshot): Partial<Record<string, AIProvider>> {
  const roles: Partial<Record<string, AIProvider>> = {};
  Object.entries(snapshot.roleMap).forEach(([role, provider]) => {
    if (!isAIProvider(provider)) throwSchemaError(`Stored snapshot role "${role}" has an unsupported provider.`);
    roles[role] = provider;
  });
  return roles;
}

function priorOutputs(snapshot: ExecutionSnapshot): Record<string, string> {
  const outputs: Record<string, string> = {};
  snapshot.steps.forEach((step) => {
    const text = inlineText(step.outputRef);
    if (text !== undefined) outputs[step.nodeId] = text;
  });
  return outputs;
}

function priorHashes(snapshot: ExecutionSnapshot): Record<string, string> {
  const hashes: Record<string, string> = {};
  snapshot.steps.forEach((step) => {
    if (typeof step.outputRef.sha256 === 'string') hashes[step.nodeId] = step.outputRef.sha256;
  });
  return hashes;
}

function retainedResponseLanguagePolicy(snapshot: ExecutionSnapshot): ResponseLanguagePolicy | undefined {
  if (snapshot.graphVersion < RESPONSE_LANGUAGE_POLICY_GRAPH_VERSION) return undefined;
  for (let index = snapshot.steps.length - 1; index >= 0; index -= 1) {
    const policy = responseLanguagePolicyFromPrompt(inlineText(snapshot.steps[index].inputRef));
    if (policy) return policy;
  }
  return undefined;
}

function freeTargets(snapshot: ExecutionSnapshot): AIProvider[] {
  const targets: AIProvider[] = [];
  snapshot.steps.forEach((step) => {
    if (step.provider === undefined) return;
    if (!isAIProvider(step.provider)) throwSchemaError('Stored snapshot has an unsupported free target provider.');
    if (!targets.includes(step.provider)) targets.push(step.provider);
  });
  return targets;
}

async function replayTargets(plan: ReplayPlan, activeProviders?: readonly AIProvider[]): Promise<AIProvider[] | undefined> {
  if (plan.graph?.preflight.kind !== 'free') return plan.targets;
  const snapshot = await host.connections.get();
  const sendable = snapshot.filter(isSendable).map((state) => state.provider);
  const active = activeProviders ?? DEFAULT_FREE_TARGET_PROVIDERS;
  return (plan.targets ?? []).filter((provider) => sendable.includes(provider) && active.includes(provider));
}

function inlineText(ref: RedactedValueRef | undefined): string | undefined {
  return ref?.kind === 'inline' && typeof ref.text === 'string' ? ref.text : undefined;
}

function isAIProvider(value: unknown): value is AIProvider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AI_PROVIDERS, value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
