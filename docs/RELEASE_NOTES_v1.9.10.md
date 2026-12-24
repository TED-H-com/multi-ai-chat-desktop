# v1.9.10: Provider pages stay in their panes on Linux, and the page no longer covers the ⋯ menu

This release fixes the two problems found after v1.9.9 was published:

- **Linux:** provider pages are now placed inside their panes. In v1.9.8 and v1.9.9 those pages were stacked across the app window and covered most of it, including the message field, so the Linux build could not be used normally ([#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159)).
- **The ⋯ menu:** in **Real page** view, the pane's **⋯** (More provider actions) menu opened behind the provider page, so **Reload** and **Report** could not be reached. This was seen on Linux and is expected on Windows and macOS, where it was not checked by hand. The app now hides the page while the menu is open ([#160](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/160)).

Settings also marks Meta AI as experimental. Nothing else changes in how the app works: the engine that runs inside provider pages, the bundled adapters, the workflows, saved history and the adapter update channel are the same as in v1.9.9.

本版修正 v1.9.9 發布後發現的兩個問題：

* **Linux**：provider 頁面現在會放在各自的窗格內。在 v1.9.8 與 v1.9.9 中，這些頁面會橫跨整個 app 視窗堆疊，蓋住包括輸入框在內的大部分畫面，Linux 版因此無法正常使用（[#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159)）。
* **⋯ 選單**：在「真實頁面」檢視中，窗格的 **⋯**（更多 provider 操作）選單原本開在 provider 頁面後方，點不到「重新載入」與「回報」。這是在 Linux 上發現的；Windows 與 macOS 預期也有同樣的問題，但沒有人工確認。現在選單開啟期間，app 會把頁面隱藏起來（[#160](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/160)）。

設定畫面也把 Meta AI 標示為實驗性。除此之外，app 的運作方式沒有其他變更：在 provider 頁面中執行的引擎、內建 adapter、工作流程、已儲存的歷史紀錄與 adapter 更新通道都與 v1.9.9 相同。

## Changes / 變更

### Linux: provider pages inside their panes / Linux：provider 頁面留在窗格內

- **What was wrong.** The app uses the Tauri runtime `tauri-runtime-wry` 2.11.4, which packs every webview of a window into one vertical GTK box, and `wry` 0.55.1 ignores the position and size the app sets for a webview in that box. So the provider pages were stacked at full window width on top of the control pane. Earlier Linux builds use the same runtime and were probably affected too; only v1.9.8 and v1.9.9 were checked.
- **The fix.** v1.9.10 keeps these versions and works around them. At start-up the app moves the control pane into a GTK container that places each child at a given position, and each provider page moves into that container when it opens. The control pane keeps the size of the window. Each provider page is placed where the control pane asks for it and follows every resize, and keyboard focus survives the move into the container. A page that is loaded but not shown in a pane is parked off screen, as on Windows and macOS. A Grok page that the app recreates to recover a stuck connection is put back in its pane as well. The container follows the approach of `tauri-runtime-wry` 2.14.0, credited in `NOTICE.md`.
- The change is compiled only into Linux builds; Windows and macOS keep their existing webview placement. Linux builds now depend directly on the `gtk` 0.18 crate, which Tauri already uses.

* **原因**：app 使用的 Tauri runtime（`tauri-runtime-wry` 2.11.4）會把同一個視窗中的所有 webview 放進一個垂直排列的 GTK 容器，而 `wry` 0.55.1 會忽略 app 為這個容器中的 webview 設定的位置與大小，所以 provider 頁面會以視窗全寬堆疊在控制面板上。更早的 Linux 版使用相同的 runtime，很可能也有這個問題；實際確認過的只有 v1.9.8 與 v1.9.9。
* **修正**：v1.9.10 仍使用這些版本，改用以下方式繞過問題。app 啟動時把控制面板移進一個可以指定各元件位置的 GTK 容器，每個 provider 頁面開啟時也會移進這個容器。控制面板維持與視窗相同的大小；每個 provider 頁面放在控制面板指定的位置，並隨每次調整大小更新；搬進容器後鍵盤焦點仍會保留。已載入但沒有顯示在窗格中的頁面會停放到畫面外，與 Windows、macOS 相同。app 為了恢復卡住的連線而重建 Grok 頁面時，也會把頁面放回原本的窗格。這個容器的做法參考 `tauri-runtime-wry` 2.14.0，已在 `NOTICE.md` 註明出處。
* 這項變更只編譯進 Linux 版，Windows 與 macOS 維持原本的 webview 配置。Linux 版現在直接相依於 `gtk` 0.18 crate（Tauri 本來就使用這個 crate）。

### The ⋯ menu in Real page view / 「真實頁面」檢視中的 ⋯ 選單

- In **Real page** view the provider page is a native layer above the control pane on every platform, so the menu opened behind it. **Text** view was not affected.
- While the menu is open, the app hides the provider page in the center pane, as it already does for dialogs. The menu closes, and the app stops hiding the page, when you click **⋯** again, press Escape, click outside the menu, choose **Reload** or switch to another provider, or when the pane is removed. After **Report**, the page stays hidden while the report is prepared and until **Report preview** closes. If the app cannot prepare the report, it says so and the page comes back.

* 在「真實頁面」檢視中，provider 頁面在所有平台上都是位於控制面板上層的原生圖層，因此選單原本會開在頁面後方。「文字」檢視不受影響。
* 現在選單開啟期間，app 會把中央窗格的 provider 頁面隱藏起來，與開啟對話框時的做法相同。以下情況選單會關閉，app 也不再隱藏頁面：再按一次 **⋯**、按 Escape、點選單以外的地方、選「重新載入」、切換到其他 provider，或該窗格被移除。選「回報」後，頁面在準備回報期間以及「回報預覽」關閉前都保持隱藏；若 app 無法準備回報，會顯示訊息說明，頁面也會恢復。

### Settings / 設定

Under **Active AI providers**, the **Standby provider** list and the provider chips now show "Meta AI (experimental)". The README, the website and the specification already described Meta AI as experimental.

「啟用的 AI」區塊中的「備用 AI」清單與 provider 標籤，現在把 Meta AI 顯示為「Meta AI（實驗性）」。README、官網與規格文件原本就把 Meta AI 列為實驗性功能。

### Bundled adapters / 內建 adapter

Unchanged from v1.9.9: ChatGPT v9, Claude v6, Gemini v2, Grok v8 and the experimental Meta v3. ChatGPT, Claude, Gemini and Grok remain the defaults, and exactly four providers are active at a time.

與 v1.9.9 相同：ChatGPT v9、Claude v6、Gemini v2、Grok v8，以及實驗性的 Meta v3。預設仍為 ChatGPT、Claude、Gemini、Grok，同時恰好啟用四家。

### For contributors / 給貢獻者

`scripts/check-adapters.mjs`, which `pnpm verify` and CI run, now also compares the bundled adapters with the seed tables in `docs/SPEC.md` §5.1 and §5.2. Each table must have one row for each field that the check expects in that table and no other rows. A cell that lists values must match the adapter exactly, in order. A few cells describe some values in words, such as "stop buttons subset". For those, the check confirms that the adapter has the values the cell names, in that order, and at least one value more. In a stop-button cell, a stated count must equal the number of stop buttons and replaces the "one value more" rule, and a pattern such as `button[aria-label*=Stop]` must pick exactly the stop buttons out of the thinking detectors without a text filter. The check also confirms that every stop button is listed once and is a thinking detector without a text filter, because a text filter can make a thinking detector skip the Stop button, for example one without text. `CONTRIBUTING.md` describes the table format the check reads.

`pnpm verify` 與 CI 執行的 `scripts/check-adapters.mjs` 現在也會拿內建 adapter 比對 `docs/SPEC.md` §5.1 與 §5.2 的種子表格：每個表格都必須剛好包含檢查為該表格指定的欄位，每個欄位一列，不能有其他列；列出確切值的格子必須與 adapter 完全一致（包括順序）。少數格子部分以文字描述（例如「stop buttons subset」）：檢查會確認 adapter 含有格子點名的值、順序相同，而且至少還有一個其他的值。停止按鈕的格子若註明數量，數量必須等於停止按鈕的數目，此時不再要求「至少還有一個」；`button[aria-label*=Stop]` 這類樣式則必須從沒有文字條件的 thinking detector 中，剛好選出所有停止按鈕。另外也會確認每個停止按鈕只列一次，而且是沒有文字條件的 thinking detector，因為有文字條件時，thinking detector 可能略過停止按鈕，例如沒有文字的按鈕。檢查所讀的表格寫法見 `CONTRIBUTING.md`。

## Verification and limitations / 驗證與限制

Checked on the release source (Linux, x86-64):

- `pnpm verify`: 1,129 frontend tests in 75 files, 22 agent contract tests, type check, ESLint, and the adapter schema, seed and SPEC table checks. `pnpm build` succeeds; the control-pane bundle is 539.39 kB JavaScript (161.16 kB gzip), up from 538.81 kB (160.97 kB gzip) in v1.9.9.
- Rust: 154 unit tests, `cargo fmt --check`, and Clippy with warnings denied. CI repeats the unit tests and Clippy on Windows, macOS and Linux. One more Linux test needs a display, so `cargo test` and CI skip it; it was run separately under Xvfb and passed. It opens a GTK window with stand-ins for the control pane and a provider page. It checks that the control pane fills the window after each of three resizes, that the provider keeps the position and size it was given, that a page parked off screen while hidden is placed there when shown again, that closing a provider and opening another work, that keyboard focus survives the move into the container, and that a 1×1 allocation leaves the control pane's size alone.
- Frontend tests cover each way the ⋯ menu closes, hiding and restoring the page, and keeping the page hidden from the moment the menu opens until **Report preview** closes. Each of these tests was checked to fail when the part of the fix it protects was removed. The Settings label is tested with Meta AI on standby and active.

Before merging, debug builds of the two fixes (#159, and #160 on top of it) ran under Xvfb, a virtual screen rather than a desktop session, on an Ubuntu 26.04 host. Each run used a new profile, so no account was signed in, and a settings file that opens the four default providers. The control pane filled the window at 1280×800, 960×640 and 1440×900. A page in **Real page** view stayed inside its pane and followed each resize. Opening Settings hid it, and closing Settings brought it back. The ⋯ menu was fully visible while the page was hidden, and each way of closing the menu that was tried (Escape, a click outside, **Reload**, a second click on **⋯**) brought the page back. After **Report**, the page stayed hidden while **Report preview** was open. The layout and menu code has not changed since those runs.

Before publication, the release downloads were checked against `SHA256SUMS.txt`, and the Linux AppImage was started under Xvfb on Ubuntu 24.04, Debian 13, Ubuntu 25.10 and, with the preload below, Ubuntu 26.04. The control pane rendered, the pages of the four default providers loaded without covering it, and on Ubuntu 26.04 a page in **Real page** view stayed inside its pane and the ⋯ menu showed in full. Debian 12 cannot run it. The results are recorded in [COMPATIBILITY.md](https://github.com/TED-H-com/multi-ai-chat-desktop/blob/main/docs/COMPATIBILITY.md).

Not checked:

- No signed-in provider session was exercised on any platform, and no manual test was run on Windows or Apple Silicon, because no such device was available for this release. As with v1.9.8 and v1.9.9, the release was published without these checks. [#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132), [#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152) and [#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154) stay open until they are confirmed on real accounts.
- The ⋯ menu fix was not checked by hand on Windows or macOS. There it rests on the frontend tests, which replace the native page with a stand-in, and on the hide and show calls that dialogs already use.
- The Linux layout was checked under Xvfb only. A report from a Linux desktop session is still welcome in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156).
- After the Settings dialog closed, ChatGPT's page (signed out) kept its compact layout until the next window resize (seen on Linux). WebKit reported the correct size throughout, so the page chose that layout; the pane itself was in the right place. The ⋯ menu hides and shows the page the same way, so this may also happen after the menu closes; that was not checked. Nor was it checked whether this happens on Windows and macOS, where the app makes the same hide and show calls. While the menu is open, the hidden page leaves a visible placeholder (“Native webview centered here”).
- The Windows installer and portable ZIP are unsigned, and the macOS build is ad-hoc signed and not notarized, as before. The GLib advisory GHSA-wrw7-89jp-8q8g stays open: the GTK3/Tauri line requires glib 0.18, and the fix is in 0.20.
- The other known limitations of v1.9.9 still apply. They are listed in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156).

已在發布版原始碼上檢查（Linux，x86-64）：

* `pnpm verify`：75 個檔案中的 1,129 項前端測試、22 項 agent 契約測試、型別檢查、ESLint，以及 adapter schema、種子值與 SPEC 表格的檢查。`pnpm build` 成功；控制面板 bundle 為 539.39 kB JavaScript（gzip 後 161.16 kB），v1.9.9 為 538.81 kB（gzip 後 160.97 kB）。
* Rust：154 項單元測試、`cargo fmt --check`，以及警告視為錯誤的 Clippy。CI 另在 Windows、macOS 與 Linux 上執行單元測試與 Clippy。另有一項 Linux 測試需要顯示環境，`cargo test` 與 CI 都會略過，已另外在 Xvfb 下執行並通過。它開啟一個 GTK 視窗，以替代元件代表控制面板與 provider 頁面，確認控制面板在每次調整大小後（共三次）都填滿視窗、provider 維持指定的位置與大小、隱藏時停放到畫面外的頁面再次顯示時會出現在停放位置、關閉一個 provider 後可以再開啟另一個、搬進容器後鍵盤焦點仍在，以及 1×1 的配置不會改變控制面板的大小。
* 前端測試涵蓋 ⋯ 選單的每一種關閉方式、頁面的隱藏與恢復，以及從開啟選單到「回報預覽」關閉期間頁面都保持隱藏；這些測試都確認過，拿掉所保護的修正後會失敗。設定畫面的標示也有測試，涵蓋 Meta AI 為備用與已啟用兩種狀態。

合併前，兩項修正（#159，以及套用 #159 的 #160）的 Linux debug 版在 Ubuntu 26.04 主機的 Xvfb（虛擬畫面，不是桌面環境）下執行。每次都使用新的設定檔，因此沒有登入任何帳號，並以設定檔開啟四家預設 provider。控制面板在 1280×800、960×640 與 1440×900 下都填滿視窗；「真實頁面」檢視中的頁面留在自己的窗格內，並隨每次調整大小更新；開啟「設定」時頁面會隱藏，關閉後恢復。⋯ 選單開啟時完整可見、頁面同時隱藏；實際試過的關閉方式（Escape、點選單外、「重新載入」、再按一次 **⋯**）都讓頁面恢復；選「回報」後，「回報預覽」開啟期間頁面保持隱藏。之後版面與選單的程式碼都沒有再變動。

發布前，下載檔都以 `SHA256SUMS.txt` 核對過。Linux AppImage 也在 Xvfb 下於 Ubuntu 24.04、Debian 13、Ubuntu 25.10，以及加上下方 preload 的 Ubuntu 26.04 上啟動：控制面板正常顯示，四家預設 provider 的頁面載入後沒有蓋住控制面板；在 Ubuntu 26.04 上，「真實頁面」檢視中的頁面留在窗格內，⋯ 選單也完整顯示。Debian 12 無法執行。結果記錄在 [COMPATIBILITY.md](https://github.com/TED-H-com/multi-ai-chat-desktop/blob/main/docs/COMPATIBILITY.md)。

**未驗證**：

* 任何平台都沒有以已登入的帳號實測，也沒有在 Windows 或 Apple Silicon 上做任何人工測試，因為本版沒有可用的這類裝置。與 v1.9.8、v1.9.9 相同，本版沒有做這些檢查就發布。[#132](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/132)、[#152](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/152)、[#154](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/154) 在實際帳號確認前維持開啟。
* ⋯ 選單的修正沒有在 Windows 或 macOS 上人工確認。在這兩個平台上，依據只有前端測試（以替代元件代表原生頁面），以及對話框原本就使用的隱藏與顯示呼叫。
* Linux 的版面只在 Xvfb 下確認過，歡迎在 [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156) 回報實際桌面環境的結果。
* 關閉「設定」後，ChatGPT 的頁面（未登入）維持了精簡版面，直到下一次調整視窗大小（在 Linux 上觀察到）；WebKit 回報的大小始終正確，因此是頁面自己選了這個版面，窗格本身的位置正確。⋯ 選單以相同方式隱藏與顯示頁面，所以關閉選單後也可能出現這個現象，但沒有確認。app 在 Windows 與 macOS 上也會做同樣的隱藏與顯示，同樣沒有確認這兩個平台是否也會如此。 選單開啟時，頁面原本的位置會露出「Native webview centered here」佔位文字。
* Windows 安裝檔與免安裝 ZIP 仍未簽章，macOS 版仍為 ad-hoc 簽章、未經公證。GLib 公告 GHSA-wrw7-89jp-8q8g 仍未解決：GTK3／Tauri 需要 glib 0.18，修正在 0.20。
* v1.9.9 的其他已知限制仍然適用，列在 [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156)。

## Linux AppImage

- The AppImage is built on Ubuntu 24.04, as in v1.9.8 and v1.9.9. Its bundled libraries need glibc 2.38 or newer, for example Ubuntu 24.04 or Debian 13. Ubuntu 22.04 and Debian 12 are too old.
- The packaging has not changed, so on Ubuntu 26.04 (Mesa 26.0, libwayland 1.24) the app still needs the system's `libwayland-client` loaded first. Without it, v1.9.10 closes before a window appears (`EGL_BAD_ALLOC`), as v1.9.9 did; this was checked under Xvfb. Start the app like this:

  ```sh
  LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.10_amd64.AppImage
  ```

  Fedora keeps the library in `/usr/lib64` and Arch in `/usr/lib`; `ldconfig -p | grep libwayland-client` shows the path on your system. This is tracked in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156).

* AppImage 與 v1.9.8、v1.9.9 一樣在 Ubuntu 24.04 上建置，內附的函式庫需要 glibc 2.38 或更新版本（例如 Ubuntu 24.04、Debian 13）；Ubuntu 22.04 與 Debian 12 太舊，無法執行。
* 封裝方式沒有改變，因此在 Ubuntu 26.04（Mesa 26.0、libwayland 1.24）上仍需要讓 app 優先載入系統的 `libwayland-client`；不這麼做時，v1.9.10 與 v1.9.9 一樣會在視窗出現前就關閉（`EGL_BAD_ALLOC`，在 Xvfb 下確認）。請用以下指令啟動：

  ```sh
  LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0 ./Multi-AI.Chat.Desktop_1.9.10_amd64.AppImage
  ```

  Fedora 的函式庫在 `/usr/lib64`，Arch 在 `/usr/lib`；`ldconfig -p | grep libwayland-client` 可查出你系統上的路徑。此問題追蹤於 [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156)。

## Upgrade and rollback / 升級與回復

- Install over v1.9.9 or v1.9.8. The app keeps using the same data folder, so settings, provider sign-ins and saved conversations should stay in place. Coming from v1.9.8, the upgrade notes of [v1.9.9](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) also apply; for example, adapter files cached by v1.9.8 are not read.
- If you go back to v1.9.9, both fixed problems come back: Linux provider pages cover the app again, and in **Real page** view the page covers the ⋯ menu again. v1.9.9 remains available on its [release page](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9).

直接覆蓋安裝在 v1.9.9 或 v1.9.8 上即可。app 沿用同一個資料目錄，設定、各 provider 的登入狀態與已儲存的對話應會留著。從 v1.9.8 升級時，[v1.9.9](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) 的升級說明也適用，例如不會讀取 v1.9.8 快取的 adapter 檔。退回 v1.9.9 時，本版修正的兩個問題都會回來：Linux 上的 provider 頁面會再次蓋住 app，「真實頁面」檢視中的頁面也會再次蓋住 ⋯ 選單。需要時可從 [v1.9.9 發布頁](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)取回前一版。
