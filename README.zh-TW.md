# Multi-AI Chat Desktop

[English](./README.md) · **繁體中文** · [日本語](./README.ja.md) · [Deutsch](./README.de.md)

只要提問一次，四家各自以你本人帳號登入的 AI 服務就會分工回答、互相審查、提出質疑，並琢磨彼此的成果。**預設陣容為 ChatGPT、Claude、Gemini 與 Grok；Meta AI 則是實驗性的第五個選項，可從「設定」替換啟用。** Multi-AI Chat Desktop 是以 Tauri 2 打造的工作流程應用程式，而不只是將四個聊天視窗並排擺放。

[**前往官方網站 →**](https://ted-h-com.github.io/multi-ai-chat-desktop/?lang=zh-TW) · [下載 v1.9.9](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) · [所有版本](https://github.com/TED-H-com/multi-ai-chat-desktop/releases) · MIT · 免 API 金鑰 · 無分析追蹤

> 本應用程式會自動操作你平時使用的供應商網頁。當供應商更改網頁時，自動化功能可能會暫時失效，直到 adapter 更新或新版本應用程式發布為止；此外，自動化操作可能受各家供應商的使用條款規範。請僅使用你有權使用的帳號與內容。本應用程式絕不會繞過登入、訂閱、年齡、速率限制或安全驗證。

> **專案狀態：** 功能範圍已凍結，包含六組預設方案、五種工作流程模式、快照與重播工具，以及選用的「AI-Sister 紀念版」主題。v1.9.9 更新了針對目前 ChatGPT 與 Claude 頁面的回覆擷取功能（已在模擬頁面上測試，尚未於已登入帳號實測）、修正了「停止」與逾時處理、保護已儲存的歷史紀錄，並強化了 adapter 更新限制。**在 Linux 上，v1.9.9 的供應商頁面會覆蓋在應用程式視窗上方；請參閱 [Linux](#linux)。**

## 安裝

請從 [**v1.9.9 發布頁面**](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)下載目前版本。

| 平台 | 檔案 | 說明 |
|---|---|---|
| **Windows 10/11 x64** | `Multi-AI.Chat.Desktop_1.9.9_x64-setup.exe`（安裝版）或 `Multi-AI-Chat-Desktop-1.9.9-windows-portable.zip` | 檔案未經程式碼簽章，因此 SmartScreen 可能會顯示警告。若系統缺少 WebView2，安裝程式會自動下載。免安裝 ZIP 版需要系統已安裝 WebView2；請完整解壓縮，並將 `PORTABLE` 檔案保留在主程式旁邊。 |
| **macOS Apple Silicon** | `Multi-AI.Chat.Desktop_1.9.9_aarch64.dmg` | 已做臨時簽章，未經 Apple 公證。沒有 Intel 版本。請參閱 [macOS](#macos)。 |
| **Linux x86_64** | `Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage` | 需要 Ubuntu 24.04、Debian 13 或更新版本（glibc 2.38 以上）；Debian 12 與 Ubuntu 22.04 版本過舊。請參閱 [Linux](#linux)。 |

請先將各個供應商窗格開啟一次，並直接在該供應商自己的頁面上登入。Multi-AI Chat Desktop 絕不會詢問你的密碼。若要使用實驗性的 Meta AI，請在 Meta 窗格內以 Meta 提供的任一方式完成登入；在其他瀏覽器中的登入狀態不會帶入本應用程式。

### macOS

1. 移除任何舊的 `v1.0.0` 版本。開啟 DMG 檔，將應用程式拖曳至「**應用程式**」。
2. 先嘗試開啟應用程式一次，此時 macOS 會予以阻擋。
3. 在大約一小時內開啟「**系統設定 → 隱私權與安全性**」，向下捲動至「**安全性**」，點選「**強制打開**」並確認。

臨時簽章能讓 macOS 檢查應用程式是否遭到竄改，避免出現 `v1.0.0` 曾發生的「應用程式已損毀」誤報訊息。唯有具備 Developer ID 簽章加上 Apple 公證，才能省去這個步驟。受企業或機構管理的 Mac 可能不允許放行。

### Linux

1. 將檔案設為可執行並啟動：

   ```sh
   chmod +x Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ```

2. 若應用程式啟動後立刻關閉，或視窗維持一片空白（曾在 Ubuntu 26.04 出現），請先載入系統自帶的 Wayland 用戶端函式庫再啟動（即使你的桌面環境並未使用 Wayland 也一樣適用）。這是因為 AppImage 內附的該函式庫版本較舊，無法滿足新版 Mesa 顯示驅動程式的需求。

   ```sh
   LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage
   ```

   上方路徑適用於 Ubuntu 與 Debian。Fedora 請改用 `/usr/lib64/libwayland-client.so.0`，Arch 則為 `/usr/lib/libwayland-client.so.0`；你也可以執行 `ldconfig -p | grep libwayland-client` 查看系統上的實際路徑。

**v1.9.9 與 v1.9.8 的已知問題：** 供應商頁面不會固定在各自的窗格內，而是每個頁面都以橫條狀占滿整個視窗寬度，合起來會蓋住包含訊息輸入框在內的大半個應用程式畫面，因此一旦開啟任何供應商，在 Linux 上就無法正常使用。修正已合併至 [#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159)，將於下一個版本發布。Windows 與 macOS 不受影響。

### 更新

- **應用程式採手動更新。** 安裝版可從「**設定 → 檢查更新**」向 GitHub 查詢新版本並開啟下載頁。Windows 免安裝版會隱藏此檢查功能，請直接前往 [GitHub Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest) 取得新版本。應用程式絕不會自行下載或安裝新版本。
- **Adapter 採自動更新。** Adapter 是小型 JSON 檔案，用來告訴應用程式如何操作各家供應商的頁面。應用程式會在啟動時以及每六小時檢查是否有較新版本；請參閱[隱私與安全](#隱私與安全)。
- 在舊版上直接安裝新版，應會保留你的設定、登入狀態與已儲存的對話，因為這些資料都儲存在你的使用者設定檔資料夾中，而非主程式旁邊。v1.9.9 的升級只在 Linux 上確認過設定檔；若供應商要求重新登入，請在該供應商的窗格內登入。

## v1.9.9 更新重點

- **讀取目前 ChatGPT 與 Claude 頁面的回覆。** 應用程式現在可讀取 ChatGPT 目前頁面版面上的回覆，Claude adapter v6 也可讀取 Claude 的對話紀錄版面。ChatGPT 登入期間的額外安全驗證現在會留在窗格內。這些變更已以模擬頁面與自動化測試驗證，尚未於已登入帳號實測。
- **保留部分回覆。** 按下「停止」或發生逾時後，對話紀錄會保留已收到的部分回覆並加以標示。該輪仍在佇列中的回覆會在下一輪開始前清除。
- **保護已儲存的歷史紀錄。** 當應用程式的本機儲存空間已滿時，會先移除最舊的已儲存對話。你正在使用的對話絕不會被移除；若空間仍然不足，最新的變更將不會儲存，且應用程式會提示你將該對話匯出。遇到無法讀取的已儲存歷史紀錄時，只要空間足夠就會先複製備份；無法讀取的設定檔在被替換前，通常會先保留為 `settings.json.unreadable-1`。
- **更嚴格的 adapter 更新機制。** Adapter 更新只會從「設定」中指定的 HTTPS 來源下載，每個檔案大小上限為 64 KiB，且無法讓供應商頁面開啟應用程式原本未允許的網站。切換至其他來源時，會捨棄從舊來源快取的 adapter。
- **長篇對話處理更快。** 當供應商頁面一次重繪大量先前的回覆時，應用程式檢查新回覆的速度大幅提升：重繪 100 則回覆後比 v1.9.8 快約 20 倍；在重繪 200 則回覆的 Claude 頁面上則快約 80 倍（於同一台高負載機器上以無頭模式 Chromium 測試，九次執行的中位數分別為 29.9 → 1.4 毫秒與 168.7 → 2.0 毫秒）。此數據不含供應商的回應時間。

請安裝 v1.9.9 以取得上述修正。使用預設 adapter 來源的較早已安裝版本，也可透過自動 adapter 更新下載 Claude adapter v6（只以 v1.9.8 的 Linux AppImage 確認過），但部分 Claude 版面只有 v1.9.9 應用程式才能完整讀取。v1.9.9 在任何平台上皆未以已登入的供應商工作階段測試，也未在 Windows 或 Apple Silicon 上進行人工測試。

[v1.9.9 發布說明](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)

## 先前版本

- **v1.9.8** 在找不到對應的使用者訊息時仍會保留有效的 ChatGPT 回覆、新增 Claude adapter v5，並防止舊回合延遲送達的確認訊號影響下一輪對話。[發布說明](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)
- **v1.9.6** 可辨識 ChatGPT 的 Chat/Work 版面與新版輸入框，並為未登入的 Grok 顯示「請登入」。[發布說明](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.6)

所有版本皆列於[版本發布頁面](https://github.com/TED-H-com/multi-ai-chat-desktop/releases)。

## 桌面版還是瀏覽器擴充功能？

| | **桌面版（本儲存庫）** | [**瀏覽器擴充功能**](https://ted-h-com.github.io/multi-ai-chat/?lang=zh-TW) |
|---|---|---|
| 最適合 | 完整的引導式工作流程、聚焦檢視即時供應商頁面、本機工作階段、快照與重播，以及本機文字檔 | 在 Chrome 內搭配既有的供應商分頁輕量使用 |
| 執行環境 | Tauri 應用程式；在 Windows 與 Linux 上每家供應商各有獨立的本機 WebView 設定檔（macOS 則共用單一應用程式資料儲存區） | Chrome 側邊面板加上一般瀏覽器分頁 |
| 安裝方式 | Windows、Apple Silicon macOS 或 Linux 發布版 | [Chrome Web Store](https://chromewebstore.google.com/detail/multi-ai-chat/nomhpmmhkmolkmpkjfeainjoifkipdah) |
| 共同核心 | 免 API 金鑰、真實已登入的供應商頁面，以及多供應商協作 | 免 API 金鑰、真實已登入的供應商頁面，以及多供應商協作 |

需要專屬工作區與完整本機工作流程工具組時，請選擇桌面版；偏好全程留在 Chrome 內操作時，請選擇擴充功能。

## 桌面版包含什麼

- **一次提問，協同作答。** 可同時傳送給勾選的供應商平行作答，或讓結構化工作流程在指派的角色之間傳遞結果。
- **背景自動化。** 供應商窗格不在畫面上時仍會持續運作。在結構化工作流程中，若供應商頁面未接受某次送出，系統會重試一次；持續失敗則會明確標示。
- **以對話為核心的工作區。** 對話紀錄可展開至整個視窗寬度。捲動閱讀時，對應的供應商標籤上會出現藍色小圓點（標籤的提示文字會包含「**正在閱讀**」），點選標籤即可顯示該供應商的即時頁面。
- **六組預設方案、五種模式。** 自由分送（自由模式）、四方辯證、多方諮詢、Coding 模式、道理辯證，以及建立在同一套工作流程執行環境上的腦力激盪預設方案。
- **可自訂角色。** 預設會讓 ChatGPT、Claude、Gemini 與 Grok 分別擔任四個角色之一。依序執行的角色可重複使用同一家供應商；平行執行的角色則必須使用不同供應商。
- **選用的 Meta AI。** 可在「設定」中將其中一家預設供應商替換為 Meta AI。已儲存的登入狀態會保留，工作流程角色與自由模式的傳送對象則會自動調整為目前啟用的四家供應商。
- **本機對話紀錄。** 可開啟新對話，或從最多 30 筆已儲存的對話中重新開啟一筆。已有 30 筆時，開新對話會移除最舊的一筆。在重新開啟的對話中追問時，只會附帶該段對話本身的有限前文脈絡。
- **清晰易讀的輸出。** Markdown 渲染支援標題、巢狀清單、連結、引言、程式碼區塊與可捲動的表格，並在供應商頁面提供時保留數學公式的 TeX 原始碼。僅含圖片的 ChatGPT 回覆也能正常完成。
- **執行紀錄與重播。** 在關閉應用程式前，可隨時重播上一次執行。在「**設定 → 隱私與歷史記錄**」開啟「**持久化 snapshots**」後，可依四種隱私層級之一（「**Snapshot redaction tier**」）將執行紀錄保存在磁碟中，供日後重播。此外也提供 Markdown 匯出、供應商診斷，以及最多 2,000 筆事件的記憶體內事件紀錄。
- **介面語言與回覆語言分離。** 介面支援英文、繁體中文、日文與德文。設為「自動」時，應用程式會優先請供應商以你指定的語言回答；若未指定，則依提問與對話所使用的語言回答，最後才以介面語言作為備援。
- **AI-Sister 紀念版。** 選用的角色主題（四位預設角色肖像加上 Meta AI）只會裝飾應用程式本身的介面，絕不會更改供應商頁面。
- **支援代理程式的原始碼啟動。** 儲存庫內建適用於 Codex 與 Claude Code 的 Skills，可檢查環境需求並直接從原始碼啟動應用程式，無須先建置安裝檔。

## 工作流程

| 預設方案 | 流程 | 適合用途 |
|---|---|---|
| **自由分送**（**自由模式**） | 由選取的供應商平行作答 | 快速比較與圖片生成提示詞 |
| **四方辯證** | 正方論述 → 反方反駁 → 判官評析 → 歸納總結 | 壓力測試決策或論點 |
| **多方諮詢** | 兩份獨立回答 → 審查 → 最終回答 | 研究調查與徵詢第二意見 |
| **Coding 模式** | 撰寫規格 → 審查規格 → 撰寫 v1 → Code Review → 測試分析 → 修正至 v2 → 驗收 → 最終修正 | 結構化的軟體規劃與審查 |
| **道理辯證** | 5 輪 × 4 席 = 20 次發言 | 針對困難問題進行緩慢、對抗式的收斂 |
| **腦力激盪** | 12 輪 × 4 個輪換席位 = 48 次發言（橫跨五個階段） | 具備完整脈絡的發想、均衡的提案組合與具體實驗方案 |

結構化工作流程開始前，應用程式會檢查所需的每一家供應商。若有供應商無法使用，應用程式會點出名稱，並提供開啟以供登入的選項（若角色指向處於備用狀態的供應商，則提供開啟「設定」），或讓你改用自由模式。系統絕不會暗中替換成其他供應商。若某個步驟逾時，任何結構化工作流程都會暫停，詢問你要「重試」、「略過」或「取消」。若供應商頁面回報錯誤，一般工作流程會停止，而腦力激盪則會暫停並提供同樣的三個選項。

腦力激盪耗時較長。使用預設角色時，四家供應商都必須處於已登入狀態，應用程式預估每次執行約需 **45 至 90 分鐘**。

工作流程結束後，可直接在底部輸入框繼續輸入，延續同一段對話。點選「**新對話**」會將目前的對話儲存至清單、在自由模式下開啟一段空白對話，並讓每個已開啟的供應商頁面在下次收到你的訊息時開啟新聊天室。這不會刪除供應商網站上的任何內容，也不會將你登出。

## 隱私與安全

- 無須 API 金鑰、無 Multi-AI Chat 帳號，也沒有遙測、分析追蹤或對話後端伺服器。
- 你的提示詞會直接傳送至你選取的供應商頁面，並由各該服務依其自身政策處理。除了你的問題之外，提示詞還可能包含你插入的檔案文字、工作流程中其他供應商先前的回答、應用程式的工作流程與回覆語言指示，以及在重新開啟已儲存的對話後，該對話最近最多 16 則訊息（上限 12,000 個字元）。
- 遠端供應商頁面皆視為不受信任，取得的 **Tauri 權限為零**。只有應用程式內建的控制窗格能夠呼叫應用程式指令。
- **Adapter 採自動更新。** 應用程式會在啟動時以及每六小時檢查「設定」中指定的 HTTPS 來源（預設為本儲存庫 `main` 分支上的 `adapters/` 資料夾）。Adapter 是純資料的 JSON，應用程式在使用前會先加以驗證。每個檔案大小上限為 64 KiB、拒絕重新導向，且 adapter 無法擴大應用程式內建的供應商、登入或驗證網址範圍。例行檢查只會換成版本號較高的 adapter；在「設定」中變更來源時，也可能套用相同或較舊的版本。
- 對話會自動儲存在應用程式的本機儲存空間中。工作流程快照只有在你主動開啟時才會寫入磁碟，並採用四種隱私層級之一：`metadata-only`、`hashes`、`prompt-text` 或 `full-local`。`prompt-text` 會以可讀明文儲存你的提示詞，`full-local` 則會一併儲存回覆內容。一個小型復原檔會記錄工作流程進度與問題的雜湊值，但不含問題文字本身。任何資料都不會自動上傳或分享。
- 除錯套裝檔案、事件紀錄副本、Markdown 匯出與問題回報，都只會在你主動選擇時建立。Adapter 診斷資料會排除頁面文字、輸入值、Cookie、儲存空間內容、網址查詢參數與片段。

### 資料儲存位置

| | Windows | macOS | Linux |
|---|---|---|---|
| 應用程式資料目錄 | `%APPDATA%\com.tedh.multiaichat\` | `~/Library/Application Support/com.tedh.multiaichat/` | `~/.local/share/com.tedh.multiaichat/` |
| 供應商登入狀態與 Cookie | 位於應用程式資料目錄內 `webviews\<provider>\`，每家供應商各有獨立的 WebView 設定檔 | 所有供應商窗格共用單一 WebKit 資料儲存區，與 Safari 分開 | 位於應用程式資料目錄內 `webviews/<provider>/`，每家供應商各有獨立的 WebView 設定檔 |

應用程式資料目錄存放 `settings.json`、adapter 快取、復原檔與已儲存的快照。已儲存的對話則位於應用程式本身的網頁儲存空間：在 Windows 上位於 `%LOCALAPPDATA%\com.tedh.multiaichat\` 下，在 Linux 上位於應用程式資料目錄內，在 macOS 上則位於應用程式的 WebKit 資料儲存區內。Windows 免安裝版使用相同的儲存位置，不會在解壓縮資料夾中寫入任何內容。

請透過 [SECURITY.md](./SECURITY.md) 私下回報安全漏洞；切勿在公開的 Issue 中貼出 Cookie、權杖、帳號資料、對話內容、供應商 HTML 或本機設定檔。若某個供應商頁面無法與應用程式正常配合，請開啟該窗格的「**⋯**」（更多 provider 操作）選單並點選「**回報**」，檢視預覽內容後送出，或使用 **Adapter broken** 問題表單。在 v1.9.9 中，處於「**真實頁面**」檢視時供應商頁面會蓋住該選單，因此在 Windows 與 macOS 上請先點選「**文字**」。在 Linux 上這麼做沒有幫助，因為供應商頁面會蓋住整個應用程式（請參閱 [Linux](#linux)）。下一個版本將修正這兩個問題。

## 已知限制與驗證狀態

- 供應商網站可能隨時改版而不另行通知。頁面或登入流程一旦變動，自動輸入、送出或回覆偵測就可能失效，直到 adapter 更新或新版本應用程式發布為止。
- 供應商帳號、訂閱方案、用量上限、地區供應情形、使用條款與安全驗證依然適用；應用程式既不會代為處理，也不會繞過這些機制。Claude 需要登入帳號才能使用。若 Google 在 Gemini 窗格顯示 `/sorry` 頁面，應用程式會提供在瀏覽器中開啟 Gemini 的選項，但這不會讓應用程式內完成登入。Grok 的安全驗證請在該窗格內自行完成。
- **Linux x86_64：** 在 v1.9.8 與 v1.9.9 中，供應商頁面會蓋住應用程式視窗（請參閱 [Linux](#linux)）。v1.9.9 AppImage 的啟動已在無桌面環境與無顯示卡的虛擬螢幕（Xvfb）上測試過，涵蓋 Ubuntu 24.04、Debian 13、Ubuntu 25.10 與 Ubuntu 26.04（搭配預先載入函式庫）。目前尚無實體 Linux 桌面環境的測試回報。
- **Windows x64：** 較早版本曾在實體 Windows 裝置上啟動驗證；v1.9.9 未經人工測試。檔案未簽章，可能會觸發 SmartScreen。
- **macOS Apple Silicon：** v1.0.1 的回報成功登入了 ChatGPT、Claude 與 Gemini，而 Grok 則停留在 Cloudflare 驗證畫面。v1.9.8 的回報（[#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)）發現 ChatGPT 登入會跳離應用程式並卡住；v1.9.9 已將該步驟留在窗格內，但未經人工測試。沒有 Intel 版本。
- **尚未於已登入帳號上確認的項目：** ChatGPT（[#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132)）與 Claude（[#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154)）的回覆擷取；macOS 上的 ChatGPT 登入（[#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)）；Meta AI 上的「停止」、新對話重設與保持登入狀態；以及 Grok Heavy。
- 每個步驟的每次嘗試在供應商無活動時最多等待 10 分鐘，總計最多等待 60 分鐘。若供應商頁面凍結但未重新載入，可能會讓該步驟一直等待直到觸及上述時限。
- 快照、重播與復原檢查點均維持現有形式繼續維護。除了實驗性的 Meta AI 選項之外，這個功能凍結版本不計畫推出市集、流程圖編輯器、更多供應商、新的儲存格式、內建終端機代理程式、遙測、Developer ID 簽章或公證，以及自動更新功能。

請參閱以實證為基礎的[相容性矩陣](./docs/COMPATIBILITY.md)。CI 與自動化測試絕不會被當作已操作過真實供應商帳號或實體桌面裝置的證明。

## 使用 Codex 或 Claude Code 從原始碼啟動

單純開啟或複製本儲存庫絕不會執行程式。從原始碼啟動則會執行工作目錄中的程式碼、JavaScript 相依套件的生命週期腳本，以及 Rust 建置腳本與程序巨集，因此請先審閱儲存庫內容。

本儲存庫包含兩個需明確呼叫的本機 Skills：

- Codex：[`.agents/skills/launch-multi-ai-chat/SKILL.md`](./.agents/skills/launch-multi-ai-chat/SKILL.md)：在本機 Codex 應用程式、CLI 或 IDE 工作任務中呼叫 `$launch-multi-ai-chat`。
- Claude Code：[`.claude/skills/launch-multi-ai-chat/SKILL.md`](./.claude/skills/launch-multi-ai-chat/SKILL.md)：在本機圖形介面的 Claude Code 工作階段中呼叫 `/launch-multi-ai-chat`。

這些 Skills 可在缺少專案相依套件時依鎖定檔安裝，並可建置產生的程式碼、啟動 `tauri dev`。它們絕不會安裝或移除主機工具鏈或全域套件、更改 `PATH` 或安全設定、建置發布用安裝程式、讀取供應商登入憑證、上傳執行憑據，或回滾主機變更。遠端或雲端代理程式無法在你的電腦上顯示應用程式視窗。本專案刻意不提供 Docker 執行途徑。

共同環境需求為 **Node.js ^22.13.0 || >=24.0.0**、pnpm 或 Corepack、穩定版 Rust，以及 [Tauri 2 各平台環境需求](https://v2.tauri.app/start/prerequisites/)。首次建置 Rust 可能需要數分鐘。版本化的啟動合約位於 [`agent-release.json`](./agent-release.json) 與 [`docs/AGENT-READY-SOURCE-RELEASE.md`](./docs/AGENT-READY-SOURCE-RELEASE.md)。

## 開發

控制窗格分為三個主要模組。型別、參數與範例請參閱 [API 參考文件](./docs/API_REFERENCE.md)；其中的範例皆假設模組直接位於 `src/` 目錄下。

### 1. 主機 API (`src/host`)
`host` 模組是連接 React 前端與 Tauri 後端的具型別橋接層，也是**唯一**會呼叫 `invoke` 與 `listen` 的模組。
- 開啟、關閉、顯示、隱藏、停駐與定位供應商 WebView。
- 請求 Rust 主機端在供應商頁面中執行受保護的指令（例如 `host.provider.send`、`host.provider.fill`），或將頁面導向新聊天室（`host.provider.newSession`）。
- 透過會正規化設定值的 Rust 指令讀取並儲存 `settings.json`。

### 2. 自動化橋接 (`src/bridge`)
`bridge` 模組負責運作本機訊息匯流排，並與隔離的供應商 WebView 通訊。
- 在 Rust 主機端檢查通過後，接收供應商頁面透過 `document.title` 傳送的狀態回報（`STATUS_REPORT`）。
- 從等待回應的供應商拉取回覆資料（`RESPONSE_CHUNK` 與 `RESPONSE_DONE`，透過 `startBridgePull`）。
- 在回覆進入應用程式前，先移除被原樣回傳的回覆語言指示；其餘所有供應商文字仍視為不受信任。

### 3. 工作流程引擎 (`src/workflow`)
`workflow` 模組透過以圖結構為基礎的執行器，執行多家供應商的協作任務。一般傳送會透過 `runWorkflow` 進入；快照重播也使用同一個執行器。
- 依固定的循序或平行順序執行自由分送（自由模式）、四方辯證、多方諮詢、Coding 模式、道理辯證與腦力激盪流程圖。
- 支援在循序步驟上啟用選用的草稿檢查點（確認、在供應商窗格內編輯或略過）。應用程式自身的傳送不會開啟此功能。
- 記錄供重播使用的 `ExecutionSnapshot` 執行資料，且只有在開啟儲存快照功能時，才會依所選隱私層級寫入磁碟。

```sh
corepack enable # only if pnpm is unavailable
pnpm install --frozen-lockfile
pnpm verify
pnpm tauri dev
```

實用的生命週期檢查指令：

```sh
node scripts/agent/doctor.mjs --json
node scripts/agent/launch.mjs --dry-run --json
node scripts/agent/launch.mjs --wait --timeout-ms 600000 --json
node scripts/agent/status.mjs --json --lines 80
node scripts/agent/stop.mjs --json
```

只有當次執行且通過身分驗證的 `[MAC_AGENT] READY control-pane` 標記，才代表原始碼應用程式已就緒。執行期狀態與執行前後的稽核憑據只會留在已忽略的 `.agent-runtime/` 資料夾內，不會上傳。執行 `pnpm tauri build` 可建立目前平台的安裝套件。

修改程式行為前，請先閱讀[規格文件](./docs/SPEC.md)、[架構文件](./docs/ARCHITECTURE.md)、[發布指南](./docs/RELEASE.md)、[原始碼啟動合約](./docs/AGENT-READY-SOURCE-RELEASE.md)與[貢獻指南](./CONTRIBUTING.md)。修改 adapter 時必須維持既有的結構描述與網址邊界。

## 專案與致謝

Multi-AI Chat Desktop 為採用 MIT 授權條款的軟體，由 **Ted Huang / TED-H**（[TED@TED-H.com](mailto:TED@TED-H.com)、[ted-h.com](https://ted-h.com)）開發，並由 [AI-Sister.com](https://ai-sister.com) 贊助。紀念版美術圖素係經專案專屬授權收錄，不適用 MIT 軟體授權條款；請參閱其[美術圖素聲明](./src/assets/themes/ai-sister/NOTICE.md)。

感謝以下貢獻者：

- [Rumi-3653](https://github.com/Rumi-3653) 於 [#78](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/78) 貢獻了 ChatGPT v7 登出狀態偵測器的修正。
- [George Ku (`@ufgeorge`)](https://github.com/ufgeorge) 於 [#80](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/80) 回報達到供應商額度上限導致腦力激盪中斷的問題，促成了 v1.8.6 的復原流程。
- [Dave Tseng (`@DaveTseng2019`)](https://github.com/DaveTseng2019) 貢獻了 `v1.3.1` 覆疊層可靠性修正；於 [#10](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/10)、[#11](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/11) 與 [#12](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/12) 提供詳細的重現步驟與改善提案；於 [#14](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/14) 補上序列化器回歸測試；於 [#39](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/39) 與 [#40](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/40) 投入 Grok 安全驗證與展開聚焦檢視的改進；並於 [#51](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/51) 貢獻全寬對話紀錄與隨捲動聯動的供應商焦點切換。
- [CE Lin (`@ChingEnLin`)](https://github.com/ChingEnLin) 於 [#41](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/41) 提供供應商狀態回報，並於 [#42](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/42) 貢獻 ChatGPT、Gemini 與 Grok 的 adapter 修正。
- 眾多 Windows 與 macOS 使用者分享了可重現的問題回報與去識別化除錯紀錄，協助改善了首次啟動封裝、供應商自動化、工作階段延續性與版本發布驗證。

歡迎在凍結的維護範圍內提出 Issue 與 Pull Request。若有可重現的非安全性錯誤與維護相關問題，請使用 [GitHub Issues](https://github.com/TED-H-com/multi-ai-chat-desktop/issues)。
