# Notices

Multi-AI Chat Desktop is distributed under the [MIT License](./LICENSE). The AI-Sister commemorative theme artwork is the exception: it is included and redistributed with the rights holder's permission for this project and is not offered for independent reuse under the MIT License. See [`src/assets/themes/ai-sister/NOTICE.md`](./src/assets/themes/ai-sister/NOTICE.md).

Portions of this project adapt MIT-licensed ideas or implementation patterns from:

- [`TED-H-com/multi-ai-chat`](https://github.com/TED-H-com/multi-ai-chat)
- [`tony1223/better-agent-terminal`](https://github.com/tony1223/better-agent-terminal)

## Upstream review on 2026-12-29

The desktop engine adapts provider controls and Markdown handling from [multi-ai-chat at 92bf7c2](https://github.com/TED-H-com/multi-ai-chat/commit/92bf7c2f53a23c5753bfedc762482ad8eb836209), including [localized ChatGPT composer labels](./injected/chatgptLabels.ts) (Copyright (c) 2026 Theodore Huang, [MIT License](./LICENSE)). Desktop profiles, native navigation and permissions remain separate from the extension.

[better-agent-terminal at 4b92c43](https://github.com/tony1223/better-agent-terminal/commit/4b92c4352b0099750d704ea5e5b22c338913ee20) manages CLI runtimes and their models. Desktop uses signed-in provider pages and keeps model selection on those pages. Neither reference is a vendored dependency.
