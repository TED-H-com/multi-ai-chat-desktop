# Internal API Reference

These are source-level interfaces for the trusted control pane, not a public API or provider-page SDK. All Tauri imports belong in `src/host/`; provider webviews receive zero Tauri permissions. Examples assume a module directly under `src/` running inside the initialized desktop app.

## Host API

Import `host` from `./host`. Implementations and signatures live in [`src/host/index.ts`](../src/host/index.ts).

| Method | Result and behavior |
| --- | --- |
| `host.provider.send(provider, text)` | `Promise<void>`. Requests `SEND_MESSAGE`. Use `runWorkflow` for normal sends. |
| `host.provider.stop(provider)` | `Promise<void>`; attempts the provider stop control. This alone does not cancel workflow waiters. |
| `host.provider.fill(provider, text)` | `Promise<void>`. Requests `FILL_DRAFT` to stage text without sending it. |
| `host.provider.newSession(provider)` | `Promise<void>`. Navigates an open provider WebView to the adapter's `urls.app` and waits up to 30 seconds for a fresh, ready document with a matching bridge boot ID. |
| `host.connections.get()` | `Promise<ProviderState[]>`; returns all five providers, including the standby. |
| `host.bridge.subscribe(handler)` / `host.bridge.onMessage(handler)` | `Promise<() => void>`; subscribes to the control-pane bus and returns a cleanup function. |
| `host.bridge.subscribeTitle(handler)` | `Promise<() => void>`. Listens for `bridge://msg` events. Rust validates status reports from provider page titles and forwards them to the control pane. |
| `host.snapshot.save(id, json)` / `load(id)` | `Promise<void>` / `Promise<string \| null>`. Writes or reads local snapshot JSON. Before calling `save`, check that the user opted in and apply the selected privacy tier. |

`send` and `fill` reject if the provider is inactive or its page is not ready. After submitting the script, the host waits up to 5 seconds for the page to answer. The promise rejects if the page returns `false` because the bridge is missing or its boot ID changed. If no answer arrives, the promise still resolves. Resolution does not confirm that the engine ran the command, filled the composer or sent a message.

Direct calls bypass workflow tracking. For normal sends, `runWorkflow` filters providers, reserves turns and sets up response polling and cancellation.

### Host API Usage Examples

```typescript
import { host } from './host';

// Inspect a connection. Use runWorkflow below to send and track a turn.
const connections = await host.connections.get();
const chatgpt = connections.find(c => c.provider === 'chatgpt');
console.log('ChatGPT WebView:', chatgpt?.webview);

// Status payloads can include untrusted fields. Log only the provider ID.
const unsubscribe = await host.bridge.subscribeTitle((message) => {
  if (message.action === 'STATUS_REPORT') {
    console.log('Provider heartbeat:', message.provider);
  }
});
// When component unmounts:
// unsubscribe();
```

`App` calls [`startBridgePull()`](../src/bridge/pull.ts), retries failed initialization and releases its subscription on unmount. The pull bridge shares one title subscription and polls providers with pending replies. Subscribing to the local bus alone starts neither operation.

## Control-pane message bus

[`src/bridge/bus.ts`](../src/bridge/bus.ts) exports `onBridgeMessage(handler): () => void` and `publishBridgeMessage(message: BridgeMessage): void`. Publishing is local: it does not send a prompt to a provider. Response-language policy echoes are sanitized before listeners receive response messages.

```typescript
import { onBridgeMessage } from './bridge/bus';

const unsubscribe = onBridgeMessage((message) => {
  if (message.action !== 'RESPONSE_CHUNK') return;
  const payload = message.payload;
  if (typeof payload !== 'object' || payload === null || !('text' in payload)) return;
  if (typeof payload.text !== 'string') return;
  // Update the transcript with payload.text; do not log conversation bodies.
});

// Call unsubscribe() when this consumer is disposed.
```

Every `BridgeMessage` includes `v: 1` and a supported `action`. `payload` is `unknown` and must be narrowed before access. The response waiter accepts only a matching provider's `RESPONSE_DONE` over `pull` or `local`.

If a provider's page title signals that a finished reply is ready to pull, the bridge starts a 5-second timer. If the reply is still pending when the timer expires, the bridge forces final pulls. If those fail to retrieve the reply, the bridge tries to stop the provider. It then publishes a local `RESPONSE_DONE` with the payload `[Error: bridge degraded]`. The waiter resolves with that text. It does not reject.

## Workflow engine

[`runWorkflow(params: RunWorkflowParams): Promise<RunWorkflowResult>`](../src/workflow/index.ts) runs the graph for `mode`. Brainstorm uses `presetId: 'brainstorm'`, not a sixth `ChatMode`.

### `RunWorkflowParams` configuration
- **`text`**: The primary prompt or question to send.
- **`mode`**: The execution mode (`free`, `debate`, `consult`, `coding`, `roundtable`).
- **`presetId`**: Pass `'brainstorm'` to execute the brainstorm graph structure.
- **`activeProviders`** is optional. Pass the four providers from `activeProvidersForStandby`. If omitted, Free uses ChatGPT, Claude, Gemini and Grok, and structured preflight skips the standby check.
- **`targets`** limits Free sends to the listed active, sendable providers. Omit it to select all sendable active providers. An empty array sends nothing and returns `{ ok: true }`.
- **`roles`** overrides default provider assignments for structured graphs, including Brainstorm.
- **`checkpoints`** pauses each serial step outside parallel groups and fan-outs for draft review. Users can edit the draft in the checkpoint card and click **Confirm**, choose **Edit in provider**, or click **Skip**. Free mode sends to its targets in a fan-out and never pauses for review.
- **`snapshotPersistence`** enables saving snapshots to disk. It defaults to `false`.
- **`snapshotRedactionTier`** defaults to `metadata-only`. The `prompt-text` tier saves prompts and human edits in clear text and hashes provider replies. The `full-local` tier saves prompts, edits and provider replies in clear text.

### Workflow Usage Example

```typescript
import { host } from './host';
import { resolveLocale } from './i18n/resolve';
import { runWorkflow } from './workflow';
import { createResponseLanguagePolicy } from './workflow/responseLanguage';
import { activeProvidersForStandby, normalizeSettings } from './ui/settingsModel';

const settings = normalizeSettings(await host.settings.get());
const activeProviders = activeProvidersForStandby(settings.standbyProvider);
const locale = resolveLocale(settings.language, navigator.languages ?? [navigator.language]);

const result = await runWorkflow({
  text: 'Explain quantum computing',
  mode: 'free',
  activeProviders,
  targets: ['chatgpt', 'claude'],
  locale,
  responseLanguagePolicy: createResponseLanguagePolicy(settings.responseLanguage, locale),
  snapshotPersistence: settings.snapshotPersistence,
  snapshotRedactionTier: settings.snapshotRedactionTier,
});

if (!result.ok) {
  const { unavailable, aliased } = result.preflight;
  console.warn('Preflight failed', { unavailable, aliased });
}
```

A provider is sendable when its WebView is loaded, its DOM is ready and its login state is `logged_in`. If no provider in a nonempty Free target list is both active and sendable, preflight fails.

Structured graphs require a sendable provider for every required role. If you pass `activeProviders`, each of those providers must also be on that list. Only Consult requires different providers for `first` and `second`. Assigning both roles to one provider puts it in `aliased` and fails preflight even when `unavailable` is empty. The other structured graphs, including Brainstorm, allow one provider to fill several roles.

`RunWorkflowResult` is `{ ok: true } | { ok: false; preflight: PreflightResult }`. An `ok: true` result means the call settled without a preflight rejection. It does **not** guarantee successful replies. Check workflow and response events and the run trace for errors or cancellation.

To cancel an active run, use the same local event as the app:

```typescript
import { publishBridgeMessage } from './bridge/bus';

publishBridgeMessage({ v: 1, action: 'CANCEL_WORKFLOW', transport: 'local' });
```

The workflow runtime aborts, cancels pending timeout actions, and tears down waiters with best-effort provider stops. Calling internal `abortWorkflow()` alone only signals abortion; it does not perform full cleanup. A replacement `runWorkflow` waits for the previous run and its stop cleanup before starting.
