# Multi-AI Chat Desktop

[English](./README.md) · **繁體中文** · [日本語](./README.ja.md) · [Deutsch](./README.de.md)

只問一次，讓四個已登入的 AI 網頁 session 互相回答、審查、質疑，再一起收斂結果。**ChatGPT、Claude、Gemini、Grok 仍是預設陣容；Meta AI 是 Settings 裡實驗性的第五家備用選項。** Multi-AI Chat Desktop 是以 Tauri 2 打造的多 AI workflow 中樞，不只是把四個聊天視窗並排。

[**前往官方網站 →**](https://ted-h-com.github.io/multi-ai-chat-desktop/?lang=zh-TW) · [下載 v1.9.9](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) · [所有版本](https://github.com/TED-H-com/multi-ai-chat-desktop/releases) · MIT · 不需 API Key · 無分析追蹤

> 本 app 會自動操作你原本就在使用的 provider 網頁。第三方介面改版可能暫時使 adapter 失效，自動化使用也可能受各服務條款約束。請只使用你有權使用的帳號與內容；本 app 不會繞過登入、訂閱、年齡、用量或安全驗證。

> **專案狀態：** 六個預設、底層五種 workflow mode、snapshot／replay，以及可選的 AI-Sister 紀念版仍維持 feature-frozen。本次更新修復 ChatGPT 與 Claude 的回覆擷取，改善停止與逾時處理，保護本機對話紀錄，也限制了 adapter 的更新來源與範圍。

## 先安裝

請從 [**v1.9.9 下載頁**](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) 取得目前的穩定版。

| 平台 | 下載檔 | 第一次啟動須知 |
|---|---|---|
| **Windows 10/11 x64** | `x64-setup.exe` 或 portable `.zip` | 產物尚未簽章，SmartScreen 可能警告。系統通常已有 WebView2；缺少時安裝程式可下載。 |
| **macOS Apple Silicon** | `aarch64.dmg` | 已做 ad-hoc 簽章，但未經 Apple notarize。目前沒有 Intel 版；第一次啟動請依下方步驟操作。 |
| **Linux x86_64** | `.AppImage` | 先執行 `chmod +x Multi-AI*.AppImage`。需要 Ubuntu 24.04／Debian 13 或更新版本（AppImage 在 Ubuntu 24.04 上建置）。在 Ubuntu 26.04 等較新的發行版上若視窗一片空白，請在啟動指令前加上 `LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0`。 |

第一次使用時，請逐一打開 provider pane，直接在 provider 的真實頁面登入。憑證與 cookie 只留在該 provider 的獨立本機 WebView profile；Multi-AI Chat Desktop 不會向你索取密碼。在 macOS 上，各 provider 窗格目前共用 app 自己的單一本機 WebKit 資料儲存區（與 Safari 及其他瀏覽器分開）；每家 provider 各自的 profile 目錄適用於 Windows 與 Linux。

使用實驗性的 Meta AI 時，請在 **Meta 窗格內** 完成訪客、Email／手機或 Facebook／Instagram 登入。在別的瀏覽器登入無法回到 app 的隔離 profile。

### macOS 第一次啟動

1. 移除任何舊的 `v1.0.0`，打開目前的 DMG，把 app 拖到「**應用程式**」。
2. 先嘗試開啟一次。
3. 約一小時內打開「**系統設定 → 隱私權與安全性**」，捲到「安全性」，選擇「**仍要打開**」並確認。

Ad-hoc 簽章可保護 bundle 完整性，也避免 `v1.0.0` 曾出現的錯誤「app 已損毀」訊息；只有 Apple Developer ID 簽章加 notarization 才能完全移除這個例外。受管理的 Mac 可能不允許使用者放行。

Windows portable 版不顯示 app 內更新控制，請自行到 [GitHub Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest) 更新。安裝版可以檢查新版本並打開下載頁，但 app 不會自行下載或安裝更新。

## v1.9.9 更新重點

- **擷取 ChatGPT 與 Claude 的回覆** 引擎能辨識兩家目前的回覆版面，Claude adapter v6 也能擷取 transcript 版面的回答。ChatGPT 的 Sentinel 登入驗證可在原窗格完成。
- **保留部分回覆** 按下 Stop 或該輪回覆逾時後，對話紀錄會保留已收到的文字並加上標示。稍後才收到的回覆不會混入下一輪。
- **保護本機對話紀錄** App 會先儲存整段對話，再視需要騰出空間。空間足夠時會備份無法讀取的歷史紀錄，無法讀取的設定檔也會在替換前先備份。
- **限制 adapter 更新** 只從設定的 HTTPS 來源下載，大小上限為 64 KiB，更新不能擴大導覽範圍。變更來源後，舊來源的快取 adapter 就會失效。
- **縮短本機掃描時間** 頁面重新掛載 100 則已完成的回覆後，單次觀察耗時從前一版的 29.9 毫秒降至 1.4 毫秒。Claude 重新掛載 200 則舊回覆後，單次備援輪詢耗時從 168.7 毫秒降至 2.0 毫秒。數據為各版在 Chromium 量測九次的中位數，只計算本機網頁處理時間。

請更新桌面 app 才能取得引擎、橋接與主機端的修正。已安裝的 v1.9.x 也會透過例行的 adapter 更新取得 Claude adapter v6。v1.9.9 在任何平台都沒有使用已登入的 provider 帳號實測，也沒有在 Windows 或 Apple Silicon 上進行人工測試。

[v1.9.9 發布說明](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)

## v1.9.8 更新重點

- **保留 ChatGPT 的有效回答** 找不到對應的使用者訊息節點時，不再把已擷取的有效回答改成送出確認錯誤。舊回答與提示詞回音仍不會被接受。
- **擷取 Claude 回答內文** Claude adapter v5 支援 CDS 回答版面，並保留舊版 selector。已登入實站的相容性仍待重測。
- **保護下一輪回覆** 舊回合或重載前頁面的延遲確認與回呼，不再誤清除或中止下一輪回答。
- **隱私與依賴維護** 遮罩診斷中的 API key 欄位、更新有漏洞的依賴，並讓更新檢查使用目前的 repository。

請更新桌面 app 才能取得引擎與橋接修補；只重新整理 adapter 不夠。Windows 與 Apple Silicon 的啟動／登入實測仍待完成。

[v1.9.8 發布說明](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)

## v1.9.6 更新重點

- **ChatGPT 的 Chat/Work 版面。** 部分 ChatGPT 帳號現在會看到較新的頁面版面，沒有 app 以往用來跟隨對話的標記。App 現在從你的訊息氣泡確認送出，只讀取最終回答，並等到回答的動作列出現才結束。你自己訊息上的控制項，一律不算完成的回答。
- **未登入的 Grok 顯示 Sign in。** 匿名的 grok.com 把 Sign in／Sign up 顯示成連結，而且送出按鈕還在，所以窗格以前會顯示 Ready。現在不論在首頁，或是送出之後的 Grok 註冊付費牆，都顯示 Sign in。
- **ChatGPT 較新的輸入框。** ChatGPT 的 ProseMirror 輸入框會被認得，用於輸入與 Ready。
- **頁面被換掉時步驟會失敗。** 正在等某家 provider 的步驟，若該頁在這一步中途被換掉，現在會失敗，而不是靜默等到逾時。偵測依據是新的 bootId。提示不會再送到換上的頁面，因為若原本那次送出已經落地，再送一次可能會送出兩遍。
- **輸入框填入會被量測。** 附帶的 `STATUS_REPORT` 欄位 `fill`、`fillChars`、`fillMs` 只帶字數。提示文字不會進入 payload，也不會進入事件日誌。
- **ChatGPT 回覆會回到 app。** 當 ChatGPT 用折疊的 turn 取代你的訊息時，擷取所釘住的錨點會離開頁面。擷取現在會保留已採用的錨點、忽略已脫離的錨點，並在觀察到生成之後讀取沒有錨點的回覆。畫面上已經完成的回覆，不再等到步驟逾時。
- **Meta 送出與接收已確認。** 一次 Windows 上的 v1.9.3 執行，透過 Meta AI 完成了兩次道理辯證發言。停止、新對話重置與 profile 持久化仍未驗證。
- **Meta 登入會被認得。** 可見、可編輯的輸入框會標成已登入，即使頁面上還留著登入按鈕或 inert 欄位。
- **Meta 登入留在窗格內。** Facebook／Instagram 登入在 app 內完成。在別的瀏覽器登入無法回到隔離的 Meta profile。
- **Grok Heavy 恢復生成的計時器。** 若 Grok 恢復 stop 控制並繼續生成、但中間答案文字沒變，會取消過期的靜默計時器，再等生成真正結束。
- **可選的 Meta AI 備用。** 五家可選、同時只啟用四家。原本四家仍是預設；Settings 可替換其中一家。Profile 會保留，角色與 targets 會修到目前陣容。
- **Portrait 與診斷。** Meta AI 有獨立 portrait。Event log 與 debug bundle 會標成 Meta AI，不儲存 prompt 或回覆。

完整內容請見[發布說明](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.6)。

## 桌面版還是瀏覽器外掛？

| | **Desktop（本 repo）** | [**瀏覽器外掛**](https://ted-h-com.github.io/multi-ai-chat/?lang=zh-TW) |
|---|---|---|
| 最適合 | 完整引導 workflow、聚焦真實 provider、local session、snapshot／replay 與本機文字檔 | 在 Chrome 與既有 provider 分頁中輕量使用 |
| 執行方式 | Tauri app，每家 provider 各有一份獨立本機 profile（macOS 為 app 內共用的單一資料儲存區） | Chrome Side Panel 加一般瀏覽器分頁 |
| 安裝 | Windows、Apple Silicon macOS 或 Linux release | [Chrome 線上應用程式商店](https://chromewebstore.google.com/detail/multi-ai-chat/nomhpmmhkmolkmpkjfeainjoifkipdah)，審核通過的更新會自動安裝 |
| 共同核心 | 不需 API Key、使用真實登入頁面、多 provider 協作 | 不需 API Key、使用真實登入頁面、多 provider 協作 |

想要獨立工作區與完整本機 workflow 工具時選桌面版；希望所有操作都留在 Chrome 裡時選外掛版。

## 桌面版包含什麼

- **一個問題，協調多份回答。** 可讓勾選的 provider 平行作答，也能用結構化 workflow 在指定角色間接力。
- **可靠的背景自動化。** Provider pane 沒有 focus 時仍能運作；連續送出被拒會重試一次，永久失敗則明確顯示。
- **以對話為主的工作區。** Transcript 可放大到整個視窗，provider chip 讓真實頁面與目前閱讀位置都容易辨識。
- **六個預設、五種穩定模式。** 自由分送、四方辯證、多方諮詢、Coding、道理辯證，以及建立在凍結 runtime 上的額外腦力激盪預設。
- **可自訂角色。** 四角色預設會讓 ChatGPT、Claude、Gemini、Grok 各擔任一次；依序執行的角色可重複使用同一家，同時執行的角色必須分開。
- **可選的 Meta AI 備用。** Settings 可替換恰好一家預設 provider。Profile 會保留；角色與 targets 會修到目前啟用的四家。
- **本機 session 延續。** 可開始乾淨對話，或打開最多 30 份只存在本機的 transcript。恢復後的追問只會取得同一 session 的有限上下文。
- **可讀且忠實的輸出。** 安全的 semantic Markdown 支援標題、巢狀清單、連結、引用、fenced code 與可橫向捲動表格，並保留數學式原始內容；ChatGPT 只產生圖片時也能正常完成。
- **可重現工作。** 可選的 snapshot 與固定隱私分級、replay、checkpoint、Markdown 匯出、provider 診斷，以及 2,000 筆去重的記憶體 log 都會保留。
- **介面與回覆語言分離。** UI 支援 English、繁體中文、日本語、Deutsch。自動回覆語言會優先採用明確指示，其次是本題與對話語言，最後才用 UI 語言備援。
- **AI-Sister 紀念版。** 可選的角色主題（四位預設角色加上 Meta AI 肖像）只裝飾 app 自己的介面，絕不重新 styling 第三方 provider 頁面。
- **Agent-ready 原始碼啟動。** 明確呼叫的 Codex 與 Claude Code repo Skills 可以檢查環境並開啟本機 source app，不需先 build 安裝檔。

## Workflows

| 預設 | 流程 | 適合用途 |
|---|---|---|
| **自由分送** | 勾選的 AI 平行回答 | 快速比較與畫圖 prompt |
| **四方辯證** | 正方 → 反方 → 判官 → 綜合 | 檢驗決策或論點 |
| **多方諮詢** | 兩份獨立回答 → 審查 → 最終答案 | 研究與第二意見 |
| **Coding** | 規格 → Reviews → v1 → Tests → v2 → 驗收 → 最終版 | 結構化軟體規劃與 review |
| **道理辯證** | 5 輪 × 4 席 = 20 次發言 | 對困難問題進行緩慢、對抗式收斂 |
| **腦力激盪** | 12 輪 × 4 個輪換席位 = 48 次發言，分五個階段 | 帶完整前文的發想、平衡提案組合與具體實驗 |

結構化 workflow 會先檢查所有必要角色。如果 provider 不可用，app 會指出是哪一家，讓你開啟／登入、重新指派角色或改選其他模式，不會偷偷替換 provider。一般結構化 workflow 遇到持續錯誤會停止；腦力激盪則暫停，等待你明確選擇重試、略過或取消。

腦力激盪刻意設計成最重的預設：請讓四個啟用中的 provider session 都保持登入，並預留約 **45 到 90 分鐘**。48 次發言的恢復路徑已有自動測試；v1.9.6 沒有新增真實帳號的 ChatGPT↔Grok 慢速接力檢查。

Workflow 完成後，可從底部 composer 繼續同一個 app conversation；要乾淨的 session context 時請選「**新增對話**」。

## 隱私與安全

- 不需 API Key，沒有 Multi-AI Chat 帳號、telemetry、analytics 或對話 backend。
- Prompt 直接送到你選取的 provider 頁面；provider 仍會依各自政策接收與處理內容。
- 各 provider 的 cookie 與 browser profile 保存在本機 app data，絕不複製進 snapshot 或診斷資料。
- 遠端 provider webview 一律視為不受信任，取得的 **Tauri 權限為零**；只有 bundled 本機 control pane 能呼叫 app command。
- 可選 adapter update 只是 JSON data，會經過 schema 驗證，也無法擴大 app 內建的 provider／login／SSO URL 範圍。
- Snapshot 必須選擇啟用且只存本機，保留既有的 `metadata-only`、`hashes`、`prompt-text`、`full-local` 四種隱私層級；沒有自動上傳完整對話或分享 channel。
- Debug bundle、Markdown 匯出與 share／publish 都只會在使用者明確操作後執行。Adapter 診斷會排除頁面文字、輸入值、cookie、storage、URL query 與 fragment。

安全漏洞請依 [SECURITY.md](./SECURITY.md) 私下回報；不要在公開 Issue 放入 cookie、token、帳號資料、對話、provider HTML 或本機 profile。Provider 自動化 regression 可在檢查 app 內診斷 preview 後使用 **Adapter broken** issue form。

## 已知限制與驗證狀態

- Provider 網站可能隨時改版。DOM 或登入流程變動時，自動輸入、送出或完成偵測可能暫時失效，直到 adapter 更新為止。
- Provider 帳號、訂閱、用量、區域限制、條款與安全驗證仍然適用；app 不會自動解題或繞過。Claude 必須登入帳號；Gemini 遇到 Google `/sorry` block 時可能需要系統瀏覽器指引；Grok challenge 必須在其 pane 內人工完成。
- **Windows x64** 有已驗證的 packaged launch 證據，但未簽章產物可能觸發 SmartScreen。
- **macOS Apple Silicon** 僅部分驗證。DMG 為 ad-hoc 簽章且未 notarize；較早的實機回報能開啟 app 並登入 ChatGPT、Claude、Gemini，但 Grok 卡在 Cloudflare。現行 Grok 恢復流程仍需 Apple Silicon live retest；沒有 Intel 產物。
- **Linux x86_64** 目前只有 CI packaging 驗證，沒有 maintainer 的新實機啟動報告。
- v1.9.6 的變更只有自動測試覆蓋，尚未實機重測。沒有可用的 Chat/Work 帳號，也沒有實機錄到已登入的 Grok 頁面，所以下一次實機檢查是 Chat/Work 帳號自動送出一則提示，以及已登入的 Grok 窗格維持 Ready。已安裝的 app 自 2026-09-30 起，會透過 adapter 更新（啟動時，以及每六小時）取得 Grok 與 ChatGPT 的 adapter 更新，但 ChatGPT Chat/Work 的 engine 變更需要 v1.9.6。provider 的 engine 若靜默或卡住、而頁面始終沒有被換掉，這一步仍會等到 10 分鐘不活動窗口和 60 分鐘絕對上限。Meta 維持 `inputStrategy: "default"`。Meta 的停止、新對話重置與 profile 持久化仍未驗證，Grok Heavy 也沒有執行。先前的 Windows packaged launch 證據、較早的 Apple Silicon ChatGPT／Claude／Gemini 登入回報（Grok 卡在 Cloudflare），以及 Linux 僅 CI packaging，仍是目前紀錄。v1.9.6 沒有新的 Windows、macOS 或 Linux 啟動檢查。
- Meta AI 的訪客、Email／手機或 Facebook／Instagram 登入必須在 Meta 窗格內完成。在別的瀏覽器登入無法回到 app。
- Snapshot／replay／checkpoint 只維護既有相容性。除了實驗性的 Meta AI 備用選項外，本功能凍結版本不規劃 marketplace、graph editor、更多 provider 擴充、新 persistence schema、內嵌 terminal agent、telemetry、Developer ID／notarization 計畫或 self-updater。

證據詳見[相容性矩陣](./docs/COMPATIBILITY.md)。CI 與自動測試不會被包裝成「已用真實 provider 帳號或實機桌面驗證」。

## 用 Codex 或 Claude Code 從原始碼啟動

開啟或 clone 本 repo 不會自動執行任何程式。從原始碼啟動會執行你信任的 checkout、JavaScript dependency lifecycle scripts，以及 Rust build scripts／procedural macros，因此請先 review repo。

Repo 內含兩個必須明確呼叫的本機 Skills：

- Codex：[`.agents/skills/launch-multi-ai-chat/SKILL.md`](./.agents/skills/launch-multi-ai-chat/SKILL.md)：在本機 Codex app、CLI 或 IDE task 輸入 `$launch-multi-ai-chat`。
- Claude Code：[`.claude/skills/launch-multi-ai-chat/SKILL.md`](./.claude/skills/launch-multi-ai-chat/SKILL.md)：在具有本機圖形 session 的 Claude Code 輸入 `/launch-multi-ai-chat`。

Skills 只能安裝 locked 專案依賴、build generated code 並啟動 `tauri dev`；不會安裝／移除 host toolchain 或 global package、不改 `PATH` 或安全設定、不 build release installer、不讀 provider 憑證、不 upload receipt，也不自動 rollback host。Remote／cloud agent 無法在你的電腦顯示 GUI；本專案刻意不提供 Docker lane。

共同前提為 **Node.js ^22.13.0 || >=24.0.0**、pnpm／Corepack、stable Rust，以及 [Tauri 2 各平台 prerequisites](https://v2.tauri.app/start/prerequisites/)。第一次 Rust build 可能需要數分鐘。版本化合約位於 [`agent-release.json`](./agent-release.json) 與 [`docs/AGENT-READY-SOURCE-RELEASE.md`](./docs/AGENT-READY-SOURCE-RELEASE.md)。

## 開發

Control pane 架構分為三個主要模組。詳細規格、參數型別與開發範例請見 [API 參考文件](./docs/API_REFERENCE.md)；文件中的範例皆假設模組直接位於 `src/` 之下。

### 1. Host API (`src/host`)
`host` 模組提供安全、具型別的代理層，連接 React 前端與 Tauri 後端，也是**唯一**獲准呼叫 `invoke` 與 `listen` 的模組。
- 控制 webview 生命週期（建立、銷毀、顯示、隱藏、停駐）。
- 直接向 provider 分派底層指令（例如 `host.provider.send`、`host.provider.fill`、`host.provider.newSession`）。
- 透過 Tauri 讀取本機 `settings.json` 設定。

### 2. Automation Bridge (`src/bridge`)
`bridge` 模組管理內部訊息匯流排，以及與隔離 provider webview 之間的非同步通訊。
- 接收原生 `document.title` 事件（輕量的 `STATUS_REPORT` 提示）。
- 執行輪詢拉取機制（`startBridgePull`），透過回呼取得權威負載（`RESPONSE_CHUNK` 與 `RESPONSE_DONE`）。
- 安全分發內部 React 狀態更新，並剝除內嵌的回覆語言策略以避免汙染後續 prompt。

### 3. Workflow Engine (`src/workflow`)
`workflow` 模組透過 `runWorkflow` 與底層的圖形執行器協調所有跨 provider 互動。
- 嚴格執行依序或平行的相依流程（自由分送、四方辯證、多方諮詢、Coding、道理辯證、腦力激盪）。
- 支援在自動回合之間插入可選的人工確認 checkpoint（`FILL_DRAFT`）。
- 為重播（Replay）記錄 `ExecutionSnapshot`；僅在開啟可選的持久化設定時，才將遮蔽後的 snapshot 寫入磁碟。

```sh
corepack enable # 只有尚未提供 pnpm 時才需要
pnpm install --frozen-lockfile
pnpm verify
pnpm tauri dev
```

常用 lifecycle check：

```sh
node scripts/agent/doctor.mjs --json
node scripts/agent/launch.mjs --dry-run --json
node scripts/agent/launch.mjs --wait --timeout-ms 600000 --json
node scripts/agent/status.mjs --json --lines 80
node scripts/agent/stop.mjs --json
```

只有目前 run 通過 identity 驗證的 `[MAC_AGENT] READY control-pane` marker 才代表 source app ready。Runtime state 與 before／after audit receipt 只留在 gitignored `.agent-runtime/`，不會自動上傳。`pnpm tauri build` 會建立目前平台的 package。

變更 behavior 前請先閱讀[規格](./docs/SPEC.md)、[架構](./docs/ARCHITECTURE.md)、[發布指南](./docs/RELEASE.md)、[source-launch 合約](./docs/AGENT-READY-SOURCE-RELEASE.md)與[貢獻指南](./CONTRIBUTING.md)。Adapter 變更必須維持 schema 與 URL boundary。

## 專案與致謝

Multi-AI Chat Desktop 是由 **Ted Huang／TED-H**（[TED@TED-H.com](mailto:TED@TED-H.com)、[ted-h.com](https://ted-h.com)）建立、[AI-Sister.com](https://ai-sister.com) 贊助的 MIT 開源軟體。紀念版 artwork 以專案特定授權收錄，不另外適用 MIT 軟體授權；詳見 [artwork notice](./src/assets/themes/ai-sister/NOTICE.md)。

貢獻者致謝：

- [Rumi-3653](https://github.com/Rumi-3653) 在 [#78](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/78) 貢獻 ChatGPT v7 logged-out detector 修正。
- [George Ku（`@ufgeorge`）](https://github.com/ufgeorge) 在 [#80](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/80) 回報 provider 用量造成腦力激盪中斷，促成 v1.8.6 恢復流程。
- [Dave Tseng（`@DaveTseng2019`）](https://github.com/DaveTseng2019) 貢獻 `v1.3.1` overlay 可靠性修正；在 [#10](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/10)、[#11](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/11)、[#12](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/12) 提供詳細重現與原始方案；在 [#14](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/14) 補上 serializer regression tests；透過 [#39](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/39)、[#40](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/40) 改善 Grok challenge 與 focus stage；並在 [#51](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/51) 貢獻全寬 transcript 與隨捲動更新的 provider focus。
- [CE Lin（`@ChingEnLin`）](https://github.com/ChingEnLin) 在 [#41](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/41) 提供 provider status 回報，並透過 [#42](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/42) 貢獻 ChatGPT、Gemini 與 Grok adapter 修正。
- 提供可重現回報與 sanitized debug log 的 Windows、macOS 使用者，直接改善了第一次啟動封裝、provider 自動化、session 延續與 release 驗證。

歡迎在凍結的維護範圍內提出 Issue 或 PR。可重現的非安全 bug 與維護問題請使用 [GitHub Issues](https://github.com/TED-H-com/multi-ai-chat-desktop/issues)。
