# v1.9.9: Provider compatibility, dependable workflows and safer local history

This release updates reply capture for the current ChatGPT and Claude layouts (tested on simulated pages, not yet on signed-in accounts), makes Stop, timeouts and replay behave predictably, protects saved conversations when the app's local storage fills up, and tightens the adapter update channel. The engine, bridge and host changes need the v1.9.9 app. The Claude selector change is also published as adapter v6, which earlier installed versions that use the default adapter source can download through their adapter refresh (confirmed with the v1.9.8 Linux AppImage). On their older engine it does not cover every layout that v1.9.9 handles.

**Linux:** as in v1.9.8, open provider pages cover the app window on Linux. The fix ([#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159)) ships in the next release. See [Linux AppImage](#linux-appimage) below.

本版更新目前 ChatGPT 與 Claude 版面的回覆擷取（已在模擬頁面測試，尚未以已登入的帳號確認），讓停止、逾時與重播的行為可預期，在 app 的本機儲存空間用盡時保護已儲存的對話，並強化 adapter 更新通道。引擎、橋接與主機端的修正需要 v1.9.9 app。Claude 的 selector 變更同時以 adapter v6 發布，使用預設 adapter 來源的較早版本可經由 adapter 更新下載（已以 v1.9.8 的 Linux AppImage 確認），但在舊引擎上無法涵蓋 v1.9.9 能處理的所有版面。

**Linux：**與 v1.9.8 相同，在 Linux 上開啟的 provider 頁面會蓋住 app 視窗。修正（[#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159)）會在下一版發布，詳見下方 [Linux AppImage](#linux-appimage)。

## Highlights / 重點

- **Capture updated for today's provider pages.** Claude transcript answers ([#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154)), current ChatGPT assistant rows and Stop controls ([#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132)), and the Sentinel security check that ChatGPT loads during sign-in ([#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)) are handled. This was tested on simulated pages; confirmation on signed-in accounts is pending.
- **Stop ends the turn.** A stopped or timed-out turn cannot send later, its queued replies are discarded before the next turn starts, and its partial answer stays labelled in the transcript.
- **History survives a full storage quota.** When storage is full, the app saves the whole conversation first and only then makes room, and it never deletes saved messages to store an empty conversation. As in v1.9.8, the list keeps at most 30 conversations, so starting a new one when 30 are stored removes the oldest.
- **A narrower adapter channel.** Updates stay on the configured HTTPS source, stop at 64 KiB, cannot widen the sites a provider pane may open, and are dropped when the trusted source changes.

針對目前的版面更新了回覆擷取（已在模擬頁面測試，尚待以已登入的帳號確認）；停止或逾時的那一輪不會再送出，已排隊的回覆會在下一輪開始前清除；儲存空間不足時先完整儲存、再騰出空間，不會為了儲存空白對話而刪掉含訊息的紀錄（對話清單與 v1.9.8 一樣最多 30 則，已有 30 則時開新對話會移除最舊的一則）；adapter 更新只走設定的 HTTPS 來源、上限 64 KiB、不能擴大導覽範圍，來源變更時會撤銷舊的快取。

## Architecture / 架構

- **Three parts.** A Rust/Tauri 2 host owns the provider webviews and the navigation policy. A React control pane drives the workflows. A small TypeScript engine is injected into each provider page to fill the composer, send, and read the reply.
- **Provider pages get no app privileges.** Provider webviews hold zero Tauri permissions. Status travels through the page title, reply text is pulled by the host with a bounded callback, and every message is bound to the document that produced it.
- **Selectors are data.** Each provider's selectors and timings live in a versioned JSON adapter that is bundled with the app and refreshed at start-up and every six hours from the adapter source set in Settings (by default this repository). Scheduled refreshes only move to a higher version; changing the source in Settings can also apply the same or an older one.
- **Everything stays local.** Sign-in happens on the provider's own page. Conversations, settings and optional run snapshots are stored on your machine; there is no server, telemetry endpoint or account backend.

主機（Rust／Tauri 2）擁有各 provider 的 webview 與導覽規則；控制面板（React）負責流程；注入各 provider 頁面的小型 TypeScript 引擎負責填入、送出與讀取回覆。Provider webview 沒有任何 Tauri 權限，狀態經由頁面標題傳遞，回覆由主機以有上限的回呼拉取，並綁定產生它的文件。Selector 與時間參數是可版本化的 JSON adapter，隨 app 內建，並在啟動時及每六小時從設定中的 adapter 來源（預設為本 repo）更新。例行更新只會換成較高的版本；在設定中變更來源時，也可能套用相同或較舊的版本。所有資料留在本機。

## Changes / 變更

### Provider compatibility / Provider 相容性

- **ChatGPT:** the Sentinel security check that ChatGPT loads during sign-in stays inside the provider pane. The engine recognises the current assistant rows and Stop controls, waits for the finished-turn controls of the last reply body, leaves status rows and action buttons out of the captured answer, and keeps clickable images and inline sources.
- **Claude:** adapter v6 captures answers rendered by the transcript layout and the reply-text bodies inside assistant messages, while the older selectors stay in place. Code and prose next to reply fragments are kept together.
- **Grok:** completion waits for answer content, not for the thinking panel, and navigation keeps the current adapter.
- **Meta AI (experimental):** hydrated composers are recognised, completion waits for streaming, for a visible thinking status and for a loaded image, and prose around code blocks is preserved.
- **Gemini:** embedded sign-in and challenge navigation are limited to trusted URLs.

### Workflows, Stop and reply delivery / 流程、停止與回覆傳遞

- Preflight and execution use the same workflow graph, and every Free target is dispatched exactly once.
- Stop is honoured before dispatch, a send stays in the conversation it was submitted from, and a queued follow-up stays visible when you stop it.
- Stopped and timed-out turns finish with their partial text and a label. Failed and skipped steps appear in the process trace. Replies already queued from a stopped or timed-out turn are discarded before a replacement turn starts.
- Each turn has its own final pull and watchdog. Queued replies are read across batches, and replies near the size limit survive native JSON escaping.
- A provider answer that merely begins with "Error:" stays complete in the chat and in the restored context.

### History, replay and export / 歷史、重播與匯出

- Saving writes the full conversation first. To make room, the oldest conversations are removed only after a real quota error, never the one you are opening, and never to store an empty new conversation. Separately, the list keeps at most 30 conversations, as in v1.9.8, so starting a new conversation when 30 are stored removes the oldest one.
- Unreadable stored history is kept as a single backup copy when there is room for it. Without room, it is replaced only by a conversation that holds messages. A conversation you continue after a clock correction counts as recent again.
- Replay is bound to the conversation that recorded the run, never widens a Free run beyond its recorded recipients, accepts multi-line questions, and reports snapshots that are too large to save. Runs recorded by v1.9.8 can still be replayed from the conversation that holds the matching question.
- Snapshots that store prompts keep relayed replies out of them. Markdown export includes the run details of the originating conversation.

### Adapters, diagnostics and security / Adapter、診斷與安全

- Adapter downloads stay on the configured HTTPS endpoint, stop at 64 KiB, and are rejected when they contain unsafe timings, wildcard navigation URLs or selectors made only of delimiters. A changed trusted source revokes adapters cached from the previous one. Overlapping refreshes cannot roll an update back, and a routine refresh never replaces an installed adapter with another one of the same version.
- The engine filters selectors the current WebView cannot parse one by one and keeps the working adapter when nothing usable is left. A live update is delivered once the page is ready.
- Sends and draft fills are bound to the ready document. Title status is accepted only from the current provider document. Provider callback data and local file reads are bounded.
- Broken-adapter reports leave out account details and private URL segments, are validated before the preview opens, and fit the encoded GitHub link.
- An unreadable settings file is preserved as `settings.json.unreadable-N` before it is replaced whenever a backup can be created, also when it only failed to load at start-up, and repairing it never permits an adapter downgrade. The update check verifies the repository and tag before it offers a download.
- Dependency updates patch the vite, cross-spawn, minimatch, semver and cookie advisories.

### Interface / 介面

- Long or sparse tables render within bounds. Escape and keyboard focus stay in the front dialog. The Settings update action recovers when a release check stalls. Failed connections retry and warn when status may be stale.

ChatGPT 登入時載入的 Sentinel 安全檢查留在窗格內，並辨識目前的回覆列與停止按鈕；Claude adapter v6 擷取 transcript 版面與 reply-text 內文；Grok 等到真正的回答內容才判定完成；Meta AI（實驗性）等待串流與已載入的圖片。流程方面：預檢與執行共用同一張圖、Free 每個對象只送一次、停止會在送出前生效、被停止的後續提問仍留在畫面上、逾時與停止的回覆保留部分文字並加上標示、以「Error:」開頭的正常回答會在聊天與還原的上下文中完整保留。歷史方面：先完整儲存，儲存空間不足時才騰出空間，不會移除正要開啟的對話，也不會為了空白新對話犧牲既有內容；對話清單與 v1.9.8 一樣最多 30 則，已有 30 則時開新對話會移除最舊的一則；無法讀取的歷史會保留一份備份；空間不足時，只有含訊息的對話才會取代它。Adapter 更新只走設定的 HTTPS 來源並有大小與範圍限制；診斷報告不含帳號資料與私人網址片段；無法讀取的設定檔在可以建立備份時，會先保留為 `settings.json.unreadable-N`。

Bundled adapters: ChatGPT v9, Claude v6, Gemini v2, Grok v8, experimental Meta v3. ChatGPT, Claude, Gemini, and Grok remain the defaults; exactly four providers are active at a time. Meta AI remains an experimental standby/replacement.

內建 adapter：ChatGPT v9、Claude v6、Gemini v2、Grok v8、實驗性 Meta v3。預設仍為 ChatGPT、Claude、Gemini、Grok，同時恰好啟用四家。Meta AI 維持實驗性備選。

## Measured performance / 實測效能

Measured on the release source with the bundled engine in headless Chromium on Linux (x86-64), next to the v1.9.8 engine on the same machine. Other jobs were running at the time, so the absolute times are indicative and the ratio is the result. Provider response time is outside these measurements.

| Scenario | v1.9.8 | v1.9.9 |
| --- | ---: | ---: |
| One observer pass after the page re-mounts 100 finished replies (median of 9) | 29.9 ms | 1.4 ms |
| One backup poll over a Claude page that re-mounted 200 earlier replies (median of 9) | 168.7 ms | 2.0 ms |

- In both scenarios, neither engine relayed an old reply.
- Control-pane bundle: 538.81 kB JavaScript (160.97 kB gzip) and 45.04 kB CSS (8.47 kB gzip). v1.9.8 shipped 512.53 kB (152.58 kB gzip).

以發布版原始碼在無頭 Chromium（Linux x86-64）實測內建引擎，並與 v1.9.8 引擎在同一台機器上對照；量測時機器另有其他工作，絕對時間僅供參考，重點是比例。頁面重新掛載 100 則已完成回覆後的單次觀察：29.9 ms → 1.4 ms；Claude 頁面重新掛載 200 則舊回覆後的單次備援輪詢：168.7 ms → 2.0 ms。兩個版本都沒有重送舊回覆。控制面板 bundle 為 538.81 kB（gzip 160.97 kB）。

## Verification and limitations / 驗證與限制

Checked on the release source (Linux, x86-64):

- `pnpm verify`: 1,117 frontend tests in 75 files, 22 agent contract tests, type check, ESLint, and the adapter schema and seed checks. `pnpm build` succeeds.
- Rust: 152 unit tests, `cargo fmt --check`, and Clippy with warnings denied. CI repeats Clippy on Windows, macOS and Linux.
- The compiled bridge and engine ran in headless Chromium against simulated pages of all five providers: two to three turns each, image replies, and an unusable adapter update that was refused.
- Claude adapter v6 ran against a regression set of simulated Claude layouts. On the v1.9.9 engine it captured every layout but one: a reply split into several fragments with no transcript root, where it kept only part of the reply. On the v1.9.8 engine (an adapter refresh does not change the installed engine), it captured the transcript layouts this release targets (#154), cut one mixed layout short (several older reply bodies inside a transcript root) and captured nothing from the two layouts without a transcript root.
- A Linux debug build started natively under Xvfb with four providers open. Every page loaded and reported a working bridge and adapter. A script round trip from the app succeeded in the ChatGPT, Claude and Grok panes; in the Gemini pane the app refused it because the page reported itself blocked at that moment. No account was signed in. This check read logs only, so it did not show the layout problem described below.
- After adapter v6 reached `main`, the published v1.9.8 Linux build was started with an empty profile. It downloaded Claude adapter v6 and stored it in its adapter cache.
- The release artifacts were checked before publication: checksums, version metadata, bundled adapter versions, and starts of the Linux AppImage under Xvfb in Ubuntu 24.04, Debian 13 and Ubuntu 25.10 containers and on an Ubuntu 26.04 host (with the preload described below). The runs that opened providers show the stacked provider pages described below, but this was recognized as a defect only after publishing. Details are in [COMPATIBILITY.md](https://github.com/TED-H-com/multi-ai-chat-desktop/blob/main/docs/COMPATIBILITY.md).
- Three independent review rounds and two checks of the last fixes preceded the release. The fixes came with regression tests. Findings that were not fixed, mostly because they match v1.9.8 behaviour or need evidence from signed-in pages, are listed in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156).

Not checked:

- No signed-in provider session was exercised on any platform, and no manual Windows or Apple Silicon smoke test was run. The maintainer waived that gate for this release, as for v1.9.8. [#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132), [#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152) and [#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154) stay open until they are confirmed on real accounts. If a provider pane misbehaves, **Report** in the pane's **⋯** (More provider actions) menu produces a redacted diagnostic you can review before sending. It works only while the page is loaded and not stopped at a security check; otherwise the app says it couldn't prepare the report. In v1.9.9 the page covers that menu in **Real page** view (seen on Linux with #159 applied, and expected on Windows and macOS, where it was not checked by hand), so on Windows and macOS switch to **Text** first. On Linux that does not help, because provider pages cover the app there (see [Linux AppImage](#linux-appimage)). [#160](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/160) fixes the menu for the next release.
- The Windows installer is unsigned, and the macOS build is ad-hoc signed and not notarized, as before.
- The dependency updates in this release closed eight GitHub Dependabot alerts. The GLib advisory GHSA-wrw7-89jp-8q8g stays open: the GTK3/Tauri line requires glib 0.18 and the fix is in 0.20. No separate `pnpm audit` result was recorded for this release.

發布版原始碼已通過：`pnpm verify`（75 個檔案、1,117 項前端測試、22 項 agent 測試、型別檢查、ESLint、adapter schema）、`pnpm build`、152 項 Rust 測試、fmt 與 Clippy；編譯後的橋接與引擎在無頭 Chromium 中對五家 provider 的模擬頁面完成多輪對話。Claude adapter v6 在模擬版面回歸測試中：搭配 v1.9.9 引擎時，只有一種版面（回覆拆成多段且沒有 transcript 根節點）只擷取到部分內容，其餘全部完整；搭配 v1.9.8 引擎時（更新 adapter 不會更換已安裝的引擎），本版鎖定的 transcript 版面（#154）都能擷取，但一種混合版面（transcript 根節點內有多個舊式回覆內文）被截短，兩種沒有 transcript 根節點的版面完全擷取不到。Linux debug 版在 Xvfb 下原生啟動並開啟四家 provider：頁面都已載入，橋接與 adapter 回報正常；app 對 ChatGPT、Claude、Grok 頁面的腳本往返成功，Gemini 頁面當時回報受阻，app 依設計拒絕執行（未登入帳號；這項檢查只讀取記錄，因此沒有發現下方所述的版面問題）。發布前的成品檢查包括校驗碼、版本資訊、內建 adapter 版本，以及 Linux AppImage 在 Xvfb 下的啟動（Ubuntu 24.04、Debian 13 與 Ubuntu 25.10 容器，以及加上預載的 Ubuntu 26.04 主機）；其中開啟 provider 的執行已出現頁面堆疊，但直到發布後才被認定為缺陷。發布前另經三輪獨立審查與兩次針對最後修正的複查，修正都附有回歸測試；沒有修正的項目（多半是與 v1.9.8 相同的行為，或需要已登入實站的證據）列在 [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156)。

**未驗證：**任何平台都沒有以已登入的帳號實測，也沒有做 Windows 或 Apple Silicon 的人工測試；維護者比照 v1.9.8 豁免了這道關卡，#132、#152、#154 在實際帳號確認前維持開啟。若 provider 窗格運作異常，可在窗格的 **⋯**（更多 provider 操作）選單選 **回報**，產生可先檢視再送出的去識別化診斷。這項功能只在頁面已載入、且沒有停在安全檢查時可用，否則 app 會顯示無法準備回報。v1.9.9 在 **真實頁面** 檢視時頁面會蓋住這個選單（在套用 #159 的 Linux 版上觀察到；Windows 與 macOS 預期相同，但沒有人工確認），Windows 與 macOS 上請先切換到 **文字**；Linux 上 provider 頁面會蓋住整個 app，切換也沒有幫助。選單的修正（[#160](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/160)）會在下一版發布。Windows 安裝檔未簽章，macOS 為 ad-hoc 簽章、未公證。本版的相依套件更新關閉了八則 GitHub Dependabot 警示；GLib 公告 GHSA-wrw7-89jp-8q8g 仍未解決（GTK3／Tauri 需要 glib 0.18，修正在 0.20）。本版沒有另外記錄 `pnpm audit` 的結果。

## Linux AppImage

- **Known problem, found after publishing:** open provider pages are stacked across the app window at full width and cover most of the control pane, so the app cannot be used normally. v1.9.8 has the same problem. Windows and macOS are not affected. The fix is in [#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159) and ships in the next release.
- The AppImage is built on Ubuntu 24.04, like v1.9.8. Its bundled libraries need glibc 2.38 or newer, for example Ubuntu 24.04 or Debian 13. Debian 12 cannot start it. The release workflow now pins the build image, because `ubuntu-latest` moved to 26.04, and a bundle built there would need a newer glibc than Ubuntu 24.04 has.
- On Ubuntu 26.04 (Mesa 26.0, libwayland 1.24), started as documented, the app closed before a window appeared; with `WEBKIT_DISABLE_DMABUF_RENDERER=1` set, it showed an empty window instead. This was seen under Xvfb; there is no report from a desktop session yet. The AppImage carries an older `libwayland-client` than the system's Mesa needs. v1.9.8 bundles the same library. Until the packaging changes, start the app with the system library in front:

  ```sh
  LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
  ```

  Fedora keeps the library in `/usr/lib64` and Arch in `/usr/lib`; `ldconfig -p | grep libwayland-client` shows the path on your system. The preload fixes only the start: provider pages still cover the app (see the first item). This is tracked in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156).

- **已知問題（發布後才發現）：**開啟的 provider 頁面會以整個視窗寬度堆疊在 app 視窗上，蓋住大部分控制面板，因此無法正常使用。v1.9.8 也有同樣的問題；Windows 與 macOS 不受影響。修正在 [#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159)，會在下一版發布。
- 與 v1.9.8 相同，在 Ubuntu 24.04 上建置，內附的函式庫需要 glibc 2.38 或更新版本（例如 Ubuntu 24.04、Debian 13）；Debian 12 無法啟動。
- 在 Ubuntu 26.04（Mesa 26.0）上，照說明啟動時 app 在視窗出現前就關閉；設定 `WEBKIT_DISABLE_DMABUF_RENDERER=1` 時則只顯示空白視窗（在 Xvfb 下觀察到，尚無桌面環境的回報）。原因是 AppImage 內附的 `libwayland-client` 比系統 Mesa 需要的版本舊；v1.9.8 內附同一個函式庫。在封裝方式調整之前，請用 `LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage` 啟動（Fedora 的路徑是 `/usr/lib64`，Arch 是 `/usr/lib`）。預載只解決啟動問題，provider 頁面仍會蓋住 app（見第一項）。

## Upgrade and rollback / 升級與回復

- Install over v1.9.8. The app keeps using the same data folder, so settings, provider sign-ins and saved conversations should stay in place. Across an upgrade, only the settings file was checked (on Linux). Sign-ins and saved conversations were not tested across an upgrade.
- v1.9.9 does not read adapter files cached by v1.9.8, because those files do not record which source they came from. It uses its bundled adapters, which are at least as new as anything published at release time, and caches an adapter again only when a refresh finds a newer version, or when adapters are downloaded from a source you newly select in Settings.
- If you go back to v1.9.8, you also go back to its engine, bridge and host, so those v1.9.9 fixes no longer apply. v1.9.8 can still download Claude adapter v6 through its own adapter refresh, as checked on Linux; with it, the v1.9.8 engine captured the simulated transcript layouts that #154 targets.
- v1.9.8 remains available on the [releases page](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8) if you need to go back.

直接覆蓋安裝即可。app 沿用同一個資料目錄，設定、各 provider 的登入狀態與已儲存的對話應會留著；升級前後只實際檢查過設定檔（Linux），登入狀態與已儲存的對話沒有做升級測試。v1.9.9 不讀取 v1.9.8 快取的 adapter 檔（因為沒有記錄來源），改用內建 adapter（至少與發布當時公開的版本一樣新），之後只有在更新找到較新的版本、或在設定中改選來源並從新來源下載 adapter 時，才會再寫入快取。退回 v1.9.8 時，引擎、橋接與主機程式也會回到 v1.9.8，這些 v1.9.9 的修正都不再生效；v1.9.8 仍可經由自己的 adapter 更新下載 Claude adapter v6（已在 Linux 確認），搭配 v6 時，v1.9.8 引擎在模擬測試中能擷取 #154 所指的 transcript 版面。需要時可從 [v1.9.8 發布頁](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)取回前一版。
