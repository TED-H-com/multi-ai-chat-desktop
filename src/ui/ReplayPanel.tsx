import { Component, type ChangeEvent, type FormEvent } from 'react';
import { AI_PROVIDERS } from '../../shared/constants';
import type { AIProvider } from '../../shared/types';
import type { I18nKey } from '../i18n/keys';
import type { Locale } from '../i18n/resolve';
import { formatI18n, t } from '../i18n/t';
import { host, type StoredSnapshotInfo } from '../host';
import { getLastSnapshot } from '../workflow/snapshot/recorder';
import { isInactiveStandbyProvider } from '../workflow/graph/preflight';
import {
  replaySnapshot,
  type PrepareReplay,
  type ReplayBlockReason,
  type ReplayPlan,
  type ReplayResult,
} from '../workflow/snapshot/replay';
import type { SessionCheckpoint } from '../workflow/sessionCheckpoint';
import type { ExecutionSnapshot } from '../workflow/snapshot/types';
import type { ResponseLanguagePolicy } from '../workflow/responseLanguage';

export type ReplaySource =
  | { kind: 'last'; snapshot: ExecutionSnapshot }
  | { kind: 'stored'; snapshotId: string; info?: StoredSnapshotInfo; checkpoint?: SessionCheckpoint };

interface ReplayRunOptions {
  question?: string;
  replayWithCurrentGraph?: boolean;
}

interface ReplayBlockState {
  reason: ReplayBlockReason;
  options?: ReplayRunOptions;
  source: ReplaySource;
  detail?: unknown;
  preflight?: Extract<ReplayResult, { ok: false }>['preflight'];
}

interface ReplayNotice {
  kind: 'ok' | 'error';
  text: string;
  retryLoginProvider?: AIProvider;
}

export interface ReplayPanelProps {
  locale?: Locale;
  responseLanguagePolicy?: ResponseLanguagePolicy;
  activeProviders?: readonly AIProvider[];
  processing?: boolean;
  onReplayPreparing?: () => () => void;
  prepareReplay?: PrepareReplay;
  onSnapshotStart?: (snapshot: ExecutionSnapshot) => void;
  onReplayWillRun?: (plan: ReplayPlan) => void;
  onReplaySettled?: () => void;
  onSnapshotComplete?: (snapshot: ExecutionSnapshot) => void | Promise<void>;
  onOpenLogin?: (provider: AIProvider) => void | Promise<void>;
  onOpenSettings?: () => void;
}

interface ReplayPanelState {
  storedSnapshots: StoredSnapshotInfo[];
  loadingStored: boolean;
  listError?: string;
  busyKey?: string;
  block?: ReplayBlockState;
  question: string;
  notice?: ReplayNotice;
}

const initialState: ReplayPanelState = {
  storedSnapshots: [],
  loadingStored: false,
  question: '',
};

export function sortStoredSnapshotsNewestFirst(snapshots: StoredSnapshotInfo[]): StoredSnapshotInfo[] {
  return [...snapshots].sort((a, b) => snapshotTime(b) - snapshotTime(a));
}

export class ReplayPanel extends Component<ReplayPanelProps, ReplayPanelState> {
  state: ReplayPanelState = initialState;

  private mounted = false;
  private loginRequestGeneration = 0;
  private loginInFlight = false;

  componentDidMount(): void {
    this.mounted = true;
    void this.refreshStoredSnapshots();
  }

  componentWillUnmount(): void {
    this.mounted = false;
    this.loginRequestGeneration += 1;
  }

  async refreshStoredSnapshots(): Promise<void> {
    this.updateState({ loadingStored: true, listError: undefined });
    try {
      const storedSnapshots = sortStoredSnapshotsNewestFirst(await host.snapshot.list());
      this.updateState({ storedSnapshots, loadingStored: false });
    } catch (error) {
      this.updateState({
        loadingStored: false,
        listError: errorMessage(error),
      });
    }
  }

  async startReplay(source: ReplaySource, options: ReplayRunOptions = {}): Promise<ReplayResult | undefined> {
    this.loginRequestGeneration += 1;
    if (this.props.processing) {
      this.showBlockedResult(source, { ok: false, blocked: 'busy' });
      return { ok: false, blocked: 'busy' };
    }
    const busyKey = sourceKey(source);
    const question = options.question?.trim();
    this.updateState({ busyKey, notice: undefined, block: undefined });

    try {
      const result = await replaySnapshot(this.inputForSource(source, question), {
        replayWithCurrentGraph: options.replayWithCurrentGraph,
        onReplayPreparing: this.props.onReplayPreparing,
        prepareReplay: this.props.prepareReplay,
        onSnapshotStart: this.props.onSnapshotStart,
        onReplayWillRun: this.props.onReplayWillRun,
        onReplaySettled: this.props.onReplaySettled,
        onSnapshotComplete: this.props.onSnapshotComplete,
        locale: this.locale(),
        responseLanguagePolicy: this.props.responseLanguagePolicy,
        activeProviders: this.props.activeProviders,
      });

      if (result.ok) {
        this.updateState({
          block: undefined,
          question: '',
          notice: {
            kind: 'ok',
            text: result.newSnapshotId
              ? formatI18n(this.t('replay.completedWithSnapshot'), { snapshotId: result.newSnapshotId })
              : this.t('replay.completed'),
          },
        });
        await this.refreshStoredSnapshots();
        return result;
      }

      this.showBlockedResult(source, result, options);
      return result;
    } catch (error) {
      this.updateState({
        notice: { kind: 'error', text: errorMessage(error) },
      });
      return undefined;
    } finally {
      this.updateState({ busyKey: undefined });
    }
  }

  private async openProviderLogin(provider: AIProvider): Promise<void> {
    if (this.loginInFlight || this.isInactiveStandby(provider)) return;
    this.loginInFlight = true;
    const generation = ++this.loginRequestGeneration;
    const block = this.state.block;
    this.updateState({ notice: undefined });
    try {
      if (this.props.onOpenLogin) await this.props.onOpenLogin(provider);
      else await host.provider.openLogin(provider);
    } catch {
      if (generation !== this.loginRequestGeneration || this.state.block !== block) return;
      this.updateState({
        notice: {
          kind: 'error',
          text: formatI18n(this.t('provider.openFailed'), { provider: providerName(provider) }),
          retryLoginProvider: provider,
        },
      });
    } finally {
      this.loginInFlight = false;
    }
  }

  private openSettings(): void {
    this.loginRequestGeneration += 1;
    this.props.onOpenSettings?.();
  }

  private isInactiveStandby(provider: AIProvider): boolean {
    return isInactiveStandbyProvider(provider, this.props.activeProviders);
  }

  async deleteStoredSnapshot(snapshotId: string): Promise<void> {
    this.loginRequestGeneration += 1;
    const busyKey = `delete:${snapshotId}`;
    this.updateState({ busyKey, notice: undefined });
    try {
      await host.snapshot.delete(snapshotId);
      this.updateState({ notice: { kind: 'ok', text: this.t('replay.snapshotDeleted') } });
      await this.refreshStoredSnapshots();
    } catch (error) {
      this.updateState({ notice: { kind: 'error', text: errorMessage(error) } });
    } finally {
      this.updateState({ busyKey: undefined });
    }
  }

  render() {
    const lastSnapshot = getLastSnapshot();
    const { storedSnapshots, loadingStored, listError, busyKey, block, question, notice } = this.state;
    const retryLoginProvider = notice?.retryLoginProvider;

    return (
      <section aria-label={this.t('replay.snapshotReplay')} className="mt-4 border-t border-zinc-200 dark:border-zinc-800 pt-4">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{this.t('replay.snapshotReplay')}</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-500">
            {this.t('replay.description')}
          </p>
        </div>

        <div className="grid gap-3">
          <section className="border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-semibold uppercase text-zinc-700 dark:text-zinc-300">{this.t('replay.lastRun')}</h4>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-500">
                  {lastSnapshot ? `${lastSnapshot.graphId} - ${localTime(lastSnapshot.createdAt, this.locale())}` : this.t('replay.noInMemorySnapshot')}
                </p>
              </div>
              {lastSnapshot ? (
                <button
                  type="button"
                  className="border border-emerald-300 dark:border-emerald-700 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-100 hover:bg-emerald-100 dark:hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={Boolean(busyKey)}
                  onClick={() => void this.startReplay({ kind: 'last', snapshot: lastSnapshot })}
                >
                  {this.t('replay.lastRun')}
                </button>
              ) : null}
            </div>
          </section>

          <section className="border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 p-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-semibold uppercase text-zinc-700 dark:text-zinc-300">{this.t('replay.storedSnapshots')}</h4>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-500">{this.t('replay.durableSnapshotsOptIn')}</p>
              </div>
              <button
                type="button"
                className="border border-zinc-300 dark:border-zinc-700 px-2 py-1 text-xs text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={loadingStored || Boolean(busyKey)}
                onClick={() => void this.refreshStoredSnapshots()}
              >
                {this.t('replay.refresh')}
              </button>
            </div>

            {listError ? <div className="mb-2 border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950 px-3 py-2 text-xs text-red-800 dark:text-red-200">{listError}</div> : null}

            {loadingStored ? <div className="text-xs text-zinc-500 dark:text-zinc-500">{this.t('replay.loadingStoredSnapshots')}</div> : null}
            {!loadingStored && storedSnapshots.length === 0 ? (
              <div className="border border-dashed border-zinc-300 dark:border-zinc-700 px-3 py-2 text-xs text-zinc-500 dark:text-zinc-500">
                {this.t('replay.noStoredSnapshots')}
              </div>
            ) : null}
            {!loadingStored && storedSnapshots.length > 0 ? (
              <div className="max-h-72 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800">
                {storedSnapshots.map((snapshot) => {
                  const replaySource: ReplaySource = { kind: 'stored', snapshotId: snapshot.id, info: snapshot };
                  return (
                    <div key={snapshot.id} className="grid gap-2 p-2 text-xs sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-zinc-900 dark:text-zinc-100">{snapshot.oversized ? snapshot.id : snapshot.graphId ?? this.t('replay.unknownGraph')}</div>
                        {snapshot.oversized ? (
                          <div className="text-red-800 dark:text-red-200">{this.t('replay.oversized')}</div>
                        ) : (
                          <div className="truncate text-zinc-500 dark:text-zinc-500">{localTime(snapshot.createdAt, this.locale()) ?? this.t('replay.createdTimeUnknown')}</div>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className="border border-emerald-300 dark:border-emerald-700 px-2 py-1 text-emerald-700 dark:text-emerald-100 hover:bg-emerald-100 dark:hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={Boolean(busyKey) || snapshot.oversized}
                          onClick={() => void this.startReplay(replaySource)}
                        >
                          {this.t('replay.replay')}
                        </button>
                        <button
                          type="button"
                          className="border border-red-300 dark:border-red-800 px-2 py-1 text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950 disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={Boolean(busyKey)}
                          onClick={() => void this.deleteStoredSnapshot(snapshot.id)}
                        >
                          {this.t('replay.delete')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        </div>

        {notice ? (
          <div role={notice.kind === 'error' ? 'alert' : undefined} className={`mt-3 border px-3 py-2 text-xs ${noticeClass(notice.kind)}`}>
            {notice.text}
            {retryLoginProvider && !this.isInactiveStandby(retryLoginProvider) ? (
              <button
                type="button"
                className="ml-3 border border-red-400 px-2 py-1 font-medium hover:bg-red-100 dark:border-red-700 dark:hover:bg-red-900"
                onClick={() => void this.openProviderLogin(retryLoginProvider)}
              >
                {this.t('provider.retry')}
              </button>
            ) : retryLoginProvider && this.props.onOpenSettings ? (
              <button
                type="button"
                className="ml-3 border border-red-400 px-2 py-1 font-medium hover:bg-red-100 dark:border-red-700 dark:hover:bg-red-900"
                onClick={() => this.openSettings()}
              >
                {this.t('settings.title')}
              </button>
            ) : null}
          </div>
        ) : null}
        {block ? this.renderBlock(block, question, busyKey) : null}
      </section>
    );
  }

  private renderBlock(block: ReplayBlockState, question: string, busyKey: string | undefined) {
    if (block.reason === 'question-required') {
      return (
        <section className="mt-3 border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 p-3 text-xs text-amber-800 dark:text-amber-100">
          <h4 className="font-semibold">{this.t('replay.originalQuestionRequired')}</h4>
          <p className="mt-1 text-amber-800 dark:text-amber-200">
            {formatI18n(this.t('replay.originalQuestionDescription'), { source: sourceLabel(block.source, this.locale()) })}
          </p>
          <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => this.submitQuestion(event, block)}>
            <textarea
              rows={3}
              className="min-w-0 flex-1 border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-950 px-2 py-1.5 text-zinc-900 dark:text-zinc-100"
              value={question}
              onChange={(event) => this.updateQuestion(event)}
              placeholder={this.t('replay.originalQuestion')}
            />
            <button
              type="submit"
              className="border border-emerald-300 dark:border-emerald-700 px-3 py-1.5 text-emerald-700 dark:text-emerald-100 hover:bg-emerald-100 dark:hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={Boolean(busyKey) || question.trim().length === 0}
            >
              {this.t('replay.replay')}
            </button>
          </form>
        </section>
      );
    }

    if (block.reason === 'graph-version-mismatch') {
      const detail = versionMismatchDetail(block.detail);
      return (
        <section className="mt-3 border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 p-3 text-xs text-amber-800 dark:text-amber-100">
          <h4 className="font-semibold">{this.t('replay.graphVersionChanged')}</h4>
          <p className="mt-1 text-amber-800 dark:text-amber-200">
            {formatI18n(this.t('replay.graphVersionMismatch'), {
              snapshotVersion: detail.snapshotVersion,
              currentVersion: detail.currentVersion,
            })}
          </p>
          <button
            type="button"
            className="mt-3 border border-emerald-300 dark:border-emerald-700 px-3 py-1.5 text-emerald-700 dark:text-emerald-100 hover:bg-emerald-100 dark:hover:bg-emerald-950 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={Boolean(busyKey)}
            onClick={() => void this.startReplay(block.source, { ...block.options, replayWithCurrentGraph: true })}
          >
            {this.t('replay.replayWithCurrentGraph')}
          </button>
        </section>
      );
    }

    if (block.reason === 'preflight') {
      const unavailable = block.preflight?.unavailable ?? [];
      const aliased = block.preflight?.aliased ?? [];
      const hasLoginUnavailable = unavailable.some((provider) => !this.isInactiveStandby(provider));
      return (
        <section className="mt-3 border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 p-3 text-xs text-amber-800 dark:text-amber-100">
          <h4 className="font-semibold">{this.t('replay.cannotStartReplay')}</h4>
          {hasLoginUnavailable ? <p className="mt-1 text-amber-800 dark:text-amber-200">{this.t('replay.preflightHelp')}</p> : null}
          {unavailable.length > 0 ? (
            <div className="mt-3 grid gap-2">
              {unavailable.map((provider) => {
                const standby = this.isInactiveStandby(provider);
                return (
                  <div key={provider} className="flex items-center justify-between gap-3 border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-950 px-2 py-1.5">
                    <span>{providerName(provider)} {standby ? this.t('settings.providerStandby') : this.t('replay.unavailable')}</span>
                    {standby ? (
                      this.props.onOpenSettings ? (
                        <button
                          type="button"
                          className="border border-emerald-300 dark:border-emerald-700 px-2 py-1 text-emerald-700 dark:text-emerald-100 hover:bg-emerald-100 dark:hover:bg-emerald-950"
                          onClick={() => this.openSettings()}
                        >
                          {this.t('settings.title')}
                        </button>
                      ) : null
                    ) : (
                      <button
                        type="button"
                        className="border border-emerald-300 dark:border-emerald-700 px-2 py-1 text-emerald-700 dark:text-emerald-100 hover:bg-emerald-100 dark:hover:bg-emerald-950"
                        onClick={() => void this.openProviderLogin(provider)}
                      >
                        {this.t('replay.openLogin')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}
          {aliased.length > 0 ? <div className="mt-2 text-amber-800 dark:text-amber-200">{this.t('replay.aliasedRoles')} {aliased.map(providerName).join(', ')}</div> : null}
        </section>
      );
    }

    if (block.reason === 'wrong-conversation' || block.reason === 'reset-failed') {
      return (
        <div role="alert" className="mt-3 text-xs text-red-800 dark:text-red-200">
          {this.t(block.reason === 'wrong-conversation' ? 'replay.wrongConversation' : 'input.sessionResetFailed')}
        </div>
      );
    }

    if (block.reason === 'checkpoint-mismatch') {
      return <div role="alert" className="mt-3 text-xs text-red-800 dark:text-red-200">{this.t('sessionCheckpoint.noMatch')}</div>;
    }

    if (block.reason === 'busy') {
      return <div role="alert" className="mt-3 text-xs text-red-800 dark:text-red-200">{this.t('replay.busy')}</div>;
    }

    if (block.reason === 'missing-recipients') {
      return <div role="alert" className="mt-3 text-xs text-red-800 dark:text-red-200">{this.t('replay.missingRecipients')}</div>;
    }

    if (block.reason === 'not-found') {
      return <div className="mt-3 border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950 px-3 py-2 text-xs text-red-800 dark:text-red-200">{this.t('replay.snapshotNotFound')}</div>;
    }

    if (block.reason === 'unknown-graph') {
      const detail = unknownGraphDetail(block.detail);
      return (
        <div className="mt-3 border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950 px-3 py-2 text-xs text-red-800 dark:text-red-200">
          {this.t('replay.snapshotGraphUnavailable')}{detail.graphId ? `: ${detail.graphId}` : ''}.
        </div>
      );
    }

    return (
      <div className="mt-3 border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950 px-3 py-2 text-xs text-red-800 dark:text-red-200">
        {this.t('replay.blocked')} {block.reason}.
      </div>
    );
  }

  private locale(): Locale {
    return this.props.locale ?? 'en';
  }

  private t(key: I18nKey): string {
    return t(key, this.locale());
  }

  private inputForSource(source: ReplaySource, question?: string): Parameters<typeof replaySnapshot>[0] {
    if (source.kind === 'last') return question ? { snapshot: source.snapshot, question } : { snapshot: source.snapshot };
    return { snapshotId: source.snapshotId, checkpoint: source.checkpoint, question };
  }

  private showBlockedResult(
    source: ReplaySource,
    result: Extract<ReplayResult, { ok: false }>,
    options?: ReplayRunOptions,
  ): void {
    this.updateState({
      block: {
        reason: result.blocked,
        options: result.blocked === 'question-required' || result.blocked === 'graph-version-mismatch' ? options : undefined,
        source,
        detail: result.detail,
        preflight: result.preflight,
      },
      question: result.blocked === 'question-required' ? options?.question ?? '' : '',
    });
  }

  private submitQuestion(event: FormEvent<HTMLFormElement>, block: ReplayBlockState): void {
    event.preventDefault();
    const question = this.state.question.trim();
    if (!question) return;
    void this.startReplay(block.source, { ...block.options, question });
  }

  private updateQuestion(event: ChangeEvent<HTMLTextAreaElement>): void {
    this.updateState({ question: event.target.value });
  }

  private updateState(patch: Partial<ReplayPanelState>): void {
    if (this.mounted) {
      this.setState(patch as ReplayPanelState);
      return;
    }
    this.state = { ...this.state, ...patch };
  }
}

function sourceKey(source: ReplaySource): string {
  return source.kind === 'last' ? `last:${source.snapshot.snapshotId}` : `stored:${source.snapshotId}`;
}

function sourceLabel(source: ReplaySource, locale: Locale): string {
  return source.kind === 'last' ? t('replay.sourceLastRun', locale) : source.snapshotId;
}

// Snapshots are stored as UTC ISO strings; showing them raw makes every row read as a foreign
// clock. Fall back to the raw string when the value is missing or unparseable.
function localTime(value: string | undefined, locale: Locale): string | undefined {
  const parsed = Date.parse(value ?? '');
  if (!Number.isFinite(parsed)) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' }).format(parsed);
}

function snapshotTime(snapshot: StoredSnapshotInfo): number {
  const value = Date.parse(snapshot.createdAt ?? '');
  return Number.isFinite(value) ? value : 0;
}

function providerName(provider: AIProvider): string {
  return AI_PROVIDERS[provider].name;
}

function noticeClass(kind: ReplayNotice['kind']): string {
  return kind === 'error' ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-200' : 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function versionMismatchDetail(detail: unknown): { snapshotVersion?: number; currentVersion?: number } {
  if (!isRecord(detail)) return {};
  return {
    snapshotVersion: typeof detail.snapshotVersion === 'number' ? detail.snapshotVersion : undefined,
    currentVersion: typeof detail.currentVersion === 'number' ? detail.currentVersion : undefined,
  };
}

function unknownGraphDetail(detail: unknown): { graphId?: string } {
  if (!isRecord(detail)) return {};
  return { graphId: typeof detail.graphId === 'string' ? detail.graphId : undefined };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
