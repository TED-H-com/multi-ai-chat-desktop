# Multi-AI Chat Desktop

[English](./README.md) · [繁體中文](./README.zh-TW.md) · **日本語** · [Deutsch](./README.de.md)

一度質問するだけで、ログイン済みの4つのAI Webセッションが回答し、レビューし、反論しながら結果を磨きます。**ChatGPT、Claude、Gemini、Grokが引き続きデフォルトで、Meta AIはSettingsで選べる実験的な5番目のスタンバイです。** Multi-AI Chat Desktopは、4つのチャットを横に並べただけではない、Tauri 2製のマルチAIワークフローハブです。

[**公式サイトを見る →**](https://ted-h-com.github.io/multi-ai-chat-desktop/?lang=ja) · [v1.9.9をダウンロード](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9) · [すべてのリリース](https://github.com/TED-H-com/multi-ai-chat-desktop/releases) · MIT · APIキー不要 · アナリティクスなし

> このアプリは、普段利用しているプロバイダーのWebページを自動操作します。プロバイダー側のUI変更でアダプターが一時的に動かなくなる場合があり、自動操作には各サービスの利用規約が適用されることがあります。利用権限のあるアカウントとコンテンツだけを使用してください。ログイン、契約、年齢、利用上限、セキュリティ確認を回避する機能はありません。

> **プロジェクト状況：** 6プリセット、基盤となる5ワークフローモード、snapshot／replay、任意のAI-Sister 記念版は引き続き機能凍結です。今回の更新では、ChatGPTとClaudeの回答取得と停止・タイムアウト時の動作を修正し、ローカル履歴の保護とadapter更新時の制限を強化しました。

## まずインストール

現在の安定版は[**v1.9.9ダウンロードページ**](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)から入手できます。

| プラットフォーム | ダウンロード | 初回起動時の注意 |
|---|---|---|
| **Windows 10/11 x64** | `x64-setup.exe` またはportable `.zip` | 署名されていないため、SmartScreenの警告が出る場合があります。通常WebView2は導入済みで、ない場合はインストーラーが取得できます。 |
| **macOS Apple Silicon** | `aarch64.dmg` | Ad-hoc署名済みですが、Appleのnotarizationは未実施です。Intel版はありません。初回は下記の手順に従ってください。 |
| **Linux x86_64** | `.AppImage` | `chmod +x Multi-AI*.AppImage` を実行してください。Ubuntu 24.04／Debian 13以降が必要です（AppImageはUbuntu 24.04上でビルドしています）。Ubuntu 26.04などの新しいディストリビューションでウィンドウが空白のままになる場合は、起動コマンドの前に `LD_PRELOAD=/usr/lib/x86_64-linux-gnu/libwayland-client.so.0` を付けてください。 |

初回は各プロバイダーのpaneを開き、実際のプロバイダーページでログインします。認証情報とcookieはプロバイダーごとに分離されたローカルWebView profileに残り、Multi-AI Chat Desktopがパスワードを尋ねることはありません。macOSでは現在、各プロバイダーのペインがアプリ専用の単一のローカルWebKitデータストアを共有します（Safariや他のブラウザーとは別です）。プロバイダーごとのprofileディレクトリはWindowsとLinuxに適用されます。

実験的なMeta AIでは、ゲスト、メール／携帯、またはFacebook／Instagramのログインを**Metaペイン内**で完了してください。別のブラウザでログインしても、隔離されたapp profileには戻りません。

### macOSでの初回起動

1. 古い `v1.0.0` があれば削除し、現在のDMGを開いてアプリを「**アプリケーション**」へ移動します。
2. 一度アプリを開こうとします。
3. 約1時間以内に「**システム設定 → プライバシーとセキュリティ**」を開き、「セキュリティ」までスクロールして「**このまま開く**」を選び、確認します。

Ad-hoc署名はbundleの完全性を守り、`v1.0.0` で発生した誤った「アプリが壊れています」判定を防ぎます。ただし、この例外を完全になくせるのはDeveloper ID署名とnotarizationだけです。管理対象Macでは利用者による例外指定が禁止されている場合があります。

Windows portable版にはアプリ内更新UIがありません。[GitHub Releases](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/latest)から手動で更新してください。インストール版は新しいリリースを確認してダウンロードページを開けますが、アプリ自身が更新をダウンロード／インストールすることはありません。

## v1.9.9 の更新内容

- **ChatGPTとClaudeの回答を取得** 両サービスの現在のレイアウトで回答を取得できます。Claude adapter v6は会話履歴形式の表示に対応しました。ChatGPTのログイン時のSentinel認証は同じペイン内で完了できます。
- **停止やタイムアウト後も回答を保持** Stopを押した場合やタイムアウトした場合は、途中まで受け取った回答にラベルを付けて残します。遅れて届いた回答が次のターンに混ざることはありません。
- **ローカル履歴を保護** まず会話全体を保存し、必要な場合にだけ空き容量を確保します。読み込めない履歴は空き容量があればバックアップし、読み込めない設定ファイルは置き換える前にバックアップします。
- **adapterの更新を制限** ダウンロード元は設定済みのHTTPS配信元に限り、サイズの上限は64 KiBです。更新によって移動を許可するURLの範囲は広がりません。配信元を変更すると、以前の配信元から取得したadapterのキャッシュは無効になります。
- **ページの走査時間を短縮** 完了済みの回答100件を再マウントした後の監視処理は、1回あたり前版の29.9ミリ秒から1.4ミリ秒に短縮しました。Claudeで過去の回答200件を再マウントした後の補助ポーリングは、1回あたり168.7ミリ秒から2.0ミリ秒に短縮しました。各ビルドをChromiumで9回ずつ測定した中央値で、ローカルのページ処理時間のみを示します。

エンジン、ブリッジ、ホストの修正を適用するには、デスクトップアプリを更新してください。インストール済みのv1.9.xでも、通常のadapter更新でClaude adapter v6を受け取れます。v1.9.9では、どのプラットフォームでもプロバイダーにログインした状態でのテストは行っていません。WindowsとApple Siliconでの手動テストも行っていません。

[v1.9.9 リリースノート](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.9)

## v1.9.8 の更新内容

- **ChatGPTの回答を保持** 対応するユーザーメッセージの要素がない場合でも、取得済みの有効な回答を送信確認エラーで置き換えません。過去の回答やプロンプトの反復は引き続き除外します。
- **Claudeの回答本文を取得** Claude adapter v5はCDS回答レイアウトに対応し、従来のselectorも保持します。ログイン済み実サイトでの再テストは未完了です。
- **次の回答を保護** 前のターンや再読み込み前のページから遅れて届いた確認やコールバックが、次の回答を消去・停止する問題を修正しました。
- **プライバシーと依存関係の保守** 診断のAPI keyフィールドをマスクし、脆弱な依存関係を更新しました。更新確認は現在のrepositoryを使用します。

エンジンとブリッジの修正にはデスクトップ更新が必要です。adapterの更新だけでは適用されません。WindowsとApple Siliconの起動・ログイン再テストは未完了です。

[v1.9.8 リリースノート](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.8)

## v1.9.6の主な変更

- **ChatGPTのChat/Workレイアウト。** 一部のChatGPTアカウントでは、会話を追うためにアプリが使っていた目印がない、より新しいページレイアウトになります。アプリはメッセージバブルから送信を確認し、最終回答だけを読み、回答のアクション行が出るまで待ってから完了します。自分のメッセージ上のコントロールは、完了した回答には数えません。
- **未ログインのGrokはSign inを表示する。** 匿名のgrok.comはSign in／Sign upをリンクとして表示し、送信ボタンも残るため、ペインは以前Readyと表示していました。今はホームページでも、送信後のGrokのサインアップpaywallでも、Sign inと表示します。
- **ChatGPTの新しいcomposer。** ChatGPTのProseMirror composerは、入力とReadyのために認識されます。
- **置き換わったページはstepを失敗させる。** providerを待っているstepは、そのproviderのページが途中で置き換わると失敗し、timeoutまで静かに待たなくなります。検出は新しいbootIdです。promptは置き換わったページへ再送しません。元の送信が届いていた場合、再送は二重送信になり得るためです。
- **composer fillを計測する。** 付帯の `STATUS_REPORT` フィールド `fill`、`fillChars`、`fillMs` が載せるのは文字数だけです。prompt本文はpayloadにもevent logにも入りません。
- **ChatGPTの返信がアプリに届く。** ChatGPTがあなたのメッセージを折りたたまれたturnに置き換えると、captureが固定していたanchorはページから離れます。Captureは採用済みのanchorを保持し、離脱したanchorは無視し、生成を観測した後はanchorのない返信も読めます。画面上で完了した返信は、step timeoutを待たなくなります。
- **Metaの送受信を確認。** v1.9.3のWindows実行で、Meta AIを通じてRoundtableの発言を2件完了しました。Stop、new-session reset、profile persistenceは未検証のままです。
- **Metaログインを認識。** 表示されて編集できる入力欄があればログイン済みです。ログインボタンやinertな欄が残っていても同じです。
- **Metaログインはペイン内。** Facebook／Instagramのログインはアプリ内で完了します。別のブラウザでログインしても、隔離されたMeta profileには戻れません。
- **Grok Heavy再開時のタイマー。** stopが復元して生成が続き、中間回答のテキストが変わらない場合、古い静穏タイマーを取り消して生成終了を待ちます。
- **任意のMeta AIスタンバイ。** 選択肢は5、同時に有効なのは4つ。従来の4つがデフォルトのまま、Settingsで1つだけ入れ替えできます。Profileは保持され、roleとtargetsは現在の4つに修復されます。
- **Portraitと診断。** Meta AI専用のportraitがあります。Event logとdebug bundleはpromptや返信を保存せず、Meta AIとして表示します。

詳細は[リリースノート](https://github.com/TED-H-com/multi-ai-chat-desktop/releases/tag/v1.9.6)をご覧ください。

## Desktopとブラウザー拡張のどちらを選ぶ？

| | **Desktop（このrepo）** | [**ブラウザー拡張**](https://ted-h-com.github.io/multi-ai-chat/?lang=ja) |
|---|---|---|
| 最適な用途 | 完全なガイド付きworkflow、実プロバイダーのfocus表示、local session、snapshot／replay、ローカルテキストファイル | Chromeと既存のプロバイダータブ内で軽量に利用 |
| 実行方式 | プロバイダーごとに独立したローカルprofileを持つTauriアプリ（macOSはアプリ内で共有の単一データストア） | Chrome Side Panelと通常のブラウザータブ |
| インストール | Windows、Apple Silicon macOS、Linux向けrelease | [Chrome ウェブストア](https://chromewebstore.google.com/detail/multi-ai-chat/nomhpmmhkmolkmpkjfeainjoifkipdah)、承認済みアップデートは自動適用 |
| 共通する核 | APIキー不要、実際のログイン済みWebページ、複数プロバイダー連携 | APIキー不要、実際のログイン済みWebページ、複数プロバイダー連携 |

専用ワークスペースと完全なローカルworkflow機能が必要ならDesktop、すべてをChrome内で完結したいなら拡張版が適しています。

## Desktop版に含まれるもの

- **1つの質問から連携した回答へ。** 選択したプロバイダーへ並列送信するか、構造化workflowで割り当て済みrole間に結果を受け渡します。
- **信頼性の高いバックグラウンド自動操作。** Focusしていないprovider paneも動作し、直前の完了直後に拒否された送信は1回再試行、恒久的な失敗は明示します。
- **会話中心のワークスペース。** Transcriptを画面全体へ拡大でき、provider chipで実ページと現在の読書位置を識別できます。
- **6プリセット、5つの安定モード。** Free、Debate、Consult、Coding、Roundtableと、凍結済みruntime上に追加されたBrainstorm presetです。
- **Roleを設定可能。** 4-roleの初期設定ではChatGPT、Claude、Gemini、Grokを1回ずつ使います。順次roleは同じプロバイダーを再利用できますが、並列roleは別々である必要があります。
- **任意のMeta AIスタンバイ。** Settingsでデフォルトのproviderを1つだけ入れ替えできます。Profileは保持され、roleとtargetsは有効な4つに修復されます。
- **ローカルで会話を継続。** 新しい会話を始めるか、このPCだけに保存された最大30件のtranscriptを再開できます。再開後のfollow-upには同じsessionの限定的な文脈だけが渡ります。
- **読みやすく忠実な出力。** 安全なsemantic Markdownで見出し、ネストしたlist、link、quote、fenced code、数式source、横scroll可能なtableを保持します。ChatGPTの画像のみの回答も完了できます。
- **再現可能な作業。** Opt-in snapshotと固定済みprivacy tier、replay、checkpoint、Markdown export、provider診断、重複除去された2,000件のin-memory logを利用できます。
- **UI言語と回答言語を分離。** UIはEnglish、繁體中文、日本語、Deutschに対応。回答言語Autoは明示指定、現在の質問、会話の順に従い、UI言語は最後のfallbackにだけ使います。
- **AI-Sister 記念版。** 任意のキャラクターテーマ（標準4キャラクターとMeta AIのポートレート）はアプリ所有のUIだけを装飾し、第三者のprovider pageを変更しません。
- **Agent-ready source launch。** 明示的なCodex／Claude Code repo Skillで、installerをbuildせず前提条件を監査し、ローカルsource appを起動できます。

## Workflows

| プリセット | 流れ | 適した用途 |
|---|---|---|
| **Free** | 選択したAIが並列回答 | すばやい比較と画像prompt |
| **Debate** | 賛成 → 反対 → 判定 → 統合 | 意思決定や主張のstress test |
| **Consult** | 2つの独立回答 → Review → 最終回答 | 調査とsecond opinion |
| **Coding** | 仕様 → Reviews → v1 → Tests → v2 → Acceptance → Final | 構造化されたソフトウェア計画とreview |
| **Roundtable** | 5ラウンド × 4席 = 20件の発言 | 難しい問いを対立も含めて慎重に収束 |
| **Brainstorm** | 12ラウンド × 4つの交代席 = 48件、5段階 | 全文脈を使う発想、バランスのよい案、具体的な実験 |

構造化workflowは開始前に必要な全roleを確認します。利用できないプロバイダーがあれば、その名前を示し、open／login、role再割り当て、別modeへの切り替えを案内します。暗黙のプロバイダー置換はしません。通常の構造化workflowは継続するprovider errorで停止し、Brainstormだけは再試行・スキップ・キャンセルの明示選択まで一時停止します。

Brainstormは意図的に最も重いpresetです。有効な4つのprovider sessionをすべてログイン済みにし、約 **45〜90分** を見込んでください。48件の復旧経路には自動テストがあります。v1.9.6では実アカウントによるChatGPT↔Grokの遅いハンドオフ確認は新たに実施していません。

Workflow完了後は画面下のcomposerから同じapp conversationを続けられます。文脈を一新する場合は「**新しい会話**」を選んでください。

## プライバシーとセキュリティ

- APIキー、Multi-AI Chatアカウント、telemetry、analytics、独自の会話backendはありません。
- Promptは選択したprovider pageへ直接送られます。各providerは自身のpolicyに従って受信・処理します。
- Providerごとのcookieとbrowser profileはローカルapp dataに留まり、snapshotや診断へコピーされません。
- Remote provider webviewは信頼しないcontentとして扱われ、**Tauri権限は0**です。App commandを呼べるのはbundled local control paneだけです。
- 任意のadapter updateはdata-only JSONで、schema検証され、app同梱のprovider／login／SSO URL範囲を拡張できません。
- Snapshotはopt-inでローカル保存され、既存の `metadata-only`、`hashes`、`prompt-text`、`full-local` privacy tierを使います。会話全文の自動uploadや共有channelはありません。
- Debug bundle、Markdown export、share／publishは利用者の明示操作でのみ実行されます。Adapter診断からはページ本文、入力値、cookie、storage、URL query／fragmentが除外されます。

脆弱性は [SECURITY.md](./SECURITY.md) に従って非公開で報告し、公開Issueへcookie、token、アカウント情報、会話、provider HTML、local profileを載せないでください。Provider自動操作のregressionは、アプリ内diagnostic previewを確認してから **Adapter broken** issue formで報告できます。

## 既知の制限と検証状況

- Provider siteは予告なく変わります。DOMやlogin flowの変更により、adapter更新まで自動入力、送信、完了検出が一時的に動かない場合があります。
- Provider account、契約、quota、地域、規約、security challengeはそのまま適用され、アプリは自動化も回避もしません。Claudeはaccount login必須、GeminiのGoogle `/sorry` blockはsystem browserの案内が必要な場合があり、Grok challengeはpane内で手動完了する必要があります。
- **Windows x64** はpackaged launchの検証実績がありますが、未署名artifactがSmartScreenを表示する場合があります。
- **macOS Apple Silicon** は部分検証です。DMGはad-hoc署名済み・notarize未実施です。以前の実機報告ではアプリを開きChatGPT、Claude、Geminiへloginできましたが、GrokはCloudflareで停止しました。現在のGrok復旧もApple Siliconでlive retestが必要です。Intel artifactはありません。
- **Linux x86_64** はCI packagingのみ検証済みで、maintainerによる新しい実機起動報告はありません。
- v1.9.6の変更は自動テストのカバーのみで、live再テストしていません。Chat/Workアカウントは用意できず、ログイン済みのGrokページもliveで記録していません。次のlive確認は、Chat/Workアカウントがpromptを1件自動送信することと、ログイン済みのGrokペインがReadyのままであることです。インストール済みアプリは2026-09-30以降、adapter update（起動時と6時間ごと）を通じてGrokとChatGPTのadapter更新を受け取ります。ただしChatGPT Chat/Workのengine変更にはv1.9.6が必要です。providerのengineが無言または固まり、ページが置き換わらない場合、そのstepはこれまで通り10分の非活動ウィンドウと60分の絶対上限まで待ちます。Metaは `inputStrategy: "default"` のままです。Metaのstop、new-session reset、profile persistenceは未検証のままで、Grok Heavyは実行していません。以前のWindows packaged launch証拠、以前のApple SiliconでのChatGPT／Claude／Gemini login報告（GrokはCloudflareで停止）、LinuxのCI packagingのみ、が現在の記録です。v1.9.6に新しいWindows、macOS、Linuxの起動チェックはありません。
- Meta AIのゲスト、メール／携帯、またはFacebook／InstagramログインはMetaペイン内で完了する必要があります。別のブラウザでログインしてもappには戻れません。
- Snapshot／replay／checkpointは既存互換性だけを保守します。実験的なMeta AIスタンバイ以外に、marketplace、graph editor、さらなるprovider追加、新persistence schema、組み込みterminal agent、telemetry、Developer ID／notarization program、self-updaterを追加する予定はありません。

根拠は[互換性マトリクス](./docs/COMPATIBILITY.md)をご覧ください。CIや自動テストを、実際のprovider accountやdesktop deviceを操作した証拠として扱うことはありません。

## CodexまたはClaude Codeからsource起動

このrepoを開く／cloneするだけでコードが実行されることはありません。Source launchでは、信頼したcheckout、JavaScript dependency lifecycle scripts、Rust build scripts／procedural macrosが実行されるため、先にrepoをreviewしてください。

Repoには明示的に呼び出す2つのlocal Skillがあります。

- Codex：[`.agents/skills/launch-multi-ai-chat/SKILL.md`](./.agents/skills/launch-multi-ai-chat/SKILL.md)：local Codex app／CLI／IDE taskで `$launch-multi-ai-chat` を実行。
- Claude Code：[`.claude/skills/launch-multi-ai-chat/SKILL.md`](./.claude/skills/launch-multi-ai-chat/SKILL.md)：local graphical Claude Code sessionで `/launch-multi-ai-chat` を実行。

Skillが行えるのはlocked project dependencyのinstall、generated codeのbuild、`tauri dev` の起動だけです。Host toolchain／global packageのinstall・remove、`PATH`／security settingの変更、release installerのbuild、provider credentialの読み取り、receiptのupload、host変更のrollbackは行いません。Remote／cloud agentはあなたのPCにGUIを表示できず、Docker laneは意図的に用意していません。

共通の前提条件は **Node.js ^22.13.0 || >=24.0.0**、pnpm／Corepack、stable Rust、[Tauri 2の各platform prerequisites](https://v2.tauri.app/start/prerequisites/)です。最初のRust buildには数分かかる場合があります。Versioned contractは [`agent-release.json`](./agent-release.json) と [`docs/AGENT-READY-SOURCE-RELEASE.md`](./docs/AGENT-READY-SOURCE-RELEASE.md) にあります。

## 開発

control pane のアーキテクチャは3つの主要モジュールに分かれています。詳細な仕様、パラメーター型、利用例は [API リファレンス](./docs/API_REFERENCE.md) を参照してください。API リファレンスの例は `src/` 直下で動作するモジュールを前提としています。

### 1. Host API (`src/host`)
`host` モジュールは React フロントエンドと Tauri バックエンドをつなぐ型安全なプロキシであり、`invoke` と `listen` の呼び出しを許可された**唯一**のモジュールです。
- webview のライフサイクル（作成、破棄、表示、非表示、ドック配置）を制御します。
- provider へ直接コマンドを送出します（例：`host.provider.send`、`host.provider.fill`、`host.provider.newSession`）。
- Tauri 経由でローカルの `settings.json` から設定を読み取ります。

### 2. Automation Bridge (`src/bridge`)
`bridge` モジュールは内部メッセージバスと、分離された provider webview との非同期通信を管理します。
- ネイティブの `document.title` イベント（軽量な `STATUS_REPORT` ヒント）を取り込みます。
- ポーリング機構（`startBridgePull`）を実行し、コールバック経由で正式なペイロード（`RESPONSE_CHUNK` と `RESPONSE_DONE`）を取得します。
- 埋め込まれた言語ポリシーを除去して後続の prompt を保護しながら、React 内部の状態更新を安全に配信します。

### 3. Workflow Engine (`src/workflow`)
`workflow` モジュールは `runWorkflow` とその基盤であるグラフベースの実行エンジンを通じて、複数 provider 間の連携を統括します。
- 直列または並列の依存チェーン（Free、Debate、Consult、Coding、Roundtable、Brainstorm）を厳密に実行します。
- 自動ターンの間に任意の手動確認 checkpoint（`FILL_DRAFT`）を挟むことができます。
- 再実行（Replay）用に `ExecutionSnapshot` を記録し、任意の永続化が有効な場合のみ秘匿化済み snapshot をディスクへ書き込みます。

```sh
corepack enable # pnpmがない場合のみ
pnpm install --frozen-lockfile
pnpm verify
pnpm tauri dev
```

よく使うlifecycle check：

```sh
node scripts/agent/doctor.mjs --json
node scripts/agent/launch.mjs --dry-run --json
node scripts/agent/launch.mjs --wait --timeout-ms 600000 --json
node scripts/agent/status.mjs --json --lines 80
node scripts/agent/stop.mjs --json
```

Source appがreadyであることを示すのは、現在runのidentity検証済み `[MAC_AGENT] READY control-pane` markerだけです。Runtime stateとbefore／after audit receiptはgitignored `.agent-runtime/` にだけ残り、自動uploadされません。`pnpm tauri build` は現在のplatform向けpackageを作成します。

動作を変更する前に[仕様](./docs/SPEC.md)、[アーキテクチャ](./docs/ARCHITECTURE.md)、[リリースガイド](./docs/RELEASE.md)、[source-launch contract](./docs/AGENT-READY-SOURCE-RELEASE.md)、[contributing guide](./CONTRIBUTING.md)を読んでください。Adapter変更はschemaとURL boundaryを維持する必要があります。

## プロジェクトと謝辞

Multi-AI Chat Desktopは **Ted Huang／TED-H**（[TED@TED-H.com](mailto:TED@TED-H.com)、[ted-h.com](https://ted-h.com)）が制作し、[AI-Sister.com](https://ai-sister.com)がスポンサーを務めるMITソフトウェアです。記念版artworkはこのプロジェクト専用の許諾で収録され、ソフトウェアのMIT Licenseで独立利用できるものではありません。[artwork notice](./src/assets/themes/ai-sister/NOTICE.md)をご確認ください。

コントリビューターへの感謝：

- [Rumi-3653](https://github.com/Rumi-3653) は [#78](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/78) でChatGPT v7 logged-out detector修正を提供しました。
- [George Ku（`@ufgeorge`）](https://github.com/ufgeorge) は [#80](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/80) でprovider上限によるBrainstorm中断を報告し、v1.8.6の復旧flowにつながりました。
- [Dave Tseng（`@DaveTseng2019`）](https://github.com/DaveTseng2019) は `v1.3.1` のoverlay信頼性修正、[#10](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/10)・[#11](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/11)・[#12](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/12)での詳細な再現と初期案、[#14](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/14)のserializer regression test、[#39](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/39)・[#40](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/40)のGrok challenge／focus stage改善、[#51](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/51)の全幅transcript／scroll連動provider focusに貢献しました。
- [CE Lin（`@ChingEnLin`）](https://github.com/ChingEnLin) は [#41](https://github.com/TED-H-com/multi-ai-chat-desktop/issues/41) のprovider status報告と、[#42](https://github.com/TED-H-com/multi-ai-chat-desktop/pull/42) のChatGPT・Gemini・Grok adapter修正に貢献しました。
- 再現可能な報告とsanitized debug logを共有したWindows／macOSユーザーの協力により、初回起動package、provider自動操作、session continuity、release verificationが改善されました。

凍結済みmaintenance scope内のIssueとPRを歓迎します。再現可能な非security bugとmaintenanceに関する質問は [GitHub Issues](https://github.com/TED-H-com/multi-ai-chat-desktop/issues)をご利用ください。
