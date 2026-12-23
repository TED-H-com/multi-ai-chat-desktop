---
name: launch-multi-ai-chat
description: Audit, launch, verify, inspect, or stop the local Multi-AI Chat Tauri source app. Use only when the user explicitly asks to run this checked-out repository on their local graphical computer.
disable-model-invocation: true
---

Operate the source-development lane defined by `agent-release.json`. It is not an installer, release build, container, or remote GUI.

Source launch runs code from the checkout and its dependencies, including possible JavaScript lifecycle scripts and Rust build code. The launcher runs `pnpm install --frozen-lockfile` only if `node_modules/.modules.yaml` is missing. It does not check an existing installation against the lockfile. Keep all lifecycle records local and never read provider credentials, cookies, storage, or profiles.

For an explicit launch request:

1. Confirm the shell is on the user's local graphical computer. Do not claim a remote or headless shell can display the window.
2. Run `node scripts/agent/audit.mjs --json --phase before --write`.
3. Run `node scripts/agent/doctor.mjs --json`.
4. If doctor fails, report the failed checks and stop. Its `ready` state covers only the prerequisites it checks. This skill never installs or removes host toolchains, global packages, PATH entries, shell profiles, or security settings. A separate host-change request requires separate explicit approval outside this skill, with exact commands and side effects disclosed first.
5. Run `node scripts/agent/launch.mjs --json --wait --timeout-ms 600000`.
6. Run `node scripts/agent/audit.mjs --json --phase after --write`, including after a launch failure or timeout. A timeout leaves the launcher running. Check status before retrying.
7. Report the control pane as ready only if `launch --wait` returns `ok: true`, `outcome: "ready"` and `runtime.state: "ready"`, or if `status` returns top-level `state: "ready"` and `identityVerified: true`. Neither `accepted` nor `building` proves readiness.

For status, run `node scripts/agent/status.mjs --json --lines 80`. For an explicit stop request, run `node scripts/agent/stop.mjs --json`. Never stop an unverified process. Use `--clear-invalid-state` only when inspection reports `invalid_state` and the user explicitly requests recovery. It removes only the state file.

Never run `pnpm tauri build`, generate installers, download release assets for this lane, upload logs or audits, weaken OS security, delete provider profiles, or automatically roll back/uninstall host software. Shared pnpm/Cargo caches and normal app data are user-managed.
