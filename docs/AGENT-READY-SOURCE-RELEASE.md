# Agent-Ready Source Release Contract / Agent 可操作原始碼發行契約

> Contract version: **2.0.0**<br>
> Machine-readable source of truth: [`agent-release.json`](../agent-release.json)<br>
> Schema: [`agent-release.schema.json`](../agent-release.schema.json)

This document defines a conservative interface through which a local coding agent can audit, launch, verify, inspect, and stop the Multi-AI Chat Desktop source app. It is a source-development lane, not a replacement for normal release artifacts.

本文件定義一套保守、可驗證的介面，讓本機 coding agent 能審計、啟動、確認、檢查與停止 Multi-AI Chat Desktop 原始碼版。這是「原始碼開發通道」，不是一般安裝版本的替代品。

## Two Distribution Lanes

| Lane | Intended user | Entry point | Host development tools | Output |
|---|---|---|---|---|
| Release artifact | Most users | GitHub Release installer / portable package / DMG / AppImage | Not required | Packaged app |
| Agent-ready source | Developers and users intentionally working with a local agent | Explicit Codex or Claude Code Skill | Required and installed separately | `tauri dev` process from this checkout |

Opening the repository never launches the app. The source Skill is explicit-only. A remote agent can edit or test the repository, but only an agent shell running inside the user's local graphical session can open a desktop window there.

一般使用者應優先下載 Release。只有明確要求本機 Agent 執行 Skill，才會進入原始碼通道。遠端／雲端 Agent 可以修改或測試 repo，但無法把桌面視窗顯示到使用者的本機圖形 session。

## Contract Surface

| File | Purpose |
|---|---|
| `agent-release.json` | Versioned requirements, permissions, side effects, runtime states, entrypoints, and privacy promises |
| `agent-release.schema.json` | Strict JSON Schema for the manifest |
| `.agents/skills/launch-multi-ai-chat/` | Explicit Codex Skill and UI metadata |
| `.claude/skills/launch-multi-ai-chat/` | Explicit Claude Code Skill |
| `scripts/agent/*.mjs` | Deterministic lifecycle commands |
| `scripts/agent/tests/*.test.mjs` | Contract, drift, dry-run, identity, and runtime-state tests |
| `.agent-runtime/` | Ignored local state, log, launch receipt, and audit receipts |

The two Skill instruction bodies are intentionally identical and tested for drift. Tool-specific frontmatter is the only expected difference.

## Trust and Permission Boundary

### Source execution warning

Source launch runs code from the checkout and its dependencies.

- For a new run, the launcher runs `pnpm install --frozen-lockfile` only if `node_modules/.modules.yaml` is missing. It does not check an existing installation against the lockfile. Installation can run JavaScript dependency lifecycle scripts.
- Cargo can execute Rust build scripts and procedural macros. The launcher does not pass `--locked` to Cargo.
- `tauri dev` runs this checkout as a native desktop application.

Review and trust the checkout before invoking the Skill. The lifecycle is auditable, but it is not a sandbox.

### Allowed without another host-change approval

- Read repository files and run version/prerequisite checks.
- Install project JavaScript dependencies with `pnpm install --frozen-lockfile` when `node_modules/.modules.yaml` is missing.
- Use the user's existing pnpm and Cargo caches.
- Write the repository-local generated paths declared in the manifest.
- Start and inspect this checkout's launcher. If writing the launch record fails, `launch` tries to terminate the child it just started.
- On an explicit stop request, verify the recorded live launcher before stopping its process tree.

### Requires a separate, explicit approval

- Installing or uninstalling Node.js, pnpm, Rust, Xcode tools, Visual Studio Build Tools, WebView2, or Linux packages.
- Running `winget`, `brew`, `apt`, `rustup`, a global package install, `sudo`, or an elevated installer.
- Changing `PATH`, shell profiles, OS security settings, Gatekeeper policy, or execution policy.

The Skill stops and reports failed `doctor` checks. Doctor needs Node.js to run. It checks selected prerequisites and does not verify WebView2, the Rust release channel or every native library. For a separate host-change request, disclose the exact commands and side effects, obtain explicit approval and audit before and after. The Skill never automatically uninstalls tools or attempts a machine-wide rollback.

### Always prohibited in this lane

- Implicit execution merely because the repository was opened.
- Installer/release generation (`pnpm tauri build`) or release-asset download.
- Reading, exporting, deleting, or uploading provider credentials, cookies, storage, or profiles.
- Stopping a recorded process without verifying its identity.
- Uploading logs or audit receipts automatically.
- Weakening OS security to make the app launch.

## Stable Lifecycle

Put `--json` before the other flags so that an argument error is also reported as JSON. For a valid command the position does not matter; the README form `launch.mjs --wait --timeout-ms 600000 --json` behaves the same. After the command recognizes `--json`, normal results and handled errors produce one versioned JSON object on stdout. An argument error before `--json`, or a malformed manifest, can prevent JSON output.

Exit code `0` means success. Code `1` covers prerequisite, runtime and operational failures, including refusal of invalid runtime state. Code `2` means a handled usage error. Code `3` means the readiness wait timed out. The launcher stays running after a timeout. Check status before retrying.

```sh
node scripts/agent/audit.mjs --json --phase before --write
node scripts/agent/doctor.mjs --json
node scripts/agent/launch.mjs --json --dry-run
node scripts/agent/launch.mjs --json --wait --timeout-ms 600000
node scripts/agent/audit.mjs --json --phase after --write
node scripts/agent/status.mjs --json --lines 80
```

If inspection reports `invalid_state`, normal launch and stop refuse the operation. Inspect `.agent-runtime/tauri-dev.json` and `.agent-runtime/tauri-dev.log` first. Only on an explicit recovery request, run `node scripts/agent/stop.mjs --json --clear-invalid-state`. It removes the state file without stopping any process.

If inspection reports `foreign_process`, the recorded PID is running but does not belong to this repository's launcher, for example because the system reused the PID after a restart. Launch and stop refuse, and `--clear-invalid-state` does not apply. Confirm that the PID is not this repository's launcher. Then, only on an explicit recovery request, delete `.agent-runtime/tauri-dev.json`. Never stop that process.

If the state file contains JSON `null`, inspection throws before it can report `invalid_state`. With `--json`, `launch` reports `stage: "internal"`. The `status`, `stop` and `audit` commands exit with a Node.js error and no JSON. Even `stop --clear-invalid-state` fails. On an explicit recovery request, inspect the state file and log, then manually delete only `.agent-runtime/tauri-dev.json`.

For a live launcher, `stop` rechecks identity before termination and matches the PID and start time before removing state. If the launcher has already exited, `stop` removes the state file directly.

Recommended agent sequence:

1. Read `agent-release.json` and confirm a local graphical session.
2. Write the before-audit receipt.
3. Run doctor. If it fails, report the failed checks and stop. Its `ready` state covers prerequisites only.
4. Launch with `--wait`.
5. Write the after-audit receipt even when launch fails or times out.
6. For `launch --wait`, require `ok: true`, `outcome: "ready"` and `runtime.state: "ready"`. For `status`, require top-level `state: "ready"` and `identityVerified: true`.
7. Run `node scripts/agent/stop.mjs --json` only after an explicit stop request.

`launch --dry-run` performs prerequisite checks and reports its plan without creating, deleting, or rewriting runtime state.

## Runtime Truth

| State | Meaning |
|---|---|
| `not_started` | No repository launcher state exists |
| `building` | The identity-verified process is alive; the control pane has not proved readiness |
| `ready` | The current launch segment contains `[MAC_AGENT] READY control-pane` and its verified process is alive |
| `failed` | The launcher exited before readiness and the current log segment contains a build/runtime failure |
| `exited` | The recorded launcher is no longer alive |
| `invalid_state` | Inspection could not read or parse the state file, or rejected the checkout path, PID, runner token, start time or log path |
| `foreign_process` | The PID is alive, but inspection could not verify the `runner.mjs` filename and token. This includes an unreadable command line. |

The READY marker is emitted from the mounted React control pane through a debug-only Tauri command. A marker from an older append-only log segment cannot satisfy a newer run. `accepted` means only that a launcher PID was recorded; it never means the UI is ready or visible in front of other windows.

The runner token prevents accidental PID-reuse termination. It is process identity metadata, not a secret, authentication mechanism, or sandbox boundary.

## Receipts and Side Effects

| Path | Meaning |
|---|---|
| `.agent-runtime/tauri-dev.json` | Current launcher identity and checkout path |
| `.agent-runtime/launch.lock` | Short-lived cross-platform mutex preventing concurrent launch races |
| `.agent-runtime/tauri-dev.log` | Append-only local build/runtime output |
| `.agent-runtime/last-launch.json` | Last accepted launch steps and declared effects |
| `.agent-runtime/audit-before.json` | Explicit pre-launch environment/artifact receipt |
| `.agent-runtime/audit-after.json` | Explicit post-launch receipt and comparison |

Declared repository-local effects are `node_modules/`, `src-tauri/gen/injected/`, `src-tauri/target/` and `.agent-runtime/`. Launch writes runtime state and logs. Audit writes receipts only with `--write`. Status reads existing state and logs.

`privacy.localOnly` applies to lifecycle records. Dependency installation can use the network and populate pnpm and Cargo caches. The app contacts providers and automatically checks for adapter updates.

The app writes settings, cached adapters and recovery checkpoints under the app data directory. If you turn on **Durable snapshots**, it also saves workflow snapshots in `<app-data>/snapshots/`. Depending on the [redaction tier](../SECURITY.md#security-boundaries), these files can contain prompts and provider replies in clear text. The control pane saves conversation history in `localStorage`. Provider WebViews can create or reuse local data when opened manually or restored at startup.

Audits record declared checks, repository artifact metadata, and contract-declared evidence-file metadata (dependency marker, generated bundles, development binary, and runtime receipts). They are not a recursive file hash, full operating-system inventory, or proof that unrelated host state never changed. Logs and receipts remain local and may contain usernames, local paths, or compiler diagnostics; inspect them before sharing.

## Cross-Platform Evidence

`pnpm agent:verify` checks the manifest against its schema, entrypoints against package scripts, Skill bodies and explicit invocation settings. It tests JSON output, dry-run state preservation, current-run READY detection and PID identity checks. It also scans five lifecycle scripts for selected host installation and elevation commands.

CI runs these checks and compiles the Rust app on Windows, macOS and Linux. The tests cover specific lifecycle behavior. Record actual desktop launches in [`docs/COMPATIBILITY.md`](./COMPATIBILITY.md).

## Why There Is No Docker Lane

This product intentionally embeds native WebViews, opens a host desktop window, and uses local provider profiles. A container would still require host display forwarding, native WebView integration, and profile bridging while adding a misleading second environment. Docker is therefore a non-goal for this source release; it would not make the intended local GUI path simpler or safer.

## Reusable Release Checklist

Projects adopting an “agent-ready source release” pattern should provide all of the following:

1. One versioned machine-readable manifest and a strict schema.
2. Explicit-only Skill invocation; opening a repo performs no work.
3. Honest disclosure of checked-out code, lifecycle-script, build-script, cache, and app-data effects.
4. A permission matrix separating project-local actions from host changes.
5. Stable commands, JSON output, and documented exit codes.
6. A dry-run that is tested not to mutate lifecycle state.
7. Separate “process accepted,” “building,” and application-level “ready” evidence, bound to one launch identity.
8. A launch mutex, identity checks before stopping a live process, and separate cleanup rules for exited and invalid state.
9. Local before/after receipts with no automatic upload or host rollback.
10. Cross-platform tests that detect differences between the manifest, scripts, package commands and Skills.
11. A clear distinction between automated CI evidence and real-device GUI evidence.
12. Explicit non-goals that keep the source lane from becoming a package manager, daemon, or hidden control plane.

## 繁體中文操作摘要

1. 一般使用者請下載正式 Release；Agent Skill 是需要本機開發環境的原始碼通道。
2. 打開 repo 不會自動執行。只有使用者明確呼叫 `$launch-multi-ai-chat` 或 `/launch-multi-ai-chat` 才能開始。
3. Skill 會先寫入 before audit、執行 doctor、啟動並等待 React control pane 的 READY 訊號，再寫 after audit。
4. 只有本次啟動的 READY 訊號才有效。`launch --wait` 成功時，`ok` 為 `true`，`outcome` 和 `runtime.state` 都是 `"ready"`。查詢 `status` 時，請確認最外層的 `state` 是 `"ready"`，且 `identityVerified` 為 `true`。逾時後啟動程序仍會繼續執行，請先查詢狀態。
5. 只有缺少 `node_modules/.modules.yaml` 時，啟動腳本才會執行 `pnpm install --frozen-lockfile`。腳本不會比對已安裝的套件與鎖定檔，也不會安裝或移除系統工具、全域套件，或變更 PATH 和安全設定。
6. `doctor` 需要 Node.js 才能執行。檢查失敗時，Skill 會回報並停止。WebView2、Rust 工具鏈版本及其他原生套件仍需另行確認。安裝系統工具須另行取得明確同意。
7. 生命週期腳本不會讀取服務提供者的登入資料或設定檔，也不會自動上傳紀錄或還原系統設定。`stop` 會先驗證執行中的程序身分。若無法寫入啟動紀錄，`launch` 會嘗試終止剛啟動的子程序。
8. 三個平台的 CI 都會執行 `pnpm agent:verify`，檢查 manifest、入口指令、兩套 Skill 的內容及測試涵蓋的生命週期行為。
9. Audit 是可檢查的 repo-level receipt，不是 sandbox 或完整作業系統鑑識。
10. 不提供 Docker，因為這是需要本機圖形 session、native WebView 與 local provider profile 的桌面程式。
