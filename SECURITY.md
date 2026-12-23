# Security Policy

## Supported versions

Security fixes are maintained on the latest `main` branch and the latest published GitHub Release. Older releases may be asked to upgrade before a report is investigated.

| Version | Supported |
|---|---|
| Latest published release | Yes |
| Current `main` | Yes |
| Older releases | No |

## Report a vulnerability

Do not open a public issue for a vulnerability or include cookies, account data, conversation text, provider-page HTML, access tokens, or local profile files in a report.

Use GitHub's private **Report a vulnerability** form under the repository Security tab when available. Otherwise email [TED@TED-H.com](mailto:TED@TED-H.com) with the subject `[security] multi-ai-chat-desktop`.

Please include:

- affected app version, commit, operating system, and installation type;
- a minimal reproduction that uses test data and a disposable provider account where possible;
- the expected and observed security boundary;
- whether provider cookies, local files, Tauri commands, adapter updates, or exported diagnostics are involved;
- any suggested mitigation and whether disclosure is time-sensitive.

This is a feature-frozen, best-effort open-source project and does not promise a response SLA. Reports that can expose user data or cross the local/remote trust boundary are prioritized.

## Security boundaries

- Provider pages are untrusted remote content. Their `ai-<provider>` webviews receive no Tauri capability and no `remote.urls` permission.
- Tauri grants app commands only to the local `main` control WebView. Every registered Rust app command except `settings_get` and `settings_set` also checks that the caller's WebView label is `main`. Those two rely on the capability restriction.
- The packaged control pane uses the Content Security Policy (CSP) in `src-tauri/tauri.conf.json`. With `devCsp` set to `null`, Tauri has no separate development policy. Test CSP changes in a packaged build. `pnpm tauri dev` serves the pane from Vite and may behave differently.
- All builds check for adapter updates at startup and every six hours. The app skips the check if it cannot read settings. Scheduled checks apply a remote adapter only if its `adapterVersion` is higher.
- To change the HTTPS source, open **Settings → Advanced & diagnostics → Adapter base URL** and save the new URL. Changing the source can apply the same or an older adapter version. The default is `https://raw.githubusercontent.com/TED-H-com/multi-ai-chat-desktop/main/adapters/`. The app rejects redirects and files over 64 KiB.
- Remote adapters are data-only JSON. They may update selectors, approved input/send strategies and timing, but cannot expand the bundled provider, login, match or SSO URL scopes.
- Sign in on the provider's own page. The app never asks for your password. Windows and Linux use a separate WebView data directory for each provider at `<app-data>/webviews/<provider>/`. On macOS, WKWebView ignores the per-provider directory, so all provider panes share the app's default WebKit data store.
- The control pane saves conversation history in `localStorage`. The app has no conversation server, telemetry endpoint or account backend.
- The **Durable snapshots** setting is off by default. If you turn it on under **Settings → Privacy & history**, the app also saves workflow snapshots as JSON files in `<app-data>/snapshots/`. **Snapshot redaction tier** controls what each file contains.
  - `metadata-only` (default) omits prompt, edit and reply text.
  - `hashes` stores SHA-256 hashes of that text.
  - `prompt-text` stores prompts and human edits in clear text and hashes provider replies.
  - `full-local` stores prompts, human edits and provider replies in clear text.
- Debug bundles and Markdown exports are created only after explicit user action. The adapter diagnostic report excludes page text, input values, cookies, storage, query strings, and fragments.

The app stores `settings.json` in `<app-data>`, Tauri's data directory for `com.tedh.multiaichat`. Its usual location depends on the platform.

- `%APPDATA%\com.tedh.multiaichat\` on Windows
- `~/Library/Application Support/com.tedh.multiaichat/` on macOS
- `~/.local/share/com.tedh.multiaichat/` on Linux

Provider account security, provider service availability, provider terms, browser-engine vulnerabilities, and a compromised local machine remain outside this application's security boundary.

## 繁體中文摘要

請勿用公開 Issue 回報漏洞，也不要附上 cookie、帳號資料、對話文字、token、provider HTML 或本機 profile。優先使用 GitHub Security 頁面的私人 **Report a vulnerability**；若該功能不可用，請寄信至 [TED@TED-H.com](mailto:TED@TED-H.com)，主旨使用 `[security] multi-ai-chat-desktop`。

遠端 provider webview 沒有 Tauri 權限。只有本機 `main` 控制介面可呼叫 app command。遠端 adapter 只能更新受限 JSON，不能新增或放寬 provider／登入／SSO 網域範圍。

控制窗格會將對話紀錄儲存在 `localStorage`。「持久化 snapshots」預設為關閉。開啟後，程式還會將工作流程快照寫入 `<app-data>/snapshots/`。`prompt-text` 會以明文儲存提示詞和手動編輯的內容，AI 回覆只儲存雜湊值。`full-local` 也會以明文儲存 AI 回覆。
