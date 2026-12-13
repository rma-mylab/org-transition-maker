# #164 アカウント名変更対応：詳細設計

基準main: `7eaca1bb4b414591d2dcc11e6757fa8f47cf58b3`。管理 #163、阻害対象 #161。リスク3（CIの合否、正式配布の権限・承認・取得経路）。管理者は前倒し、別Issue/PR、詳細設計着手を承認済み。本設計は独立設計レビュー・実装承認待ちであり、実装は未着手。

## 1. 現状と影響範囲

- #161 run 49099232762（HEAD 1fc0c7ac67c9e24ee0da8f971a22a11376d5ea26）：関数・配布・依存監査・ブラウザ成功、証跡構造化/最終Summary失敗、軽量版なし。verification-report.cjs の metadata/validMeta/artifact は旧名を固定。新名では metadataValid=false となることをコードで確認。詳細artifact 16670097123の実summary未取得のため他の証跡異常の不存在までは断定しない。
- GitHub APIのリポジトリ情報：現行名 rma-mylab/org-transition-maker、repository ID 1480648367、owner ID 235097729。旧承認の実API author ID 235097729 と一致。
- 基準mainのtree（truncated=false）・主要な現行コード、workflow、テスト、案内文書を直接取得して確認。コード検索は0件だったため、その結果だけを棚卸し根拠としない。過去設計・版別マニュアル等は歴史的資料として扱い、一括置換しない。

| 対象 | 旧名依存・扱い |
|---|---|
| tests/ci/verification-report.cjs | metadata(83), validMeta(87), artifact(102)、candidateFor/prepare/summaryの同一性。現行名へ |
| tests/ci-report.test.cjs | finalState/実CLIのfixture、正常・異常系追加 |
| scripts/release-flow.ps1 | repo(15)、Download(74〜116)、VerifyPages(122〜142)、AssertManifest(160〜175)、実行context(234〜)、承認呼出し・取得・upload・出力 |
| scripts/release-contract.ps1 | Get-ReleaseApproval(167〜)、旧repo/recordedBy・実author ID |
| scripts/release.ps1 | 旧3/4添付の読取専用照合repo(50)。Prepare停止は維持 |
| tests/release-assets.test.ps1, tests/release-flow.test.ps1 | 承認・API/Pages/取得・書込制約のfixture |
| .github/workflows/{verify,release,pages}.yml | 現行workflowに固定旧名なし。既存環境変数・イベント、パス、権限、終端契約を維持。必要な試験以外変更しない |
| README.md, SECURITY.md, .github/ISSUE_TEMPLATE/config.yml, docs/USER_GUIDE.md | 現行Pages、Releases/固定名PDF、Issue、非公開報告先等 |
| AGENTS.md, docs/RELEASE.md, docs/chatgpt-development-environment.md | 現行導線・新規承認記録の表記。外部リポジトリ参照は正規移転先を確認できた現行リンクのみ更新。歴史的承認/固定SHAは維持 |
| org-transition-maker.html | 冒頭リポジトリ・LICENSE参照、操作ガイド末尾のURL文字列のみ。外部通信なし、ガイド文字数制限を維持 |
| docs/release-plan.json, docs/manual/manual-v200.md/.docx/.pdf, 旧版/過去計画、TESTING.mdの歴史的証跡 | 既存の承認計画・原本・歴史的記録は変更しない。次回配布計画で新名を採用。マニュアルの旧URLは流用判断時に扱う |

本体・変換HTMLの機能、保存/出力、schema7、版番号、旧タグ取得、旧履歴整理、外部リポジトリ改修は対象外。実装前に対象ファイルの残存旧名を再確認し、意図的に残す記録と現行動作上の参照を区別する。新たな重要な依存が見つかればレビュー/承認へ戻す。

## 2. 採用案：現行名＋安定IDの固定拘束

任意ownerや環境変数だけからAPI送信先を組み立てない。現行名を固定し、GitHubの安定IDも照合する。将来の改名では明示的な小規模修正を行う。単一管理者のリポジトリなので動的ディスカバリ、別サービス、PAT、共有設定ファイル、承認スキーマ全面改定は導入しない。
- 現行repo = rma-mylab/org-transition-maker、ID = 1480648367、owner ID = 235097729、現行承認記録名 = rma-mylab。
- Node側は同一スクリプト内の固定定数と共通identity判定、PowerShell側はrelease-contract.ps1内で固定定数を返す関数等の小さな共通定義を用いる。独立テストfixtureで期待値を固定し、実装定数から期待値をコピーしない。
- 既存の権限・信頼済みmain/タグ・実行HEAD・計画blob・実バイト・承認主体・run/attempt・取消・時系列・fail-closedを維持。現在の信頼済み実行環境での照合であり、任意コード実行者や管理者自身の悪意のある改変に対する証明ではない。

### 2.1 CI証跡・軽量版
- GitHub Actions既定の GITHUB_REPOSITORY、GITHUB_REPOSITORY_ID、GITHUB_REPOSITORY_OWNER_ID を完全一致で照合（文字列の10進ID、欠落/異常を拒否）。GITHUB_SERVER_URL は https://github.com の固定値に一致させる。外部API呼出しをCI証跡処理に追加しない。これらの既定変数が実runで得られることは最終CIで実証する。
- verification-summary.json のschemaVersion=1は維持し、metadataに repositoryId/ownerId/serverUrl を追加。validMetaは現行名とID・サーバーを要求。古いsummaryは歴史的資料として残し、新しいcandidateの入力にはしない。
- metadata、artifact、candidateFor/prepare/finalState/summaryの全段階で現行identityを照合し、記録metadataと実行envのrepo/ID/server、HEAD/run/attempt/event/PR番号の一致を要求。runUrl/artifact URLは固定host・現行repo・対応するrun/IDに厳密一致（別repo、旧名、クエリ/断片、userinfo、異なるhost拒否）。従来の証跡検査、TAP、JSON、PNG/PDF/SVG、欠落/失敗/取消、詳細と軽量ID相異、ハッシュ確認は変更しない。
- 代表異常系でcandidate=false、非ゼロ終了、軽量生成なし、summary非合格を確認。安全な診断としてidentity不一致等の分類を残すが、env全量や秘密をログ出力しない。

### 2.2 配布の実行境界・取得先
- release-flow.ps1のEntry/Create/Verifyすべてで、固定現行名、GITHUB_REPOSITORY_ID/OWNER_ID、GITHUB_SERVER_URL、イベントpayload.repositoryのid/owner.id/full_nameを照合。workflow_dispatchも実payloadを検査。既存のGH_TOKEN・event・ref・SHA・Release IDの制約を保持。現行GitHub APIの repos/{current} を read-onlyで取得し、full_name/id/owner.id が一致することを、承認取得や書込より前に確認。Create直前にも既存の再確認に併せてrepo identity確認。旧3/4添付のローカル読取専用照合はActions環境を要求せず、APIの現行repo identityを照合してから実行。PrepareManualローカル処理は従来通り。
- API/Git/Pages/Uploadを現行正規名に統一。Pagesは https://rma-mylab.github.io/org-transition-maker/ と org-transition-maker.html の2点、認証なし。APIは https://api.github.com/repos/rma-mylab/org-transition-maker/releases/assets/{正のID} と actions/artifacts/{正のID}/zip。uploadは uploads.github.comの固定repo/Release ID/許可済み2添付のみ。入力URLから宛先を決めない。
- 既存の用途別許可リストを現行名に置換し、HTTPS・curl設定無効化・リダイレクト先に認証を転送しない通常curl挙動・最終200・終了0・実ファイルhashを保持。GitHubの資産取得に必要な一時HTTPSリダイレクトは従来通り。旧アカウントURLを転送先として信頼することはしない。追加権限・認証送信先の拡大なし。
- 旧3/4添付照合、現2添付契約、旧Release対象外の既知ID/tag/commit、Prepare停止、手動main/公開後自動/復旧の区分、immutable、raw本文/限定CRLF、前後比較、期限前artifact実取得/期限後元記録の使用、最終terminal判定を維持。release.ymlの権限・トリガーを変更しない。

### 2.3 新規承認・歴史的記録の限定互換

新規PREPARE/PUBLISH/REVOKEDは現行repo・recordedByを要求。JSON本文のnameは本人の証明ではなく、同一の正規repo APIから取得した実comment ID、実author ID 235097729、編集なし、時刻、対象commit/plan blob/Issue/tag/Release ID等の既存条件を維持。過去の承認コメント、マニフェスト、artifact、計画を編集しない。

現行APIで確認済みの旧名承認：
- #155、v2.1.0、Release 474676212、commit 27ff6883b11c71789db69725fc090cfe52f59363、plan blob 8819fc53810dbcabe97236d7beabfa3559f11ff8。実Release immutable=true。
- Prepare comment 7540166231（2026-12-09T04:18:00Z）、Publish comment 7540770550（同04:52:42Z）。いずれも実author ID 235097729・created_at=updated_at。本文repo/recordedByは旧名、Publish内manifest.repoも旧名。公開04:56:23Z。
- 旧名の承認を一般的に有効化しない。VerifyPublishedの読取専用Entry/Verifyで、上記のIssue/tag/commit/plan blob/Release IDと既知comment ID/作成時刻が完全一致する場合にだけ旧名ペアを許す。呼出側で実Release/タグ/公開/immutable確認（Entryも含む）に拘束してからモード選択し、ユーザー入力だけで旧名互換を有効化しない。Create/Prepare/VerifyDraftでは旧名拒否。新規承認に過去記録を流用しない。旧名と新名のrepo/recordedBy混在や別対象への転用、既知ID以外の旧名承認は拒否。
- Get-ReleaseApprovalは初回/再取得すべてで同じ対象条件を使用し、元Prepare/Publish・独立監査・run/attempt/artifact/digestの既存照合を維持。過去対象の取消は現行名の正規REVOKEDで元comment IDに拘束して有効にし、取消後は失敗（既存の欠落・曖昧・順序違反も停止）。旧名互換を使って新しい承認や書込を生成しない。元承認の旧manifest.repoと実取得した元artifact manifest.repoは同じ旧名に厳密一致させ、現行名へ正規化して比較しない。新規/現行候補は現行名のみ。新しい照合証跡は現行repo名で生成し、元承認・元manifestはそのまま保持。
- 過去SHA/タグ/成果物が取得できない場合は従来通り停止・未確認。#162の削除後の旧版再照合は保証しない。既知旧4Releaseの対象外判定は従来通り。旧名の参照は記録上の文字列のみ、旧repoへのアクセスや旧アカウントの所有権を認証根拠にしない。

## 3. 検証計画（非破壊）

| 観点 | 必須確認 |
|---|---|
| CI正常・異常 | 現行名/ID/server、PR/push/manualの正常、旧名・他repo・誤/欠落ID・server・偽URL・別run/attempt/HEAD/event/PR、証跡欠落/不正・失敗・ID重複を拒否。実CLIでreport/prepare/summaryと軽量ファイル/ハッシュを確認。全既存テストを維持 |
| 配布context | 現行env＋payload＋API一致で正常、欠落/別repo/owner・誤host・イベント不整合・main/HEAD不整合・API失敗で停止、書込/取得前の失敗をfixtureで確認 |
| 新旧承認 | 新名正常、旧名新規/混在/別対象/別ID/作成時刻不一致拒否。既知旧v2.1.0読取専用成功、旧名manifest厳格一致、期限前/期限後、取消/編集/偽author/時系列/曖昧/欠落拒否。新名取消の有効性。Prepare/VerifyDraft/Createへの旧互換流入を拒否 |
| URL/資産 | 現行2URLのPages無認証、API用途別Accept、別host/repo/旧名/不正ID/パス/ファイル名拒否、固定2添付upload・redirect・hash・HTTP失敗の既存試験を維持。fixtureのみで実資産の書込ゼロ |
| 現行文書・本体 | 現行リンクと参照先の確認、閉域/CSP・単一HTML・schema/版・保存・ガイド文字数・既存機能回帰。旧原本/計画blob/公開資産に差分なし |
| 最終PR CI | 全工程completed/success、最終HEAD/attempt、詳細と軽量artifact ID・digest、実ZIP・summary/HTML/サンプル/SHA256SUMS.txt照合。#161の失敗と混同しない |
| main反映後 | 同一main CI/Pages、現在のPages2URL実バイトをGit blobと照合、Releases latest・固定2添付・非公開報告導線の読み取り確認。取得不能は明示し代替は管理者判断。既存正式版の旧記録を使う実VerifyPublishedは別実行承認が必要。正式Prepare/公開/削除なし |

テストのため実Release/tag作成・権限拡大なし。Windows実機・LGWAN・物理印刷は機能変更がないため追加のローカル確認を原則要求しない（CI対象外の明示は維持）。旧PDF/DOCX原本は流用判断時に再確認し、旧リンクだけで再生成しない。

## 4. 工程・判定

詳細設計→別セッション独立設計レビュー（A/B/C、P1〜P3、上記の旧記録互換・CI/権限・過剰設計を重点）→管理者実装承認→実装・重点検証・セルフ確認→独立最終監査→管理者最終HEADマージ承認→main CI/Pages・実成果物・導線確認→#164完了判断、#161へ修正mainを取り込んで最終検証再開。#163の工程順を維持。マージ、正式配布準備、公開、旧資産削除、設定変更は別承認。

設計段階の自己点検：単純な旧名全置換では既存v2.1.0の実承認を拒否するため、既知対象の読取限定互換が必要。将来の無制限改名対応、過去証跡の書換え、スキーマ全面更新は不要。旧名残存の全歴史資料・実PDF内リンク、現行HTTP実バイト、実CIでの追加env、失敗summaryの実内容は未確認。最終CI・配布実行・独立レビュー未実施。変更は本設計文書のみ（CI対象外）。
