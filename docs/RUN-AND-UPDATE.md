# 執行與更新指南

本文件整理 Multi-AI Chat Desktop 的日常執行與更新流程。詳細背景見 [README.zh-TW.md](../README.zh-TW.md)。

## 前置需求

以下工具供原始碼開發使用。使用正式版請直接參考方法三。

- 各平台都需要 Node.js `^22.13.0 || >=24.0.0`、pnpm 和 Rust 穩定版。`package.json` 指定 `pnpm@11.0.0`。若已安裝 Corepack，可先執行 `corepack enable`，再到專案目錄執行 `pnpm --version` 確認版本。`doctor` 只檢查 pnpm 能否執行，不比對版本。
- Windows 需要 MSVC、Visual Studio Build Tools 的「使用 C++ 的桌面開發」工作負載和 WebView2 Runtime。
- macOS 需要 Xcode Command Line Tools。
- Linux 需要 `pkg-config`、WebKitGTK 4.1 等開發套件，以及 X11 或 Wayland 圖形環境。Ubuntu 的套件清單見 [CI 設定](../.github/workflows/ci.yml)。

## 執行方法

### 方法一：直接執行（開發模式）

```sh
pnpm install --frozen-lockfile
pnpm tauri dev        # 第一次 Rust 編譯較久，完成後自動開啟視窗
```

`pnpm tauri dev` 和 `pnpm tauri build` 都會自動重建注入腳本。若要直接用 Cargo 編譯或測試，請先執行 `pnpm build:injected`。

### 方法二：透過 agent 腳本（有稽核與狀態管理）

```sh
node scripts/agent/audit.mjs --json --phase before --write   # 儲存啟動前的稽核紀錄
node scripts/agent/doctor.mjs --json                         # 檢查環境，未通過就先停止
node scripts/agent/launch.mjs --json --wait --timeout-ms 600000
node scripts/agent/audit.mjs --json --phase after --write    # 啟動失敗或逾時也要執行
node scripts/agent/status.mjs --json --lines 80              # 查詢執行狀態
```

`doctor` 只檢查環境。`launch --wait` 成功時，`ok` 為 `true`，`outcome` 和 `runtime.state` 都是 `"ready"`。查詢 `status` 時，請確認最外層的 `state` 是 `"ready"`，且 `identityVerified` 為 `true`。等候逾時後，啟動程序仍會繼續執行。

使用完畢後，執行下列指令。腳本會先驗證啟動程序的身分，只會停止本專案的啟動程序及其子程序。

```sh
node scripts/agent/stop.mjs --json
```

在 Claude Code 中執行 `/launch-multi-ai-chat`，Skill 會先寫入稽核紀錄、執行 `doctor`、啟動並等候就緒，再寫入啟動後的稽核紀錄。只有在你明確要求停止時，Skill 才會執行 `node scripts/agent/stop.mjs --json`。

### 方法三：安裝正式版本（非開發用）

到 [Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest) 下載適用於作業系統的版本。

- Windows 安裝版請執行 `*_x64-setup.exe`。若缺少 WebView2 Runtime，安裝程式可下載安裝。
- Windows 免安裝版需要先安裝 WebView2 Evergreen Runtime。完整解壓縮 ZIP 後執行 `.exe`，並保留同一資料夾中的 `PORTABLE` 檔案。
- macOS 請開啟 `.dmg`，將應用程式拖到「應用程式」資料夾。
- Linux 請在下載目錄為 AppImage 加上執行權限，再啟動程式。以 v1.9.9 為例，先執行 `chmod +x Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage`，再執行 `./Multi-AI.Chat.Desktop_1.9.9_amd64.AppImage`。需要 glibc 2.38 以上，例如 Ubuntu 24.04 或 Debian 13。v1.9.8 和 v1.9.9 的 Linux 版有已知問題：開啟 AI 服務的網頁後，網頁會蓋住應用程式大部分的畫面，所以還無法正常使用，修正會在下一版推出。在 Ubuntu 26.04 上，程式也可能立刻關閉或只顯示空白視窗，請改用 [README 的 Linux 說明](../README.zh-TW.md#linux)中的啟動指令。

## 更新方法

### 更新原始碼（開發環境）

```sh
git pull
pnpm install --frozen-lockfile  # lockfile 有變更時同步 dependencies
pnpm tauri dev
```

### 更新後驗證

```sh
pnpm verify   # 建置注入腳本、檢查 TypeScript 型別、執行 ESLint、Vitest、agent 測試及 adapter 檢查
```

Rust 的格式檢查、程式庫測試和 Clippy 需另行執行。

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

只想快速檢查可分開跑：

```sh
pnpm typecheck
pnpm test
```

### 更新正式版本（安裝版與免安裝版）

應用程式不會下載或安裝新版，請自行更新。

- 安裝版請到「設定」按「檢查更新」，比對 GitHub 上的最新正式版。有新版時，按「下載頁」開啟發行頁面。
- Windows 免安裝版會隱藏「檢查更新」。請直接到 [Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest) 下載並解壓縮新版 ZIP。

兩種版本都使用目前使用者的應用程式資料。複製免安裝版的檔案不會一併移轉設定或登入資料。以同一個作業系統使用者帳戶更新且未刪除應用程式資料時，通常會沿用原有設定和 WebView 資料。登入狀態若已失效，請在服務提供者的網頁重新登入。

各平台的正式版都會在啟動時及之後每六小時檢查 adapter 更新。若無法讀取設定，程式會略過這次檢查。例行檢查時，只有遠端的 `adapterVersion` 較高才會套用更新。

若要變更 HTTPS 來源，請到「設定」→「進階與診斷」→「Adapter base URL」，輸入新的網址後按「儲存」。變更來源時，程式也可能套用相同或較舊的版本。預設來源為 `https://raw.githubusercontent.com/TED-H-com/multi-ai-chat-desktop/main/adapters/`。每個檔案上限為 64 KiB，程式不接受重新導向。

## 產生執行檔

### 本機打包（開發環境）

```sh
pnpm tauri build      # 自動先建前端與注入腳本，再編譯 Rust release
```

各平台的執行檔和套件預設都在 `src-tauri/target/release/` 下。

- Windows 執行檔為 `multi-ai-chat-desktop.exe`，NSIS 安裝檔在 `bundle/nsis/`。
- macOS 和 Linux 執行檔為 `multi-ai-chat-desktop`。macOS 的 DMG 在 `bundle/dmg/`，Linux 的 AppImage 在 `bundle/appimage/`。

下列指令只適用於 Windows 版，因為輸入資料夾中必須有應用程式的 `.exe` 檔。指令會將 `src-tauri/target/release` 中的執行檔和其他未排除的檔案，連同 `PORTABLE` 標記檔和 `README-portable.txt` 打包成免安裝版 ZIP。

```sh
pnpm pack:portable    # 從 src-tauri/target/release 打包到 dist/portable/
```

注意：本機 build 版本號固定為 `0.0.0`；正式版本號由 CI 從 git tag 注入。

### 正式發佈（三平台，走 CI）

推送 `v*` 標籤會觸發 Release 工作流程。版本檢查只接受 `vX.Y.Z`、`vX.Y.Z-pre` 或 `vX.Y.Z-pre.<後綴>`。X、Y、Z 都是數字。`<後綴>` 由一個以上的英文字母、數字或連字號組成，例如 `v2.0.0-pre.1` 或 `v2.0.0-pre.rc-1`。

推送後，有權讀取儲存庫的人就能看到標籤和對應的提交。CI 會先上傳建置產物，再建立發行草稿。草稿應包含 Windows 的 `.exe` 和 `.zip`、macOS 的 `.dmg`、Linux 的 `.AppImage`，以及 `SHA256SUMS.txt`。人工核對檔案及檢查碼後再發布。完整流程見 [RELEASE.md](./RELEASE.md)。

## 常用指令一覽

| 指令 | 用途 |
|---|---|
| `pnpm tauri dev` | 開發模式執行 |
| `pnpm build` | 建置前端（vite） |
| `pnpm build:injected` | 建置注入腳本 |
| `pnpm verify` | 建置注入腳本並檢查前端、agent 和 adapter（Rust 另行驗證） |
| `pnpm test` | 跑 vitest 測試 |
| `pnpm typecheck` | TypeScript 型別檢查 |
| `pnpm lint` | ESLint |
| `pnpm tauri build` | 產生執行檔與安裝檔（release） |
| `pnpm pack:portable` | 打包 Windows 免安裝版 ZIP |
