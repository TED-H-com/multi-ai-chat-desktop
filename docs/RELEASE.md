# Release Ritual

> Project status: **feature-frozen after the AI-Sister commemorative edition**. Later releases are reserved for provider compatibility, security, build-breakage, and release-critical fixes.

Push a version tag to start the `Release` workflow. On Windows, macOS and Linux, it runs
`pnpm verify` and `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib`, then builds
the bundles. It creates a **draft** GitHub Release pinned to the tagged commit and attaches
the build artifacts and `SHA256SUMS.txt`. The workflow never creates tags or publishes the draft.

The `CI` workflow checks Rust formatting and runs Clippy on pull requests and pushes to `main`.
The `Release` workflow skips these checks. Tag only a commit whose `CI` run passed.

Example:

```sh
git tag -a v1.0.1 -m "v1.0.1: fix macOS Gatekeeper packaging"
git push origin v1.0.1
```

`pages.yml` deploys `site/` on pushes to `main` that change `site/**` or `.github/workflows/pages.yml`.
You can also trigger it manually. Follow this order to keep the site from linking to an unpublished release.

1. Push a valid version tag (see [Version From Tag](#version-from-tag)) on the verified release commit.
2. Wait for all three platform builds and the draft release job to finish.
3. Confirm that the draft contains all four downloads (Windows setup `.exe` and portable `.zip`,
   macOS `.dmg` and Linux `.AppImage`). Verify each file against its entry in `SHA256SUMS.txt`.
   Complete the [manual checks](#final-verification) and record any maintainer waivers for skipped checks.
4. Click **Publish release** on GitHub.
5. **Only after** the release is published, merge the `README*.md` and `site/` update that points
   download links and release notes at the new version.

Keep the release commit at the tip of `main` until the draft exists. During v1.9.11 packaging, a workflow update landed on `main` and the subsequent draft requests returned HTTP 403. If that happens, check the tagged SHA, the three successful build jobs, the four checksums in the release job log and whether a draft already exists. A maintainer with release access can download the original artifacts with `gh run download <run-id>`, verify the digests and attach those same files plus `SHA256SUMS.txt` to a draft pinned to the original tag and SHA. Re-download all five assets and complete the same checks before publication.

To discard a draft before reusing its tag, delete the draft release on GitHub.
Replace `<tag>` below with the exact tag you want to delete from the remote and local repositories.

```sh
git push origin ":refs/tags/<tag>"
git tag -d "<tag>"
```

Pushing the tag makes it and its commit visible to repository readers. The release stays a draft until you publish it. The workflow uploads the same builds as run artifacts first. Anyone signed in to GitHub with read access to the repository can [download those artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) before publication.

## Version From Tag

Pushing a `v*` tag triggers the workflow. The version check accepts only `vX.Y.Z`, `vX.Y.Z-pre` or `vX.Y.Z-pre.<suffix>`. X, Y and Z are numbers. The suffix contains one or more ASCII letters, digits or hyphens. Examples include `v2.0.0-pre.1` and `v2.0.0-pre.rc-1`. Both `-pre` forms produce prereleases. A tag such as `v1.9.9-beta` triggers the workflow but fails validation.

The workflow strips the leading `v` and writes the version to `package.json` and `src-tauri/tauri.conf.json` in the CI checkout before `pnpm tauri build`. The repository keeps development metadata at `0.0.0`.

## What CI Produces

- Windows: NSIS setup `.exe` and a portable `.zip`.
- The `Release` workflow builds the Linux `.AppImage` on the pinned `ubuntu-24.04` runner (the `CI` workflow's Linux job runs on `ubuntu-latest` and builds no packages). The executable and bundled libraries determine the minimum glibc version. [`COMPATIBILITY.md`](./COMPATIBILITY.md) records the glibc 2.38 requirement and the v1.9.10 startup failure on Ubuntu 26.04. Starting in v1.9.11, the release job checks that the AppImage contains no copy of this library. Verify startup on Ubuntu 26.04 without a preload. Check older and newer distributions before changing the runner.
- macOS produces a `.dmg` containing an ad-hoc-signed `.app`. CI mounts the image and verifies the app signature with `codesign --verify --deep --strict`.
- `SHA256SUMS.txt` lists every `.exe`, `.zip`, `.dmg` and `.AppImage` file in the build artifacts. The workflow replaces spaces with dots in the listed filenames to match the release asset names. The checksum step fails if it finds no matching files. It does not check that there are exactly four.

Application updates are manual. Installed builds offer **Settings → Check for updates** to check GitHub and open the download page. The `PORTABLE` marker beside the Windows `.exe` hides that check. Portable users download the new ZIP from GitHub Releases. All builds still check for adapter updates automatically at startup and every six hours.

## User Notes

- Windows artifacts are unsigned. SmartScreen may warn. **More info → Run anyway** depends on device policy.
- The Windows installer can download WebView2 when needed. Portable builds require the Microsoft Edge WebView2 Evergreen Runtime to be installed.
- The macOS app is ad-hoc signed and unnotarized. After a launch attempt, check **System Settings → Privacy & Security** for **Open Anyway** if device policy permits it. `v1.0.0` must not be redistributed because it was emitted without a bundle signature.

## Final Verification

- Run `pnpm verify` (including `pnpm agent:verify`), `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings`, and `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib`.
- Validate `agent-release.json` against its schema, confirm both Skill bodies remain synchronized and explicit-only, and inspect `node scripts/agent/launch.mjs --dry-run --json` for zero writes. The source lane never installs host prerequisites or builds release artifacts.
- Confirm the default capability targets only `webviews:["main"]`, has no `windows` or `remote` entry, and the packaged control pane still supports update checks and export under the production CSP.
- Confirm remote adapter tests permit selector/timing changes inside bundled URL scopes and reject provider/login/match/SSO expansion.
- Before publishing, smoke-test both Windows artifacts. On Apple Silicon, confirm first launch and all four default provider logins. Verify that Grok clears Cloudflare verification with the release candidate. Record the results in [`docs/COMPATIBILITY.md`](./COMPATIBILITY.md). If the maintainer waives a check, record the waiver there instead, as for v1.9.10 and v1.9.11. CI packaging and container starts do not establish that the app launches on a user's desktop.
- In **Settings → Active AI providers**, choose a signed-in default provider as the **Standby provider**. Click **Save** to activate experimental Meta AI. Confirm that exactly four providers stay active. Check that the Meta AI pane reflects whether you can type a message as a guest or signed-in user. Set Meta AI back to standby and click **Save**. Reopen the original provider and confirm that you are still signed in and its local data is intact.
- Linux has CI packaging and recorded v1.9.11 AppImage starts under Xvfb on several distributions. A maintainer desktop launch report is still pending.
- On Linux, open the four default providers, switch one pane to **Real page** and resize the window. The provider page must stay inside its pane. In v1.9.8 and v1.9.9 the pages covered most of the window instead ([#159](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/159)). A start with a new profile opens no provider page, and logs do not show the layout, so check it on screen or with screenshots.

## Frozen Distribution Policy

- The final identifier is `com.tedh.multiaichat`.
- GitHub Releases remains the application update channel. The app can check GitHub for a newer release and open its page, but it never downloads or installs an application update.
- The repository tag also carries the Agent-Ready Source Release manifest and Skills, but they launch only `tauri dev` from a trusted checkout. They are not a packaged artifact, container, updater, or host-tool installer. See [`AGENT-READY-SOURCE-RELEASE.md`](./AGENT-READY-SOURCE-RELEASE.md).
- Windows Authenticode signing, macOS Developer ID/notarization, updater manifests, and a separate package-manager distribution program are closed scope, not active roadmap items. Ad-hoc macOS signing is a required packaging-integrity baseline, not an identity/notarization program.
- Tag only commits that passed `CI`, including `pnpm verify`, Rust formatting, and cross-platform Rust library tests and Clippy. See [Final Verification](#final-verification) for the commands. Publish only after the three-platform `Release` workflow passes and you verify all four downloads and their checksums on the commit-pinned draft.
