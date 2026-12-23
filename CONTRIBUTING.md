# Contributing

Before opening a pull request, read [`SECURITY.md`](./SECURITY.md) and the current evidence in [`docs/COMPATIBILITY.md`](./docs/COMPATIBILITY.md). Never attach cookies, tokens, account data, conversation text, provider HTML, or local profile files.

## Adapter PR SOP

Adapters live in `adapters/*.json` and must validate against `adapters/schema.json`. Bundled adapters are also **seed-locked**: `scripts/check-adapters.mjs` (executed by `pnpm verify` and CI) compares each bundled `adapters/<provider>.json` against the normative seed tables in [`docs/SPEC.md`](./docs/SPEC.md) §5.1 (and §5.2 for `meta`). Because `docs/SPEC.md` is maintainer-controlled, bumping an adapter JSON on its own always fails CI.

For selector or timing updates:
1. Open an issue using the **Adapter broken** issue form (with the reviewed in-app diagnostic report) or open a pull request with the diagnostic report and proposed selectors.
2. Coordinate the three-place seed update with the maintainer: `adapters/<provider>.json` (with `adapterVersion` raised by 1), the expected seed values in `scripts/check-adapters.mjs`, and the normative table in `docs/SPEC.md` §5.1 (or §5.2 for `meta`) must change together.
3. Preserve selector semantics and keep `schemaVersion` unchanged unless parser compatibility changes. Input, send and stop lists are ordered: the first usable match wins. Detector lists (login, logged-out, thinking) match when any entry matches. `responseSelectors` are evaluated together, and the engine reads the latest reply among all of their matches, so a broad selector added to that list can capture more than the reply body.
4. Keep `urls.app`, `urls.login`, `urls.match`, and `urls.ssoMatch` inside the URL scopes bundled with the installed app. New or broader scopes require an app release and security review; remote hot updates are rejected if they expand them.
5. Smoke-test login, prompt insertion, automatic send, completion detection, response capture, and new-session behavior. Check image-only completion when supported.
6. Once the synchronized seed update is in place, run `pnpm verify` and `cargo test --locked --manifest-path src-tauri/Cargo.toml adapters::tests`. Pull requests that change only `adapters/**` also run the frontend (`pnpm verify`) and cross-platform cargo (`cargo test` and `cargo clippy`) jobs in CI.

New providers are not adapter-only in v1. The catalog contains `chatgpt`, `claude`, `gemini`, `grok`, and `meta`; exactly four are active, with Meta AI as the default standby. Adding another provider or changing the four-active invariant requires coordinated adapter, host, UI, test, and security-review changes.

Use the repository's adapter issue form and pull-request checklist so reports remain reproducible and privacy-safe. Vulnerabilities must be reported privately according to [`SECURITY.md`](./SECURITY.md), not through a public adapter issue.

## Agent Source Contract SOP

The Agent-ready source lane is a maintained product surface. Read [`agent-release.json`](./agent-release.json) and [`docs/AGENT-READY-SOURCE-RELEASE.md`](./docs/AGENT-READY-SOURCE-RELEASE.md) before changing `.agents/`, `.claude/`, or `scripts/agent/`.

1. Keep `agent-release.json`, its schema, package scripts, lifecycle scripts, and both Skill bodies aligned. Bump the contract/Skill version together for an incompatible interface change.
2. Preserve explicit-only invocation. Opening the repo must never launch code or install anything.
3. Keep project-local actions separate from host changes. Lifecycle scripts must not install/uninstall host tools or global packages, elevate privileges, modify `PATH`/profiles/security settings, or perform automatic rollback.
4. Preserve one-object JSON stdout, documented exit codes, current-run READY evidence, and identity-verified stop behavior. Process creation alone is not readiness.
5. Update side-effect and privacy declarations whenever a script writes a new path, uses a new shared cache, or accesses new application data.
6. Keep Codex and Claude Skill instruction bodies synchronized; only tool-specific frontmatter/metadata may differ.
7. Run `pnpm agent:verify`, `node scripts/agent/launch.mjs --dry-run --json`, and `pnpm verify`. CI reruns the contract tests on Windows, macOS, and Linux.
8. Do not add Docker, an embedded agent runtime, daemon, installer generation, credential access, log upload, or host package-management behavior to this lane.
