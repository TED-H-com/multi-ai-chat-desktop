# v1.9.12 · Provider controls, drafts and reply formatting

## What changed

- **Drafts stay in place** — If a page restores a draft on focus or you edit the text before the app sends it, the app stops that send and leaves the changed text in the editor.
- **ChatGPT controls** — The app distinguishes Send and Stop from voice, queue and steer actions. It checks the newest reply for streaming activity.
- **Claude and Gemini** — The app skips buttons that belong to another editor. It recognizes more translated Stop labels and checks whether Gemini has switched Send to Stop.
- **Reply formatting** — Captured replies keep list numbering, the order of nested items and the indentation of code blocks inside quotes and lists.

These fixes ship with the desktop app. All five adapter files are unchanged from v1.9.11. Install v1.9.12 to receive the fixes.

## 本版變更

- **保留變更後的草稿** — 如果網頁在輸入框取得焦點時還原草稿，或你在送出前改了內容，應用程式會停止這次送出，把變更後的文字留在輸入框。
- **ChatGPT 控制項** — 應用程式能區分送出、停止、語音、加入佇列與調整回覆方向等操作，並檢查最新一則回覆是否仍在生成。
- **Claude 與 Gemini** — 應用程式會略過其他輸入框的按鈕，辨識更多語言的「停止」，並檢查 Gemini 的「送出」是否已切換成「停止」。
- **回覆格式** — 擷取回覆時會保留清單起始編號、巢狀項目的順序，以及引言和清單內的程式碼縮排。

本版修正隨桌面程式提供。五份 adapter 與 v1.9.11 相同，請下載並安裝 v1.9.12。

## Installation and limits / 安裝與限制

- **Windows x64** — Choose the setup EXE or extract the portable ZIP with its PORTABLE marker. The portable app needs WebView2 and receives app updates by manual download. Both files are unsigned. SmartScreen may show a warning.
- **macOS Apple Silicon** — Open the DMG and drag the app to Applications. The app has an ad-hoc signature and no Apple notarization. There is no Intel build.
- **Linux x86_64** — Use Ubuntu 24.04, Debian 13 or newer with glibc 2.38 or later and the system Wayland client. Run `chmod +x Multi-AI.Chat.Desktop_1.9.12_amd64.AppImage` and then `./Multi-AI.Chat.Desktop_1.9.12_amd64.AppImage`.

Windows 安裝版與免安裝版均未簽章，SmartScreen 可能顯示警告。免安裝版請完整解壓縮、保留 PORTABLE 檔案並確認已安裝 WebView2，日後需手動下載新版。macOS 僅支援 Apple Silicon，採 ad-hoc 簽章，未經 Apple 公證。Linux 建議使用 Ubuntu 24.04、Debian 13 或更新版本，需 glibc 2.38 以上與系統的 Wayland 用戶端函式庫。

[Changes since v1.9.11](https://github.com/TED-H-com/multi-ai-chat-desktop/compare/v1.9.11...v1.9.12) · [Provider fixes](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/169) · [Builds](https://github.com/TED-H-com/multi-ai-chat-desktop/actions/runs/52517474596) · [Open checks](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156)

## Verification / 驗證範圍

All three builds passed 1,163 frontend tests, 22 agent tests and 151 Rust library tests each. The 27 new regression tests cover provider controls, drafts and captured replies. The release workflow verified the ad-hoc signature inside the macOS DMG. We checked the four application downloads against SHA256SUMS.txt and all five assets against GitHub’s digests.

The AppImage opened on Ubuntu 26.04.1 under Xvfb without a preload and retained the language setting from v1.9.11. At 960×640, the signed-out Grok page stayed in its pane, but some of the page’s own text overlapped. Enlarge the window or expand the pane for more room. Signed-in provider sessions and manual Windows and Apple Silicon tests remain unverified for v1.9.12.

各平台均通過 1,163 項前端、22 項 Agent 及 151 項 Rust 測試。已核對全部五個附件的 SHA-256。Ubuntu 26.04.1 的 Xvfb 測試可直接開啟 AppImage，並保留 v1.9.11 的語言設定。960×640 下，Grok 未登入頁面留在窗格內，但頁面本身部分文字重疊，建議放大視窗或展開窗格。此版尚未實測登入後操作，也未在 Windows 或 Apple Silicon 人工啟動。

### Linux startup / Linux 啟動時間

| Median time to first visible window / 視窗出現時間中位數 | v1.9.11 | v1.9.12 |
| --- | ---: | ---: |
| Ubuntu 26.04.1, Xvfb 1440×980 | 1,011 ms | 958 ms |

Each AppImage had one warm-up and five measured launches with fresh profiles, alternating the order. The ranges overlap. These measurements end when the window appears, before the web pages finish loading.

同一台主機上，兩版各暖機一次，交替順序各測五次，每次使用全新的設定檔。兩組時間範圍重疊。計時到視窗出現為止，不含網頁載入與 AI 回應。

[Downloads and SHA-256 checksums](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.12)
