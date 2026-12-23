## Summary

- What changed and why?
- Which provider, workflow, platform, or security boundary is affected?

## Validation

- [ ] `pnpm verify`
- [ ] `cargo fmt --manifest-path src-tauri/Cargo.toml -- --check` when Rust changed
- [ ] `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` when Rust changed
- [ ] Relevant manual smoke steps are listed with platform and app/adapter versions
- [ ] No cookies, tokens, account data, conversation text, provider HTML, or local profile files are included

## Adapter changes

Complete this section when `adapters/*.json` changes.

- [ ] I changed adapters only for the affected providers. After agreeing on the change with the maintainer, I updated their expected values in `scripts/check-adapters.mjs` and their entries in `docs/SPEC.md` §5.1 (or §5.2 for `meta`).
- [ ] `adapterVersion` increased
- [ ] I preserved provider-specific input, send, stop, detector and response-selection behavior
- [ ] URL fields do not expand provider, login, match, or SSO scope without an app release and security review
- [ ] Login, prompt insertion, automatic send, completion detection, response capture, and new-session behavior were smoke-tested
- [ ] Image-only completion was checked when the provider supports image generation
