# Multi-AI Chat Desktop

**English** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [Deutsch](./README.de.md)

Ask once, and four AI services, each signed in with your own account, answer, review, challenge, and refine one another's work. **ChatGPT, Claude, Gemini, and Grok are the default lineup; Meta AI is an experimental fifth option you can swap in from Settings.** Multi-AI Chat Desktop is a Tauri 2 workflow app, not four chat windows placed side by side.

[**Visit the official website →**](https://ted-h-com.github.io/multi-ai-chat-desktop/?lang=en) · [Download v1.9.9](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) · [All releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases) · MIT · no API keys · no analytics

> The app automates provider web pages you already use. When a provider changes its page, automation can break until an adapter update or a new app version ships, and automated use may be subject to each provider's terms. Use only accounts and content you are authorized to use. The app never bypasses login, subscription, age, rate-limit, or security checks.

> **Project status:** the feature set is frozen: six presets, five workflow modes, snapshot and replay tools, and the optional AI-Sister Commemorative Edition theme. v1.9.9 updates reply capture for current ChatGPT and Claude pages (tested on simulated pages, not yet on signed-in accounts), fixes Stop and timeouts, protects saved history, and tightens adapter updates. **On Linux, v1.9.9 shows provider pages over the app window; see [Linux](#linux).**

## Install

Download the current release from the [**v1.9.9 release page**](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9).

| Platform | File | Notes |
|---|---|---|
| **Windows 10/11 x64** | `Multi-AI.Chat.Desktop_1.9.9_x64-setup.exe` (installer) or `Multi-AI-Chat-Desktop-1.9.9-windows-portable.zip` | The files are not code-signed, so SmartScreen may warn. The installer downloads WebView2 if it is missing. The portable ZIP needs WebView2 already installed; extract all of it and keep the `PORTABLE` file next to the program. |
| **macOS Apple Silicon** | `Multi-AI.Chat.Desktop_1.9.9_aarch64.dmg` | Ad-hoc signed, not notarized by Apple. There is no Intel build. See [macOS](#macos). |
| **Linux x86_64** | `Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage` | Needs Ubuntu 24.04, Debian 13, or newer (glibc 2.38 or later); Debian 12 and Ubuntu 22.04 are too old. See [Linux](#linux). |

Open each provider pane once and sign in on the provider's own page. Multi-AI Chat Desktop never asks for your password. For the experimental Meta AI, finish sign-in inside the Meta pane with whichever method Meta offers; a sign-in in another browser does not carry over to the app.

### macOS

1. Remove any old `v1.0.0` copy. Open the DMG and drag the app to **Applications**.
2. Try to open the app once. macOS blocks it.
3. Within about an hour, open **System Settings → Privacy & Security**, scroll to **Security**, choose **Open Anyway**, and confirm.

The ad-hoc signature lets macOS check that the app was not altered, which avoids the false “app is damaged” message seen in `v1.0.0`. Only Developer ID signing plus Apple notarization would remove this step. Managed Macs may not allow it.

### Linux

1. Make the file executable and start it:

   ```sh
   chmod +x Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ```

2. If the app closes right away or its window stays empty (seen on Ubuntu 26.04), start it with your system's Wayland client library loaded first (this applies even if your desktop does not use Wayland). The AppImage carries an older copy of this library than newer Mesa graphics drivers need.

   ```sh
   LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ```

   The path above is for Ubuntu and Debian. Fedora uses `/usr/lib64/libwayland-client.so.0` and Arch uses `/usr/lib/libwayland-client.so.0`; `ldconfig -p | grep libwayland-client` shows the path on your system.

**Known problem in v1.9.9 and v1.9.8:** provider pages are not placed inside their panes. Each page fills the window width as a strip, and together they cover most of the app, including the message box, so the app cannot be used normally on Linux once a provider is open. The fix is merged in [#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159) and ships in the next release. Windows and macOS are not affected.

### Updates

- **App updates are manual.** Installed builds can check GitHub from **Settings → Check for updates** and open the download page. The portable Windows build hides this check; get new versions from [GitHub Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest). The app never downloads or installs a new version by itself.
- **Adapter updates are automatic.** Adapters are small JSON files that tell the app how to work with each provider's page. The app checks for newer ones at startup and every six hours; see [Privacy and security](#privacy-and-security).
- Installing a new version over an older one should keep your settings, sign-ins, and saved conversations, because they are stored in your user profile, not next to the program. For v1.9.9 only the settings file was checked across an upgrade (on Linux). If a provider asks you to sign in again, sign in inside its pane.

## What's new in v1.9.9

- **Replies from current ChatGPT and Claude pages.** The app now reads replies on ChatGPT's current page layout, and Claude adapter v6 reads Claude's transcript layout. ChatGPT's extra security check during sign-in now stays inside the pane. These changes were tested with simulated pages and automated tests, not yet on signed-in accounts.
- **Partial replies are kept.** After Stop or a timeout, the transcript keeps the partial reply and labels it. Replies still queued from that turn are discarded before the next turn starts.
- **Saved history is protected.** When the app's local storage is full, the oldest saved conversations are removed first. The conversation you are working in is never removed; if it still does not fit, its newest changes are not saved and the app asks you to export it. Unreadable saved history is copied aside first when there is room, and an unreadable settings file is normally kept as `settings.json.unreadable-1` before it is replaced.
- **Stricter adapter updates.** Adapter updates are downloaded only from the HTTPS source set in Settings, are limited to 64 KiB each, and cannot let a provider page open sites the app does not already allow. Switching to another source drops the adapters cached from the old one.
- **Faster on long conversations.** When a provider page redraws many earlier replies at once, the app checks it for a new reply much faster: about 20 times faster than v1.9.8 after 100 replies are redrawn, and about 80 times faster for a Claude page that redraws 200 (headless Chromium on one busy machine, median of nine runs: 29.9 → 1.4 ms and 168.7 → 2.0 ms). Provider response time is not included.

Install v1.9.9 to get these fixes. Earlier installed versions that use the default adapter source can also download Claude adapter v6 through their automatic adapter refresh (confirmed only with the v1.9.8 Linux AppImage), but some Claude layouts are read in full only by the v1.9.9 app. No signed-in provider session was tested for v1.9.9 on any platform, and no manual tests ran on Windows or Apple Silicon.

[v1.9.9 release notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)

## Earlier releases

- **v1.9.8** keeps a valid ChatGPT reply when the matching user message cannot be found, adds Claude adapter v5, and stops late acknowledgements from an older turn from affecting the next one. [Release notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)
- **v1.9.6** recognizes ChatGPT's Chat/Work layout and its newer composer, and shows Sign in for signed-out Grok. [Release notes](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.6)

All versions are listed on the [releases page](https://github.com/TED-H-com/multi-ai-chat-desktop/releases).

## Desktop or browser extension?

| | **Desktop (this repository)** | [**Browser extension**](https://ted-h-com.github.io/multi-ai-chat/?lang=en) |
|---|---|---|
| Best for | Complete guided workflows, a focused live-provider view, local sessions, snapshots and replay, and local text files | Lightweight use inside Chrome with your existing provider tabs |
| Runtime | Tauri app; each provider has its own local WebView profile on Windows and Linux (one shared app data store on macOS) | Chrome side panel plus normal browser tabs |
| Install | Windows, Apple Silicon macOS, or Linux release | [Chrome Web Store](https://chromewebstore.google.com/detail/multi-ai-chat/nomhpmmhkmolkmpkjfeainjoifkipdah) |
| Shared core | No API keys, real signed-in provider pages, and multi-provider collaboration | No API keys, real signed-in provider pages, and multi-provider collaboration |

Choose Desktop when you want a dedicated workspace and the full local workflow toolset. Choose the extension when you prefer to stay entirely inside Chrome.

## What the desktop edition includes

- **One question, coordinated answers.** Send to selected providers in parallel, or let a structured workflow pass results between assigned roles.
- **Background automation.** Provider panes keep working when they are not in view. In structured workflows, a send that a provider page did not accept is retried once, and lasting failures are shown clearly.
- **Conversation-first workspace.** The transcript can expand across the window. As you scroll it, a small blue dot marks the matching provider chip (its tooltip includes **Currently reading**), and selecting a chip shows that provider's live page.
- **Six presets, five modes.** Free, Debate, Consult, Coding, Roundtable, and the Brainstorm preset built on the same workflow runtime.
- **Configurable roles.** By default each of ChatGPT, Claude, Gemini, and Grok takes one of four roles. Sequential roles may reuse a provider; roles that run in parallel must use different providers.
- **Optional Meta AI.** Settings can swap Meta AI in for one default provider. Saved sign-ins stay, and workflow roles and Free targets are adjusted to the four active providers.
- **Local conversations.** Start a new conversation or reopen one of up to 30 saved ones. When 30 are saved, starting a new conversation removes the oldest one. A follow-up in a reopened conversation includes a limited amount of context from that conversation only.
- **Readable output.** Markdown rendering supports headings, nested lists, links, quotes, fenced code, and scrollable tables, and keeps the TeX source of math when the provider page exposes it. Image-only ChatGPT replies also complete.
- **Run records and replay.** The last run can be replayed until you close the app. Turn on **Durable snapshots** under **Settings → Privacy & history** to keep runs on disk at one of four privacy levels (**Snapshot redaction tier**) and replay them later. Markdown export, provider diagnostics, and an in-memory event log of up to 2,000 events are also available.
- **Separate interface and answer languages.** The interface supports English, Traditional Chinese, Japanese, and German. In Auto, the app asks providers to answer in the language you request, otherwise in the language of your question and conversation, with the interface language as the fallback.
- **AI-Sister Commemorative Edition.** The optional character theme (four default portraits plus Meta AI) decorates only the app's own surfaces and never changes provider pages.
- **Agent-ready source launch.** Repository Skills for Codex and Claude Code can check prerequisites and start the app from source without building an installer.

## Workflows

| Preset | Flow | Good for |
|---|---|---|
| **Free** | Selected providers answer in parallel | Fast comparison and image prompts |
| **Debate** | Pro → Con → Judge → Synthesis | Stress-testing a decision or argument |
| **Consult** | Two independent answers → Review → Final answer | Research and second opinions |
| **Coding** | Specification → Spec review → v1 → Code review → Test analysis → v2 → Acceptance review → Final revision | Structured software planning and review |
| **Roundtable** | 5 rounds × 4 seats = 20 contributions | Slow, adversarial convergence on difficult questions |
| **Brainstorm** | 12 rounds × 4 rotating seats = 48 contributions across five phases | Full-context ideation, a balanced portfolio, and concrete experiments |

Before a structured workflow starts, the app checks every provider it needs. If one is unavailable, the app names it and offers to open it so you can sign in (or Settings, if a role points to the provider on standby), or to switch to Free. It never silently substitutes another provider. If a step times out, any structured workflow pauses and asks you to Retry, Skip, or Cancel. If a provider page reports an error, standard workflows stop, while Brainstorm pauses with the same three choices.

Brainstorm is long. With the default roles all four providers must be signed in, and the app estimates **45 to 90 minutes** per run.

After a workflow finishes, keep typing in the bottom composer to continue the same conversation. **New conversation** saves the current conversation to the list, starts an empty one in Free mode, and opens a new chat on each open provider page the next time you send that provider a message. It does not delete anything on the provider's site or sign you out.

## Privacy and security

- No API keys, Multi-AI Chat account, telemetry, analytics, or conversation backend.
- Your prompts go to the provider pages you select, and those services process them under their own policies. Besides your question, a prompt can include text from files you insert, earlier answers from other providers in the workflow, the app's workflow and answer-language instructions, and, after you reopen a saved conversation, up to 16 of its recent messages (at most 12,000 characters).
- Remote provider pages are untrusted and receive **zero Tauri permissions**. Only the app's bundled control pane can call app commands.
- **Adapter updates are automatic.** At startup and every six hours, the app checks the HTTPS source set in Settings (by default the `adapters/` folder on this repository's `main` branch). Adapters are data-only JSON that the app checks before use. Each file is limited to 64 KiB, redirects are refused, and an adapter cannot widen the provider, login, or sign-in addresses bundled with the app. Scheduled checks replace an adapter only with a higher version; changing the source in Settings can also apply the same or an older version.
- Conversations are saved automatically in the app's local storage. Workflow snapshots are written to disk only if you turn them on, at one of four privacy levels: `metadata-only`, `hashes`, `prompt-text`, or `full-local`. `prompt-text` stores your prompts in readable form, and `full-local` also stores the replies. A small recovery file stores the workflow's progress and a hash of the question, not its text. Nothing is uploaded or shared automatically.
- Debug bundles, event-log copies, Markdown exports, and issue reports are created only when you choose them. Adapter diagnostics leave out page text, input values, cookies, storage, URL queries, and fragments.

### Where data is stored

| | Windows | macOS | Linux |
|---|---|---|---|
| App data folder | `%APPDATA%\com.tedh.multiaichat\` | `~/Library/Application Support/com.tedh.multiaichat/` | `~/.local/share/com.tedh.multiaichat/` |
| Provider sign-ins and cookies | A separate WebView profile per provider in `webviews\<provider>\` inside the app data folder | One WebKit data store shared by all provider panes, separate from Safari | A separate WebView profile per provider in `webviews/<provider>/` inside the app data folder |

The app data folder holds `settings.json`, the adapter cache, the recovery file, and saved snapshots. Saved conversations are in the app's own web storage: on Windows under `%LOCALAPPDATA%\com.tedh.multiaichat\`, on Linux inside the app data folder, and on macOS in the app's WebKit data store. The portable Windows build uses the same locations and writes nothing to the folder you extracted.

Report vulnerabilities privately through [SECURITY.md](./SECURITY.md); never put cookies, tokens, account data, conversations, provider HTML, or local profile files in a public issue. If a provider page stops working with the app, use **Report** in the pane's **⋯** (More provider actions) menu, review the preview, and file it, or use the **Adapter broken** issue form. In v1.9.9 the page covers that menu in **Real page** view, so on Windows and macOS click **Text** first. On Linux that does not help, because provider pages cover the app there (see [Linux](#linux)). The next release fixes both.

## Known limits and verification status

- Provider sites can change without notice. A change to a page or its sign-in flow can break automatic input, sending, or reply detection until an adapter update or a new app version ships.
- Provider accounts, subscriptions, usage limits, regional availability, terms, and security checks still apply; the app neither automates nor bypasses them. Claude needs a signed-in account. If Google shows its `/sorry` page in the Gemini pane, the app offers to open Gemini in your browser, which does not sign in the app. Complete Grok's security checks yourself in its pane.
- **Linux x86_64:** in v1.9.8 and v1.9.9 provider pages cover the app window (see [Linux](#linux)). Starts of the v1.9.9 AppImage were checked on a virtual screen (Xvfb) without a desktop or graphics card on Ubuntu 24.04, Debian 13, Ubuntu 25.10, and Ubuntu 26.04 (with the preload). There is no report from a real Linux desktop.
- **Windows x64:** earlier versions were launched on real Windows devices; v1.9.9 was not tested by hand. The files are unsigned and can trigger SmartScreen.
- **macOS Apple Silicon:** a v1.0.1 report signed in to ChatGPT, Claude, and Gemini, while Grok stayed on its Cloudflare check. A v1.9.8 report ([#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)) found that ChatGPT sign-in left the app and stalled; v1.9.9 keeps that step in the pane but was not tested by hand. There is no Intel build.
- **Not yet confirmed on signed-in accounts:** reply capture on ChatGPT ([#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132)) and Claude ([#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154)); ChatGPT sign-in on macOS ([#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)); Stop, new-conversation reset, and staying signed in on Meta AI; and Grok Heavy.
- Each attempt at a step waits at most 10 minutes without provider activity and 60 minutes in total. A provider page that freezes without reloading can hold a step until one of these limits.
- Snapshots, replay, and recovery checkpoints are maintained in their current form. Beyond the experimental Meta AI option, this feature-frozen edition plans no marketplace, graph editor, further providers, new persistence schema, embedded terminal agent, telemetry, Developer ID signing or notarization, or self-updater.

See the evidence-based [compatibility matrix](./docs/COMPATIBILITY.md). CI and automated tests are never presented as proof that a live provider account or a real desktop device was exercised.

## Launch from source with Codex or Claude Code

Opening or cloning this repository never runs it. Launching from source does run the checkout, JavaScript dependency lifecycle scripts, and Rust build scripts and procedural macros, so review the repository first.

The repository includes two explicit local Skills:

- Codex: [`.agents/skills/launch-multi-ai-chat/SKILL.md`](./.agents/skills/launch-multi-ai-chat/SKILL.md): invoke `$launch-multi-ai-chat` in a local Codex app, CLI, or IDE task.
- Claude Code: [`.claude/skills/launch-multi-ai-chat/SKILL.md`](./.claude/skills/launch-multi-ai-chat/SKILL.md): invoke `/launch-multi-ai-chat` in a local graphical Claude Code session.

The Skills may install the project's dependencies from the lockfile when they are missing, build generated code, and start `tauri dev`. They never install or remove host toolchains or global packages, change `PATH` or security settings, build a release installer, read provider credentials, upload receipts, or roll back host changes. Remote or cloud agents cannot show the app window on your computer. There is intentionally no Docker lane.

Common prerequisites are **Node.js ^22.13.0 || >=24.0.0**, pnpm or Corepack, stable Rust, and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/). The first Rust build can take several minutes. The versioned contract is in [`agent-release.json`](./agent-release.json) and [`docs/AGENT-READY-SOURCE-RELEASE.md`](./docs/AGENT-READY-SOURCE-RELEASE.md).

## Development

The control pane is divided into three main modules. See the [API Reference](./docs/API_REFERENCE.md) for types, parameters, and examples; its examples assume a module directly under `src/`.

### 1. Host API (`src/host`)
The `host` module is the typed bridge from the React frontend to the Tauri backend, and the **only** module that calls `invoke` and `listen`.
- Opens, closes, shows, hides, parks, and positions provider webviews.
- Asks the Rust host to run guarded commands in a provider page (for example `host.provider.send`, `host.provider.fill`) or to navigate it to a new chat (`host.provider.newSession`).
- Reads and saves `settings.json` through Rust commands, which normalize the values.

### 2. Automation bridge (`src/bridge`)
The `bridge` module runs the local message bus and talks to the isolated provider webviews.
- Receives status reports that provider pages send through `document.title` (`STATUS_REPORT`), after the Rust host checks them.
- Pulls reply payloads (`RESPONSE_CHUNK` and `RESPONSE_DONE`) from pending providers (`startBridgePull`).
- Removes echoed response-language instructions from replies before they reach the app. All other provider text stays untrusted.

### 3. Workflow engine (`src/workflow`)
The `workflow` module runs multi-provider work on a graph-based executor. Normal sends enter through `runWorkflow`; snapshot replay uses the same executor.
- Runs the Free, Debate, Consult, Coding, Roundtable, and Brainstorm graphs in their fixed sequential or parallel order.
- Supports optional draft checkpoints on serial steps (confirm, edit in the provider pane, or skip). The app's own sends do not turn them on.
- Records `ExecutionSnapshot` runs for replay, and writes them to disk only when snapshot saving is on, at the selected privacy level.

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

Only the current run's identity-verified `[MAC_AGENT] READY control-pane` marker means the source app is ready. Runtime state and before/after audit receipts stay in the ignored `.agent-runtime/` folder and are not uploaded. `pnpm tauri build` creates packages for the current platform.

Read the [specification](./docs/SPEC.md), [architecture](./docs/ARCHITECTURE.md), [release guide](./docs/RELEASE.md), [source-launch contract](./docs/AGENT-READY-SOURCE-RELEASE.md), and [contributing guide](./CONTRIBUTING.md) before changing behavior. Adapter changes must keep the schema and URL boundaries.

## Project and credits

Multi-AI Chat Desktop is MIT-licensed software created by **Ted Huang / TED-H** ([TED@TED-H.com](mailto:TED@TED-H.com), [ted-h.com](https://ted-h.com)) and sponsored by [AI-Sister.com](https://ai-sister.com). The commemorative artwork is included with project-specific permission and is not offered under the MIT software license; see its [artwork notice](./src/assets/themes/ai-sister/NOTICE.md).

Contributor thanks:

- [Rumi-3653](https://github.com/Rumi-3653) contributed the ChatGPT v7 logged-out detector repair in [#78](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/78).
- [George Ku (`@ufgeorge`)](https://github.com/ufgeorge) reported the provider-limit Brainstorm interruption in [#80](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/80), leading to the v1.8.6 recovery flow.
- [Dave Tseng (`@DaveTseng2019`)](https://github.com/DaveTseng2019) contributed the `v1.3.1` overlay reliability fix; detailed reproductions and proposals in [#10](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/10), [#11](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/11), and [#12](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/12); serializer regression tests in [#14](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/14); Grok challenge and expanded-focus work in [#39](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/39) and [#40](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/40); and the full-width transcript with scroll-linked provider focus in [#51](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/51).
- [CE Lin (`@ChingEnLin`)](https://github.com/ChingEnLin) provided the provider-status report in [#41](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/41) and contributed ChatGPT, Gemini, and Grok adapter repairs in [#42](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/42).
- Windows and macOS users shared reproducible reports and sanitized debug logs that improved first-launch packaging, provider automation, session continuity, and release verification.

Issues and pull requests are welcome within the frozen maintenance scope. Please use [GitHub Issues](https://github.com/TED-H-com/multi-ai-chat-desktop/issues) for reproducible non-security bugs and maintenance questions.
