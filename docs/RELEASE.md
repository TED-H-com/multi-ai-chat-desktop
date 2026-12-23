# Release Ritual

> Project status: **feature-frozen after the AI-Sister commemorative edition**. Later releases are reserved for provider compatibility, security, build-breakage, and release-critical fixes.

Releases are tag-driven. You push a version tag; the `Release` workflow runs on Windows, macOS,
and Linux, repeats `pnpm verify` and `cargo test --locked`, builds the bundles, and creates a
**draft** GitHub Release pinned to the tagged commit with the four platform artifacts plus
`SHA256SUMS.txt`. You review the draft and click **Publish release** by hand when ready. The
pipeline never creates tags and never auto-publishes.

Formatting (`cargo fmt --check`) and `cargo clippy --locked --all-targets -- -D warnings` run in the
`CI` workflow on every pull request and on `main`, not in the `Release` workflow. Tag only a commit
whose `CI` run is green.

Example:

```sh
git tag -a v1.0.1 -m "v1.0.1: fix macOS Gatekeeper packaging"
git push origin v1.0.1
```

Follow this strict publication order so the live GitHub Pages site (`pages.yml` deploys `site/` on
every push to `main`) never links to an unpublished draft:

1. Push the `v*` tag on the verified release commit.
2. Wait ~10-20 min for the `Release` workflow to build the draft GitHub Release.
3. Verify the four attached platform artifacts (Windows `.exe` and portable `.zip`, macOS `.dmg`,
   Linux `.AppImage`) and `SHA256SUMS.txt` checksums, and complete the smoke checks below.
4. Click **Publish release** on GitHub.
5. **Only after** the release is published, merge the `README*.md` and `site/` update that points
   download links and release notes at the new version.

To scrap a build or remove a wrongly pushed tag before re-tagging, delete the draft Release on
GitHub and delete the remote tag (plus your local tag):

```sh
git push origin :refs/tags/<tag>
git tag -d <tag>
```

Nothing is public until you publish the draft.

## Version From Tag

The release workflow runs only for `v*` tag pushes. It strips the leading `v` and injects that version into `package.json` and `src-tauri/tauri.conf.json` inside the CI checkout before `pnpm tauri build`. The repository keeps development metadata at `0.0.0`; release builds receive their real version from the tag.

## What CI Produces

- Windows: NSIS setup `.exe` and a portable `.zip`.
- Linux: `.AppImage`, built on the pinned `ubuntu-24.04` runner. An AppImage needs at least the glibc of the system that built it, so a newer runner image would drop Ubuntu 24.04 and Debian 13. The bundle also carries its own `libwayland-client`; see the Linux AppImage entry in [`COMPATIBILITY.md`](./COMPATIBILITY.md) before changing the image.
- macOS: ad-hoc-signed `.dmg`; CI mounts it and strictly verifies the embedded `.app` signature.
- Checksums: `SHA256SUMS.txt` covering the four release artifacts.

Portable Windows builds include a `PORTABLE` marker next to the app `.exe`. Portable mode hides the in-app updater UI (the Settings update section is not shown), so portable users update by downloading a newer release from GitHub Releases manually. Installed (non-portable) users can use Settings -> Check for updates to detect a newer release and open its download page.

## User Notes

- Windows artifacts are unsigned for now. SmartScreen may warn; users can choose More info -> Run anyway.
- Windows portable builds require the Microsoft Edge WebView2 Evergreen Runtime.
- macOS artifacts use Tauri's ad-hoc signing identity but are not notarized. After one launch attempt, users open System Settings -> Privacy & Security -> Security -> Open Anyway. The option is normally available for about one hour. `v1.0.0` must not be redistributed because it was emitted without a bundle signature.

## Final Verification

- Run `pnpm verify` (including `pnpm agent:verify`), `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`, `cargo clippy --manifest-path src-tauri/Cargo.toml --locked --all-targets -- -D warnings`, and `cargo test --manifest-path src-tauri/Cargo.toml --locked`.
- Validate `agent-release.json` against its schema, confirm both Skill bodies remain synchronized and explicit-only, and inspect `node scripts/agent/launch.mjs --dry-run --json` for zero writes. The source lane never installs host prerequisites or builds release artifacts.
- Confirm the default capability targets only `webviews:["main"]`, has no `windows` or `remote` entry, and the packaged control pane still supports update checks and export under the production CSP.
- Confirm remote adapter tests permit selector/timing changes inside bundled URL scopes and reject provider/login/match/SSO expansion.
- Update [`docs/COMPATIBILITY.md`](./COMPATIBILITY.md) with only evidence actually observed. CI packaging is not an end-user launch result.
- Before publishing, verify `SHA256SUMS.txt` and smoke-test Windows artifacts. On Apple Silicon, confirm first launch plus all four default provider logins; specifically require Grok to leave Cloudflare verification with the release candidate. Also exercise the optional experimental Meta AI standby in Settings: swap one default provider to Meta AI, confirm exactly four active providers remain enforced, check honest in-pane guest/login composer status, and confirm swapping back preserves every local provider profile. Linux remains CI-only until a real-device report is recorded.

## Frozen Distribution Policy

- The final identifier is `com.tedh.multiaichat`.
- GitHub Releases remains the update channel. The app may check for a newer release and open its page, but it does not download or install updates itself.
- The repository tag also carries the Agent-Ready Source Release manifest and Skills, but they launch only `tauri dev` from a trusted checkout. They are not a packaged artifact, container, updater, or host-tool installer. See [`AGENT-READY-SOURCE-RELEASE.md`](./AGENT-READY-SOURCE-RELEASE.md).
- Windows Authenticode signing, macOS Developer ID/notarization, updater manifests, and a separate package-manager distribution program are closed scope, not active roadmap items. Ad-hoc macOS signing is a required packaging-integrity baseline, not an identity/notarization program.
- Every release tag must point at a commit whose `CI` run passed (`pnpm verify`, `cargo fmt --check`, and cross-platform `cargo test --locked` and `cargo clippy --locked --all-targets -- -D warnings`), and must pass the three-platform `Release` workflow, which attaches the four artifacts plus `SHA256SUMS.txt` to a commit-pinned draft Release, before its draft is published.
