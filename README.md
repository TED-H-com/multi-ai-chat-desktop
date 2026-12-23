# Multi-AI Chat Desktop

**English** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [Deutsch](./README.de.md)

Ask once. Let four signed-in AI web sessions answer, review, challenge, and refine one another. **ChatGPT, Claude, Gemini, and Grok remain the default lineup; Meta AI is an experimental fifth standby option in Settings.** Multi-AI Chat Desktop is a Tauri 2 workflow hub, not four chat windows placed side by side.

[**Visit the official website →**](https://ted-h-com.github.io/multi-ai-chat-desktop/?lang=en) · [Download v1.9.9](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) · [All releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases) · MIT · no API keys · no analytics

> This app automates provider web pages you already use. Provider UI changes can temporarily break an adapter, and automated use may be subject to each provider's terms. Use only accounts and content you are authorized to use. The app never bypasses login, subscription, age, rate-limit, or security checks.

> **Project status:** six presets, five underlying workflow modes, snapshot/replay tools, and the optional AI-Sister Commemorative Edition remain feature-frozen. This update restores reply capture on ChatGPT and Claude, fixes Stop and timeouts, protects local history, and tightens adapter updates.

## Install first

Get the current stable release from the [**v1.9.9 download page**](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9).

| Platform | Download | First-launch note |
|---|---|---|
| **Windows 10/11 x64** | `x64-setup.exe` or portable `.zip` | Artifacts are unsigned, so SmartScreen may warn. WebView2 is normally present; the installer can fetch it when missing. |
| **macOS Apple Silicon** | `aarch64.dmg` | Ad-hoc signed, not Apple-notarized. No Intel build is published. Follow the steps below on first launch. |
| **Linux x86_64** | `.AppImage` | Run `chmod +x Multi-AI*.AppImage`. Ubuntu 24.04 / Debian 13 or newer is required; the AppImage is built on Ubuntu 24.04. If the window stays blank on a newer distribution such as Ubuntu 26.04, put `LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0` in front of the start command. |

Open each provider pane once and sign in on the provider's real page. Credentials and cookies stay in that provider's isolated local WebView profile; Multi-AI Chat Desktop never asks for your password. On macOS the provider panes currently share the app's single local WebKit data store, which is separate from Safari and your other browsers; per-provider profile directories apply on Windows and Linux.

In the experimental Meta AI path, complete guest, email/mobile, or Facebook/Instagram sign-in **in the Meta pane**. A login in another browser cannot return to the isolated app profile.

### macOS first launch

1. Remove any old `v1.0.0` copy. Open the current DMG and drag the app to **Applications**.
2. Try to open the app once.
3. Within about one hour, open **System Settings → Privacy & Security**, scroll to **Security**, choose **Open Anyway**, and confirm.

The ad-hoc signature protects bundle integrity and avoids the false “app is damaged” result seen in `v1.0.0`; only Developer ID signing plus notarization could remove this exception. Managed Macs may prohibit it.

Portable Windows builds do not show in-app update controls. Update them manually from [GitHub Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest). Installed builds can check for a newer release and open its download page, but the app does not download or install updates itself.

## What's new in v1.9.9

- **Capture ChatGPT and Claude replies** The app reads replies on both providers' current layouts. Claude adapter v6 recognizes transcript replies. ChatGPT's Sentinel sign-in step stays in the pane.
- **Keep partial replies** After Stop or a timeout, the transcript keeps the partial reply with a label. Late replies cannot spill into the next turn.
- **Protect local history** The app saves the whole conversation before making room. It backs up unreadable history when space allows and preserves unreadable settings before replacing them.
- **Limit adapter updates** Downloads use only the configured HTTPS source, are capped at 64 KiB, and cannot expand navigation scopes. Changing the source revokes cached adapters from the old source.
- **Scan replies faster** After the page remounted 100 completed replies, the time for one observer pass fell from 29.9 ms to 1.4 ms. After Claude remounted 200 earlier replies, the time for one backup poll fell from 168.7 ms to 2.0 ms. These medians compare the previous release with v1.9.9 over nine Chromium runs per build and measure only local page processing.

Install the desktop update for the engine, bridge, and host changes. Installed v1.9.x apps also receive Claude adapter v6 through the regular adapter refresh. For v1.9.9, no signed-in provider session was tested on any platform, and no manual tests ran on Windows or Apple Silicon.

[v1.9.9 release notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)

## What's new in v1.9.8

- **Keep the ChatGPT answer** A valid captured reply no longer becomes a false send-confirmation error when the matching user-message node is missing. Historical replies and prompt echoes remain excluded.
- **Read Claude reply bodies** Claude adapter v5 recognizes the CDS assistant reply layout and retains the older selectors. Signed-in compatibility still needs a live retest.
- **Protect the next turn** Delayed acknowledgements and callbacks from an older turn or reloaded page no longer consume or stop the next reply.
- **Maintain privacy and dependencies** Diagnostic API-key fields are redacted, vulnerable dependencies are refreshed, and update checks use the current repository.

Install the desktop update to receive the engine and bridge repairs; refreshing adapters alone is insufficient. Windows and Apple Silicon launch/login retests remain pending.

[v1.9.8 release notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)

## What's new in v1.9.6

- **ChatGPT's Chat/Work layout.** Some ChatGPT accounts now get a newer page layout without the markers the app used to follow a conversation. The app now confirms the send from your message bubble, reads only the final answer, and waits for the answer's action row before finishing. Controls on your own message never count as a finished answer.
- **Signed-out Grok shows Sign in.** Anonymous grok.com shows Sign in / Sign up as links and keeps its send button, so the pane used to say Ready. It now shows Sign in, both on the homepage and on Grok's sign-up paywall after a send.
- **ChatGPT's newer composer.** ChatGPT's ProseMirror composer is recognized for input and Ready.
- **A replaced page fails the step.** A step waiting on a provider now fails when that provider's page is replaced mid-turn, instead of silently waiting out the timeout. Detection is a new bootId. The prompt is not re-sent to the replacement page, because a re-send could double-send if the original send had landed.
- **Composer fill is measured.** Advisory `STATUS_REPORT` fields `fill`, `fillChars`, and `fillMs` carry character counts only. Prompt text never goes into the payload or the event log.
- **ChatGPT replies reach the app.** When ChatGPT replaces your message with a collapsed turn, the anchor that capture was pinned to leaves the page. Capture now keeps the adopted anchor, ignores a detached one, and can read a reply with no anchor once generation has been seen. A reply finished on screen no longer waits out the step timeout.
- **Meta send and receive confirmed.** A Windows run on v1.9.3 completed two roundtable speeches through Meta AI. Stop, new-session reset, and profile persistence are still unverified.
- **Meta login is recognized.** A visible, editable composer counts as logged in, even if a login button or inert placeholder is still on the page.
- **Meta login stays in the pane.** Facebook and Instagram sign-in complete inside the app. A login in another browser cannot return to the isolated Meta profile.
- **Grok Heavy resume timers.** If Grok restores its stop control and continues generating without changing the intermediate answer, stale quiet timers are cancelled and the app waits for generation to finish again.
- **Optional Meta AI standby.** Five choices, exactly four active. The original four stay default; Settings can swap one provider. Profiles stay, and roles and targets repair.
- **Portrait and diagnostics.** Meta AI has its own portrait. Event log and debug bundle label it Meta AI without storing prompts or replies.

Read the [release notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.6).

## Desktop or browser extension?

| | **Desktop (this repository)** | [**Browser extension**](https://ted-h-com.github.io/multi-ai-chat/?lang=en) |
|---|---|---|
| Best for | Complete guided workflows, focused live-provider view, local sessions, snapshots/replay, and local text files | Lightweight use inside Chrome with existing provider tabs |
| Runtime | Tauri app with one isolated local profile per provider (one shared app data store on macOS) | Chrome Side Panel plus normal browser tabs |
| Install | Windows, Apple Silicon macOS, or Linux release | [Chrome Web Store](https://chromewebstore.google.com/detail/multi-ai-chat/nomhpmmhkmolkmpkjfeainjoifkipdah), with automatic approved updates |
| Shared core | Zero API keys, real signed-in provider pages, and multi-provider collaboration | Zero API keys, real signed-in provider pages, and multi-provider collaboration |

Choose Desktop when you want a dedicated workspace and the full local workflow toolset. Choose the extension when you prefer to remain entirely inside Chrome.

## What the desktop edition includes

- **One question, coordinated answers.** Send to selected providers in parallel or let a structured workflow pass results between assigned roles.
- **Reliable background automation.** Provider panes keep working when not focused; rejected back-to-back sends retry once and permanent failures surface clearly.
- **Conversation-first workspace.** The transcript can expand across the window, while provider chips keep the live page and current reading position easy to identify.
- **Six presets, five stable modes.** Free, Debate, Consult, Coding, Roundtable, and the additional Brainstorm preset built on the frozen workflow runtime.
- **Configurable roles.** Four-role defaults assign ChatGPT, Claude, Gemini, and Grok once each. Sequential roles may reuse a provider; roles that run in parallel must remain distinct.
- **Optional Meta AI standby.** Settings can replace exactly one default provider. Profiles stay; roles and targets repair to the active four.
- **Local continuity.** Start a clean conversation or reopen up to 30 locally stored transcripts. Restored follow-ups receive bounded context from that same session only.
- **Readable, faithful output.** Safe semantic Markdown supports headings, nested lists, links, quotes, fenced code, and scrollable tables while preserving math source. Image-only ChatGPT responses can also complete.
- **Reproducible work.** Opt-in snapshots with frozen privacy tiers, replay, checkpoints, Markdown export, provider diagnostics, and a 2,000-event deduplicated in-memory log remain available.
- **Independent interface and response languages.** The UI supports English, Traditional Chinese, Japanese, and German. Auto response language follows an explicit request, then the current question and conversation, using UI language only as fallback.
- **AI-Sister Commemorative Edition.** The optional character theme (four default portraits plus Meta AI) decorates only app-owned surfaces and never reskins provider pages.
- **Agent-ready source launch.** Explicit Codex and Claude Code repository Skills can audit prerequisites and launch the local source app without building an installer.

## Workflows

| Preset | Flow | Good for |
|---|---|---|
| **Free** | Selected providers answer in parallel | Fast comparison and image prompts |
| **Debate** | Pro → Con → Judge → Synthesis | Stress-testing a decision or argument |
| **Consult** | Two independent answers → Review → Final answer | Research and second opinions |
| **Coding** | Specification → Reviews → v1 → Tests → v2 → Acceptance → Final | Structured software planning and review |
| **Roundtable** | 5 rounds × 4 seats = 20 contributions | Slow, adversarial convergence on difficult questions |
| **Brainstorm** | 12 rounds × 4 rotating seats = 48 contributions across five phases | Full-context ideation, a balanced portfolio, and concrete experiments |

Structured workflows preflight every required role. If a provider is unavailable, the app identifies it and lets you open/login, reassign the role, or choose another mode; it never silently substitutes a provider. Standard structured workflows stop on a persistent provider error. Brainstorm instead pauses for an explicit Retry, Skip, or Cancel choice.

Brainstorm is intentionally heavy: keep all four active provider sessions authenticated and allow roughly **45 to 90 minutes**. Its 48-contribution recovery path has automated coverage; v1.9.6 does not add a new real-account ChatGPT↔Grok slow-handoff check.

After a workflow finishes, continue from the bottom composer to keep the same app conversation. Choose **New conversation** for clean session context.

## Privacy and security

- No API keys, Multi-AI Chat account, telemetry, analytics, or conversation backend.
- Prompts go directly to the provider pages you select. Provider services still receive and process them under their own policies.
- Each provider's cookies and browser profile remain under local app data and are never copied into snapshots or diagnostics.
- Remote provider webviews are untrusted and receive **zero Tauri permissions**. Only the bundled local control pane can call app commands.
- Optional adapter updates are data-only JSON, schema-validated, and cannot expand the provider/login/SSO URL scopes bundled with the app.
- Snapshots are opt-in and local, with the shipped `metadata-only`, `hashes`, `prompt-text`, and `full-local` privacy tiers. There is no automatic full-conversation upload or sharing channel.
- Debug bundles, Markdown exports, and share/publish actions run only after an explicit user action. Adapter diagnostics exclude page text, input values, cookies, storage, URL queries, and fragments.

Report vulnerabilities privately through [SECURITY.md](./SECURITY.md); never put cookies, tokens, account data, conversations, provider HTML, or local profile files in a public issue. Provider automation regressions can use the **Adapter broken** issue form after you review the in-app diagnostic preview.

## Known limits and verification status

- Provider sites can change without notice. A DOM or login-flow change may temporarily break automatic input, send, or completion detection until an adapter update ships.
- Provider accounts, subscriptions, quotas, regional availability, terms, and security challenges still apply. The app neither automates nor bypasses them. Claude requires an authenticated account; Gemini may require system-browser guidance for a Google `/sorry` block; Grok challenges must be solved manually in its pane.
- **Windows x64** has verified packaged launch evidence, but artifacts are unsigned and can trigger SmartScreen.
- **macOS Apple Silicon** is partially verified. The DMG is ad-hoc signed and not notarized; an earlier real-device report opened the app and logged into ChatGPT, Claude, and Gemini, while Grok remained on Cloudflare. Current Grok recovery still needs a live Apple Silicon retest. There is no Intel artifact.
- **Linux x86_64** packaging is CI-verified only; there is no current maintainer real-device launch report.
- The v1.9.6 changes have automated coverage only and have not been retested live. No Chat/Work account was available, and no signed-in Grok page was captured live, so the next live check is a Chat/Work account sending one prompt automatically and a signed-in Grok pane staying Ready. Installed apps pick up the Grok and ChatGPT adapter updates through the adapter update (at startup and every six hours) since 2026-09-30, but the ChatGPT Chat/Work engine changes need v1.9.6. A provider engine that goes silent or wedges while its page is never replaced still waits out the 10-minute inactivity window and the 60-minute absolute cap. Meta stays on `inputStrategy: "default"`. Meta stop, new-session reset, and profile persistence remain unverified, and Grok Heavy was not exercised. Prior Windows packaged-launch evidence, the earlier Apple Silicon ChatGPT/Claude/Gemini login report (Grok remained on Cloudflare), and Linux CI-only packaging remain the current record. There is no new Windows, macOS, or Linux launch check for v1.9.6.
- Meta AI guest, email/mobile, or Facebook/Instagram sign-in must finish in the Meta pane. A login in another browser cannot return to the app.
- Snapshots/replay/checkpoints are compatibility-maintained in their shipped form. Beyond the experimental Meta AI standby, there is no marketplace, graph editor, further provider expansion, new persistence schema, embedded terminal agent, telemetry roadmap, Developer ID/notarization program, or self-updater planned for this feature-frozen edition.

See the evidence-based [compatibility matrix](./docs/COMPATIBILITY.md). CI and automated tests are never presented as proof that a live provider account or real desktop device was exercised.

## Launch from source with Codex or Claude Code

Opening or cloning this repository never executes it. Source launch does execute the trusted checkout, JavaScript dependency lifecycle scripts, and Rust build scripts/procedural macros, so review the repository first.

The repo includes two explicit local Skills:

- Codex: [`.agents/skills/launch-multi-ai-chat/SKILL.md`](./.agents/skills/launch-multi-ai-chat/SKILL.md): invoke `$launch-multi-ai-chat` in a local Codex app, CLI, or IDE task.
- Claude Code: [`.claude/skills/launch-multi-ai-chat/SKILL.md`](./.claude/skills/launch-multi-ai-chat/SKILL.md): invoke `/launch-multi-ai-chat` in a local graphical Claude Code session.

The Skills may install only locked project dependencies, build generated code, and start `tauri dev`. They never install/remove host toolchains or global packages, change `PATH` or security settings, build a release installer, read provider credentials, upload receipts, or roll back host changes. Remote/cloud agents cannot display the GUI on your computer. There is intentionally no Docker lane.

Common prerequisites are **Node.js ^22.13.0 || >=24.0.0**, pnpm/Corepack, stable Rust, and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/). The first Rust build can take several minutes. The versioned contract is in [`agent-release.json`](./agent-release.json) and [`docs/AGENT-READY-SOURCE-RELEASE.md`](./docs/AGENT-READY-SOURCE-RELEASE.md).

## Development

The control pane architecture is divided into three primary modules. See the [API Reference](./docs/API_REFERENCE.md) for detailed specifications, parameter types, and developer usage examples. Examples in the API reference assume a module running directly under `src/`.

### 1. Host API (`src/host`)
The `host` module provides a secure, typed proxy bridging the React frontend to the Tauri backend. It is the **only** module authorized to call `invoke` and `listen`.
- Controls webview lifecycles (create, destroy, show, hide, dock).
- Dispatches raw commands directly to providers (e.g., `host.provider.send`, `host.provider.fill`, `host.provider.newSession`).
- Reads configuration from the local `settings.json` via Tauri.

### 2. Automation Bridge (`src/bridge`)
The `bridge` module manages the internal message bus and asynchronous communication with isolated provider webviews.
- Ingests native `document.title` events (lightweight STATUS_REPORT hints).
- Executes polling mechanisms (`startBridgePull`) to retrieve authoritative payloads via callbacks (`RESPONSE_CHUNK` and `RESPONSE_DONE`).
- Distributes internal React state updates securely, stripping any embedded policies to protect downstream prompts.

### 3. Workflow Engine (`src/workflow`)
The `workflow` module orchestrates all multi-provider interactions through `runWorkflow` and its underlying graph-based executor.
- Enforces strict sequential or parallel dependency chains (Free, Debate, Consult, Coding, Roundtable, Brainstorm).
- Supports optional human-confirm checkpoints (`FILL_DRAFT`) between automated turns.
- Records `ExecutionSnapshot` runs for Replay, writing redacted snapshots to disk only when opt-in persistence is enabled.

```sh
corepack enable # only if pnpm is unavailable
pnpm install --frozen-lockfile
pnpm verify
pnpm tauri dev
```

Useful lifecycle checks:

```sh
node scripts/agent/doctor.mjs --json
node scripts/agent/launch.mjs --dry-run --json
node scripts/agent/launch.mjs --wait --timeout-ms 600000 --json
node scripts/agent/status.mjs --json --lines 80
node scripts/agent/stop.mjs --json
```

Only the current run's identity-verified `[MAC_AGENT] READY control-pane` marker means the source app is ready. Runtime state and before/after audit receipts stay in ignored `.agent-runtime/` and are not uploaded automatically. `pnpm tauri build` creates packages for the current platform.

Read the [specification](./docs/SPEC.md), [architecture](./docs/ARCHITECTURE.md), [release guide](./docs/RELEASE.md), [source-launch contract](./docs/AGENT-READY-SOURCE-RELEASE.md), and [contributing guide](./CONTRIBUTING.md) before changing behavior. Adapter changes must preserve schema and URL boundaries.

## Project and credits

Multi-AI Chat Desktop is MIT-licensed software created by **Ted Huang / TED-H** ([TED@TED-H.com](mailto:TED@TED-H.com), [ted-h.com](https://ted-h.com)) and sponsored by [AI-Sister.com](https://ai-sister.com). The commemorative artwork is included with project-specific permission and is not independently offered under the MIT software license; see its [artwork notice](./src/assets/themes/ai-sister/NOTICE.md).

Contributor thanks:

- [Rumi-3653](https://github.com/Rumi-3653) contributed the ChatGPT v7 logged-out detector repair in [#78](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/78).
- [George Ku (`@ufgeorge`)](https://github.com/ufgeorge) reported the provider-limit Brainstorm interruption in [#80](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/80), leading to the v1.8.6 recovery flow.
- [Dave Tseng (`@DaveTseng2019`)](https://github.com/DaveTseng2019) contributed the `v1.3.1` overlay reliability fix; detailed reproductions and proposals in [#10](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/10), [#11](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/11), and [#12](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/12); serializer regression tests in [#14](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/14); Grok challenge and expanded-focus work in [#39](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/39) and [#40](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/40); and the full-width transcript with scroll-linked provider focus in [#51](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/51).
- [CE Lin (`@ChingEnLin`)](https://github.com/ChingEnLin) provided the provider-status report in [#41](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/41) and contributed ChatGPT, Gemini, and Grok adapter repairs in [#42](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/42).
- Windows and macOS users shared reproducible reports and sanitized debug logs that improved first-launch packaging, provider automation, session continuity, and release verification.

Issues and pull requests are welcome within the frozen maintenance scope. Please use [GitHub Issues](https://github.com/TED-H-com/multi-ai-chat-desktop/issues) for reproducible non-security bugs and maintenance questions.
