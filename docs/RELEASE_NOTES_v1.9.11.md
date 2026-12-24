# v1.9.11 · Linux startup, small windows and safer recovery

## What changed

- **Linux.** The AppImage uses the system Wayland client so that Mesa can load the version provided by the distribution. Start it normally without the v1.9.10 preload. The Ubuntu 24.04 build baseline is unchanged. Use Ubuntu 24.04 or newer or Debian 13 or newer. Debian 12 and Ubuntu 22.04 remain outside the AppImage baseline.
- **Native panes.** Tauri 2.13.1 and tauri-runtime-wry 2.14.0 now handle Linux child positioning directly. The custom GTK container is gone. This upgrade also moves the Rust GLib binding from 0.18.5 to 0.22.11. Source builds require Rust 1.92 or later.
- **Smaller windows.** Opening the ⋯ menu no longer reveals a developer placeholder. The split returns to your preferred width after resizing. The workflow controls have more room at 960×640, and a narrow composer puts its buttons below the message field.
- **Stop and send.** Stopping while a provider prepares a fresh chat releases the draft. A late result cannot clear the next draft. A refused host call alone cannot mark a question as sent. The trace shows skipped targets when all newly ready providers still need a reset.
- **History and recovery.** With 30 saved conversations, a blank draft stays in memory until the first message. Changing only a preset or mode no longer evicts a chat under storage pressure. Repairing settings now requires a backup before replacing the file, and backup rotation follows a successful save.
- **Replay.** Newly inserted text files use the same line endings as the replay field. A stale checkpoint no longer offers a fully successful snapshot as an interrupted run. Unlinked older failures need a matching provider response. An answer beginning with plain “Error:” counts as an answer.

## 本版變更

- **Linux 啟動。** AppImage 改用系統的 Wayland 用戶端函式庫，讓 Mesa 載入發行版提供的版本。可直接啟動，不需 v1.9.10 的預載指令。建置環境維持 Ubuntu 24.04，建議使用 Ubuntu 24.04 或 Debian 13 以上版本。Debian 12 和 Ubuntu 22.04 仍低於 AppImage 的執行門檻。
- **原生窗格。** 升級至 Tauri 2.13.1 和 tauri-runtime-wry 2.14.0，改由上游處理 Linux 子視窗定位，移除自訂 GTK 容器。Rust 的 GLib 相依套件由 0.18.5 升至 0.22.11。從原始碼建置需要 Rust 1.92 以上版本。
- **小視窗。** 開啟 ⋯ 選單時不再露出開發用文字。視窗放大後會恢復偏好的欄寬。960×640 下工作流程控制區有更多空間，輸入區較窄時按鈕移至輸入框下方。
- **停止與送出。** 準備新對話期間按停止即可繼續編輯，遲到的結果不會清空下一份草稿。主機拒絕送出時不再僅因嘗試送出而標為已送出。若剛就緒的目標都還需要重設，流程紀錄會顯示略過的對象。
- **歷史與復原。** 已有 30 筆對話時，新草稿在第一則訊息前只暫存在記憶體。空間不足時，單純切換模式或預設不再刪除舊對話。修復設定前必須成功備份，寫入成功才輪替備份。
- **重播。** 新插入文字檔的換行與重播輸入框一致。過期的復原紀錄不再把已全部成功的快照當成中斷工作。舊版未連結的失敗紀錄需要相符的供應商回覆。以一般「Error:」開頭的答案仍視為回答。

## Installation and limits / 安裝與限制

Install the desktop update to receive these changes. The five bundled adapters and workflow sequences are unchanged. Keep a copy of important conversations before updating. The Windows installer and portable ZIP are unsigned. The Apple Silicon DMG contains an ad-hoc signed app without notarization. Meta AI remains experimental.

請安裝桌面新版以取得以上修正。五份內建 adapter 與工作流程順序維持不變。更新前請先匯出重要對話。Windows 安裝版與免安裝 ZIP 未簽章，Apple Silicon 版僅有 ad-hoc 簽章、未經公證。Meta AI 仍為實驗性功能。

The maintainer waived signed-in testing and manual Windows and Apple Silicon launch checks for this release. Linux tests use Xvfb. Reports from actual desktops are welcome in [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156). See the [compatibility record](https://github.com/TED-H-com/multi-ai-chat-desktop/blob/main/docs/COMPATIBILITY.md).

依維護者指示，本版豁免登入後實測與 Windows、Apple Silicon 人工啟動測試。Linux 使用 Xvfb 驗證。歡迎在 [#156](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/156) 提供實際桌面結果。
