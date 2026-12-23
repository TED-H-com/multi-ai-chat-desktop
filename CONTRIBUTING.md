# Contributing

Before opening a pull request, read [`SECURITY.md`](./SECURITY.md) and the current evidence in [`docs/COMPATIBILITY.md`](./docs/COMPATIBILITY.md). Never attach cookies, tokens, account data, conversation text, provider HTML, or local profile files.

## Adapter PR SOP

`pnpm verify` and CI run [`scripts/check-adapters.mjs`](./scripts/check-adapters.mjs). It validates bundled `adapters/<provider>.json` files against `adapters/schema.json` and compares selected fields with hard-coded expectations. The checker does not read [`docs/SPEC.md`](./docs/SPEC.md). Maintainers keep the checks in sync with the normative seed tables in §5.1 and §5.2.

Follow these steps for selector or timing updates.

1. In the provider pane header, click **⋯** (accessible name “More provider actions”) and choose **Report**. In v1.9.9 the provider page covers this menu in **Real page** view, so on Windows and macOS click **Text** in the pane header first. Report needs a loaded page that is not reported as blocked, for example by a security check; otherwise the app says it couldn't prepare the report, and you can fill out the **Adapter broken** form by hand. Review the **Report preview**. If **Actionable selector failure** lists a field, click **Open GitHub issue** to open a new issue prefilled with the report. If the button is disabled, or the preview still says “Couldn't open the GitHub issue” after a retry (for example because the report is too long for a link), fill out the **Adapter broken** form by hand. You can also open a pull request with the reviewed report and proposed selectors.
2. Agree on the change with the maintainer. **Check the built-in selectors before increasing `adapterVersion`.** [The engine](./injected/engine.ts) supplies the following selectors only for specific adapter versions. Increasing any of these four bundled versions by 1 disables the corresponding additions, even for a timing-only change.

   | Provider | Adapter versions | Bundled | What the engine adds |
   |---|---|---|---|
   | Grok | v7–v8 | v8 | Textarea selectors for input and login. The engine checks `chat-stop-button` first when stopping and also uses it to detect login and thinking. |
   | ChatGPT | v7–v9 | v9 | Extra send selectors. Version 9 also adds response and stop selectors. |
   | Meta AI | v3 | v3 | Input and login selectors for the `composer-input` field once the page loads it. |
   | Claude | v5–v6 | v6 | Selectors for transcript and reply bodies that the JSON does not already list. The engine prefers the whole transcript over nested reply fragments. |

   See `effectiveAdapter` and `visibleStopButton` for the exact selectors. Copy any you still need into the adapter JSON. Retest activity detection on Grok and ChatGPT. For Claude, test replies that mix prose and code. Copying selectors alone cannot preserve the engine's preference for the whole transcript.

3. Increase `adapterVersion` by 1. Update `adapters/<provider>.json`, the expected values in `scripts/check-adapters.mjs` and the table in `docs/SPEC.md` §5.1 (or §5.2 for `meta`) together. Keep `schemaVersion` unchanged unless parser compatibility changes. Preserve the following behavior.

   - Grok uses the last visible input in document order. Meta AI uses the first usable input. Other providers use the first match in selector order.
   - Send searches the nearest form, fieldset or composer container before the document. The engine checks whether the chosen button is disabled separately.
   - Stop uses the first visible match.
   - Login, logged-out and thinking detectors require a visible match that passes any text filters. Challenges take precedence. Meta AI checks for a usable composer. Other providers check logged-out detectors before login detectors.
   - The engine joins `responseSelectors` into one query and reads response groups from newest to oldest. It skips user messages and likely prompt echoes. Broad selectors can still capture unrelated content.
   - Only ChatGPT uses the current user message as an anchor. When the engine finds it, it reads only groups after that message. Without an anchor, the engine uses the page state before sending to filter out old replies while a reply is pending. ChatGPT must also show signs of generation before the engine can read without an anchor.

4. Keep `urls.app`, `urls.login`, `urls.match`, and `urls.ssoMatch` inside the URL scopes bundled with the installed app. New or broader scopes require an app release and security review; remote hot updates are rejected if they expand them.
5. Smoke-test login, prompt insertion, automatic send, completion detection, response capture, and new-session behavior. Check image-only completion when supported.
6. Once the synchronized seed update is in place, run `pnpm verify` and `cargo test --locked --manifest-path src-tauri/Cargo.toml adapters::tests`. Pull requests that change only `adapters/**` also run the frontend (`pnpm verify`) and cross-platform cargo (`cargo test` and `cargo clippy`) jobs in CI.

The catalog is frozen at `chatgpt`, `claude`, `gemini`, `grok` and `meta`. Exactly four are active, with Meta AI as the default standby. Adding a provider or changing the active count is [outside the maintenance scope](./docs/PLAN.md). Either change would require a new product decision and coordinated adapter, host, UI, test and security review work.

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
