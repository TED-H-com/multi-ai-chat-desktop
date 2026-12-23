# Notices

Multi-AI Chat Desktop is distributed under the [MIT License](./LICENSE). The AI-Sister commemorative theme artwork is the exception: it is included and redistributed with the rights holder's permission for this project and is not offered for independent reuse under the MIT License. See [`src/assets/themes/ai-sister/NOTICE.md`](./src/assets/themes/ai-sister/NOTICE.md).

Portions of this project adapt MIT-licensed ideas or implementation patterns from:

- [`TED-H-com/multi-ai-chat`](https://github.com/TED-H-com/multi-ai-chat)
- [`tony1223/better-agent-terminal`](https://github.com/tony1223/better-agent-terminal)
- [`tauri-apps/tauri`](https://github.com/tauri-apps/tauri): the Linux webview container in `src-tauri/src/linux_webviews.rs` follows `tauri-runtime-wry` 2.14.0 (`src/window/linux.rs`, MIT or Apache-2.0)

## Upstream review on 2026-12-22

The desktop engine adapts provider page detection patterns from [multi-ai-chat at ed7953d](https://github.com/TED-H-com/multi-ai-chat/commit/ed7953d0d634caf148376e89a432222f32cc44b7). Desktop profiles, native navigation and permissions remain separate from the extension.

[better-agent-terminal at 4b92c43](https://github.com/tony1223/better-agent-terminal/commit/4b92c4352b0099750d704ea5e5b22c338913ee20) manages CLI runtimes and their models. Desktop uses signed-in provider pages and keeps model selection on those pages. Neither reference is a vendored dependency.
