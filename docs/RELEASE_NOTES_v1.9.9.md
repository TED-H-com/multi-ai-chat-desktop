# v1.9.9: Provider compatibility, dependable workflows and safer local history

This release restores reply capture on the current ChatGPT and Claude layouts, makes Stop, timeouts and replay behave predictably, protects saved conversations when local storage fills up, and tightens the adapter update channel. Updating the desktop app is required for the engine, bridge and host changes. The Claude selector change also ships as adapter v6, which installed v1.9.x apps pick up through the normal adapter refresh.

本版修復目前 ChatGPT 與 Claude 版面的回覆擷取，讓停止、逾時與重播的行為可預期，在本機儲存空間不足時保護已儲存的對話，並強化 adapter 更新通道。引擎、橋接與主機端的修正需要更新桌面 app；Claude 的 selector 變更同時以 adapter v6 發布，已安裝的 v1.9.x 會經由一般的 adapter 更新取得。

## Highlights / 重點

- **Replies arrive from today's provider pages.** Claude transcript answers ([#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154)), current ChatGPT assistant rows and Stop controls ([#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132)), and ChatGPT's Sentinel sign-in step ([#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)) are handled.
- **Stop means stop.** A stopped or timed-out turn cannot send later, cannot leak a late reply into the next turn, and leaves its partial answer labelled in the transcript.
- **History survives a full disk quota.** The app saves the whole conversation first and only then makes room, and it never trades the last good copy of a conversation for an empty one.
- **A narrower adapter channel.** Updates stay on the configured HTTPS source, stop at 64 KiB, cannot widen navigation scopes, and are dropped when the trusted source changes.

目前版面的回覆可以正確收回；停止與逾時不會再把舊回覆帶進下一輪；儲存空間不足時先完整儲存、再騰出空間，不會用空白對話換掉最後一份完好的紀錄；adapter 更新只走設定的 HTTPS 來源、上限 64 KiB、不能擴大導覽範圍，來源變更時會撤銷舊的快取。

## Architecture / 架構

- **Three parts.** A Rust/Tauri 2 host owns the provider webviews and the navigation policy. A React control pane drives the workflows. A small TypeScript engine is injected into each provider page to fill the composer, send, and read the reply.
- **Provider pages get no app privileges.** Provider webviews hold zero Tauri permissions. Status travels through the page title, reply text is pulled by the host with a bounded callback, and every message is bound to the document that produced it.
- **Selectors are data.** Each provider's selectors and timings live in a versioned JSON adapter that is bundled with the app and refreshed from this repository at start-up and every six hours. Versions only move forward.
- **Everything stays local.** Sign-in happens on the provider's own page. Conversations, settings and optional run snapshots are stored on your machine; there is no server, telemetry endpoint or account backend.

主機（Rust／Tauri 2）擁有各 provider 的 webview 與導覽規則；控制面板（React）負責流程；注入各 provider 頁面的小型 TypeScript 引擎負責填入、送出與讀取回覆。Provider webview 沒有任何 Tauri 權限，狀態經由頁面標題傳遞，回覆由主機以有上限的回呼拉取，並綁定產生它的文件。Selector 與時間參數是可版本化的 JSON adapter，隨 app 內建並定期更新，版本只會前進。所有資料留在本機。

## Changes / 變更

### Provider compatibility / Provider 相容性

- **ChatGPT:** the Sentinel sign-in step stays inside the provider pane. The engine recognises the current assistant rows and Stop controls, waits for the finished-turn controls of the last reply body, leaves status rows and action buttons out of the captured answer, and keeps clickable images and inline sources.
- **Claude:** adapter v6 captures answers rendered by the transcript layout and the reply-text bodies inside assistant messages, while the older selectors stay in place. Code and prose next to reply fragments are kept together.
- **Grok:** completion waits for answer content, not for the thinking panel, and navigation keeps the current adapter.
- **Meta AI (experimental):** hydrated composers are recognised, completion waits for streaming, for a visible thinking status and for a loaded image, and prose around code blocks is preserved.
- **Gemini:** embedded sign-in and challenge navigation are limited to trusted URLs.

### Workflows, Stop and reply delivery / 流程、停止與回覆傳遞

- Preflight and execution use the same workflow graph, and every Free target is dispatched exactly once.
- Stop is honoured before dispatch, a send stays in the conversation it was submitted from, and a queued follow-up stays visible when you stop it.
- Stopped and timed-out turns finish with their partial text and a label. Failed and skipped steps appear in the process trace. Late replies cannot enter a replacement turn.
- Each turn has its own final pull and watchdog. Queued replies are read across batches, and replies near the size limit survive native JSON escaping.
- A provider answer that merely begins with "Error:" stays complete in the chat and in the restored context.

### History, replay and export / 歷史、重播與匯出

- Saving writes the full conversation first. Oldest conversations are removed only on a real quota error, never the one you are opening, and an empty new conversation is never stored at the cost of existing content.
- Unreadable stored history is kept as a single backup copy when there is room for it. Without room, it is replaced only by a conversation that holds messages. A conversation you continue after a clock correction counts as recent again.
- Replay is bound to the conversation that recorded the run, never widens a Free run beyond its recorded recipients, accepts multi-line questions, and reports snapshots that are too large to save. Runs recorded by v1.9.8 can still be replayed from the conversation that holds the matching question.
- Snapshots that store prompts keep relayed replies out of them. Markdown export includes the run details of the originating conversation.

### Adapters, diagnostics and security / Adapter、診斷與安全

- Adapter downloads stay on the configured HTTPS endpoint, stop at 64 KiB, and are rejected when they contain unsafe timings, wildcard navigation URLs or selectors made only of delimiters. A changed trusted source revokes adapters cached from the previous one. Overlapping refreshes cannot roll an update back, and a routine refresh never replaces an installed adapter with another one of the same version.
- The engine filters selectors the current WebView cannot parse one by one and keeps the working adapter when nothing usable is left. A live update is delivered once the page is ready.
- Sends and draft fills are bound to the ready document. Title status is accepted only from the current provider document. Provider callback data and local file reads are bounded.
- Broken-adapter reports leave out account details and private URL segments, are validated before the preview opens, and fit the encoded GitHub link.
- An unreadable settings file is preserved as `settings.json.unreadable-N` before it is replaced, also when it only failed to load at start-up, and repairing it never permits an adapter downgrade. The update check verifies the repository and tag before it offers a download.
- Dependency updates patch the vite, cross-spawn, minimatch, semver and cookie advisories.

### Interface / 介面

- Long or sparse tables render within bounds. Escape and keyboard focus stay in the front dialog. The Settings update action recovers when a release check stalls. Failed connections retry and warn when status may be stale.

ChatGPT 的 Sentinel 登入步驟留在窗格內，並辨識目前的回覆列與停止按鈕；Claude adapter v6 擷取 transcript 版面與 reply-text 內文；Grok 等到真正的回答內容才判定完成；Meta AI（實驗性）等待串流與已載入的圖片。流程方面：預檢與執行共用同一張圖、Free 每個對象只送一次、停止會在送出前生效、被停止的後續提問仍留在畫面上、逾時與停止的回覆保留部分文字並加上標示、以「Error:」開頭的正常回答不再被當成錯誤。歷史方面：先完整儲存再騰出空間，不會移除正要開啟的對話，也不會為了空白新對話犧牲既有內容；無法讀取的歷史會保留一份備份；空間不足時，只有含訊息的對話才會取代它。Adapter 更新只走設定的 HTTPS 來源並有大小與範圍限制；診斷報告不含帳號資料與私人網址片段；無法讀取的設定檔會先保留為 `settings.json.unreadable-N`。

Bundled adapters: ChatGPT v9, Claude v6, Gemini v2, Grok v8, experimental Meta v3. ChatGPT, Claude, Gemini, and Grok remain the defaults; exactly four providers are active at a time. Meta AI remains an experimental standby/replacement.

內建 adapter：ChatGPT v9、Claude v6、Gemini v2、Grok v8、實驗性 Meta v3。預設仍為 ChatGPT、Claude、Gemini、Grok，同時恰好啟用四家。Meta AI 維持實驗性備選。

## Measured performance / 實測效能

Measured on the release source with the bundled engine in headless Chromium on Linux (x86-64), next to the v1.9.8 engine on the same machine. Other jobs were running at the time, so the absolute times are indicative and the ratio is the result. Provider response time is outside these measurements.

| Scenario | v1.9.8 | v1.9.9 |
| --- | ---: | ---: |
| One observer pass after the page re-mounts 100 finished replies (median of 9) | 29.9 ms | 1.4 ms |
| One backup poll over a Claude page that re-mounted 200 earlier replies (median of 9) | 168.7 ms | 2.0 ms |

- In both scenarios each build relayed no old reply, and the first one then accepted a newly appended answer.
- Control-pane bundle: 538.81 kB JavaScript (160.97 kB gzip) and 45.04 kB CSS (8.47 kB gzip). v1.9.8 shipped 512.53 kB (152.58 kB gzip).

以發布版原始碼在無頭 Chromium（Linux x86-64）實測內建引擎，並與 v1.9.8 引擎在同一台機器上對照；量測時機器另有其他工作，絕對時間僅供參考，重點是比例。頁面重新掛載 100 則已完成回覆後的單次觀察：29.9 ms → 1.4 ms；Claude 頁面重新掛載 200 則舊回覆後的單次備援輪詢：168.7 ms → 2.0 ms。兩個版本都沒有重送舊回覆。控制面板 bundle 為 538.81 kB（gzip 160.97 kB）。

## Verification and limitations / 驗證與限制

Checked on the release source (Linux, x86-64):

- `pnpm verify`: 1,117 frontend tests in 75 files, 22 agent contract tests, type check, ESLint, and the adapter schema and seed checks. `pnpm build` succeeds.
- Rust: 152 unit tests, `cargo fmt --check`, and Clippy with warnings denied. CI repeats Clippy on Windows, macOS and Linux.
- The compiled bridge and engine ran in headless Chromium against simulated pages of all five providers: two to three turns each, image replies, and an unusable adapter update that was refused.
- Claude adapter v6 passed a nested-layout regression on the v1.9.9 engine and on the v1.9.8 engine, which is the engine installed v1.9.x apps keep after the adapter refresh.
- The Linux build started natively with four providers. Every pane reached a loaded page with a working bridge and the bundled adapter. No account was signed in.
- After adapter v6 reached `main`, the published v1.9.8 Linux build was started with an empty profile. It downloaded Claude adapter v6 and stored it in its adapter cache.
- The release artifacts are checked before publication: checksums, version metadata, bundled adapter versions, and a start of the Linux AppImage on Ubuntu 26.04 with the preload described below.
- Three independent review rounds and two checks of the last fixes preceded the release. Findings that could be verified were fixed with regression tests. Findings that match v1.9.8 behaviour, or that need evidence from signed-in pages, are listed in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156).

Not checked:

- No signed-in provider session was exercised on any platform, and no manual Windows or Apple Silicon smoke test was run. The maintainer waived that gate for this release, as for v1.9.8. [#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132), [#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152) and [#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154) stay open until they are confirmed on real accounts. If a provider pane misbehaves, pane menu → **Report** produces a redacted diagnostic you can review before sending.
- The Windows installer is unsigned, and the macOS build is ad-hoc signed and not notarized, as before.
- `pnpm audit` reports no known advisories. The GLib advisory GHSA-wrw7-89jp-8q8g stays open: the GTK3/Tauri line requires glib 0.18 and the fix is in 0.20.

Linux AppImage:

- The AppImage is built on Ubuntu 24.04, like v1.9.8, and needs Ubuntu 24.04, Debian 13 or newer. The release workflow now pins that image, because `ubuntu-latest` moved to 26.04 and a bundle built there cannot start on 24.04.
- On Ubuntu 26.04 (Mesa 26.0, libwayland 1.24) the window stays blank. The AppImage carries an older `libwayland-client` than the system's Mesa needs, so the page renderer stops at start-up. v1.9.8 behaves the same way. Until the packaging changes, start the app with the system library in front:

  ```sh
  LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
  ```

  Other distributions keep the library in `/usr/lib64` or `/usr/lib`. This is tracked in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156).

發布版原始碼已通過：`pnpm verify`（75 個檔案、1,117 項前端測試、22 項 agent 測試、型別檢查、ESLint、adapter schema）、`pnpm build`、152 項 Rust 測試、fmt 與 Clippy；編譯後的橋接與引擎在無頭 Chromium 中對五家 provider 的模擬頁面完成多輪對話；Claude adapter v6 在 v1.9.9 與 v1.9.8 引擎上都通過巢狀版面回歸；Linux 原生啟動四家 provider 皆到達可用狀態（未登入帳號）。發布前另經三輪獨立審查與兩次針對最後修正的複查，可驗證的問題都已修正，其餘（與 v1.9.8 相同的行為、或需要已登入實站證據者）列在 [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156)。

**未驗證：**任何平台都沒有以已登入的帳號實測，也沒有做 Windows 或 Apple Silicon 的人工測試；維護者比照 v1.9.8 豁免了這道關卡，#132、#152、#154 在實際帳號確認前維持開啟。Windows 安裝檔未簽章，macOS 為 ad-hoc 簽章、未公證。GLib 公告 GHSA-wrw7-89jp-8q8g 仍未解決（GTK3／Tauri 需要 glib 0.18）。

**Linux AppImage：**與 v1.9.8 相同，在 Ubuntu 24.04 上建置，需要 Ubuntu 24.04、Debian 13 或更新版本。在 Ubuntu 26.04（Mesa 26.0）上視窗會一片空白，原因是 AppImage 內附的 `libwayland-client` 比系統 Mesa 需要的版本舊；v1.9.8 也有同樣的情況。在封裝方式調整之前，請用 `LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage` 啟動。

## Upgrade and rollback / 升級與回復

- Install over v1.9.8. Settings, sign-ins and saved conversations are kept.
- The adapter cache is rebuilt on first start: the cache files written by v1.9.8 are left on disk but are not read, because they do not record which source they came from. Until the first successful refresh the bundled adapters are used; they are at least as new as anything published at release time.
- Claude adapter v6 is also published for installed v1.9.x apps. Adapter versions only move forward, so it stays in place if you return to v1.9.8.
- v1.9.8 remains available on the [releases page](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8) if you need to go back.

直接覆蓋安裝即可，設定、登入狀態與已儲存的對話都會保留。Adapter 快取會在第一次啟動時重建：v1.9.8 寫入的快取檔會留在磁碟上但不再讀取（因為沒有記錄來源）；在第一次成功更新之前使用內建 adapter。Claude adapter v6 也會發布給已安裝的 v1.9.x；adapter 版本只會前進，因此退回 v1.9.8 後仍會保留。需要時可從 [v1.9.8 發布頁](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)取回前一版。
