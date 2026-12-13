# AGENTS.md — 開発を担当するAI・人向けの説明書

このリポジトリで作業を始める前に、必ずこのファイルを読んでください。
Codex、Claude Code など、どのツールから作業する場合も共通のルールです。

## 現行情報の確認と正本

- 正式版は [Releases](https://github.com/rma-mylab/org-transition-maker/releases/latest)、開発対象は作業開始時のmain・対象PRのHEADで確認する。Pagesはmain追従の体験版。版番号・SHA・進捗をこの文書に毎回転記しない。
- AGENTS.md＝継続ルール、Issue＝要望・承認済み仕様・完了条件、PR＝進捗・検証・承認・次作業、Actions＝実行結果・成果物、Releases＝正式配布版、CHANGELOG＝変更履歴。過去の個別承認と証跡は保持する。
- v2.0.0総合検証・正式配布は #122・#132、v2.0.1修正・配布は #134・#137、[証跡一覧](docs/plans/issue-122-verification-baseline.md) に記録済み。今後の正式配布はHTMLと固定配布名 manual.pdf の2添付、操作影響が軽微なら承認済みマニュアル原本流用、通常ZIP廃止、Prepare内照合・公開後自動照合（#140・#141・#143）。現行の配布契約・失敗時停止・事前承認記録は [RELEASE.md](docs/RELEASE.md) に従う。v2.1.0で2添付・固定名導線・手動公開後照合を実証し、管理者完了承認済み（#155）。自動照合成功・通常2操作の実証は#143で継続する。独立JSON変換HTMLは必要な利用者への管理者個別配布（#94・#130）。
- 現行検証CIは verify.yml を正とする。関数テスト・PowerShell配布資産検証・CI依存監査・file://実ブラウザ試験を維持する。
- 証跡は対象HEAD、run ID、artifact ID、必要なSHA-256をPRに記録し、重要な期限付き成果物は期限前に保全する。作業ブランチへの参照は固定SHAを用い、マージ後自動削除を基本とし、未統合履歴・参照を保護する（#139）。main・公開済みタグ・Release・配布資産は削除・上書きしない。

## このプロジェクトについて

組織改正・統廃合に伴う「現行 → 改正後」の業務移行を、1枚の遷移図にまとめるブラウザアプリです。
主な利用者は自治体職員で、LGWANなどインターネットに接続できない端末で使われます。

- アプリ本体：`org-transition-maker.html`（HTML・CSS・JavaScriptを1ファイルに格納）
- 利用者向けの紹介：`README.md`（目的・主要機能・画像・配布への導線に絞る）
- 詳細操作・仕様：`docs/USER_GUIDE.md`、利用者向け操作マニュアル：`docs/manual/`
- デザインの基本ルール：`docs/DESIGN_GUIDE.md`
- 確認用のチェックリスト：`docs/TESTING.md`
- リリースの手順：`docs/RELEASE.md`
- イシューの運用ルール：`docs/ISSUE_RULES.md`

## 最重要ルール：閉域環境で動くこと・外部ライブラリに依存しないこと

このアプリは、LGWANなど**インターネットに接続できない閉域環境**で使われます。次のルールは、どの改修でも例外なく守ってください。

- **外部ライブラリに依存しない。** CDNからの読み込み、npmパッケージ、外部のJavaScript・CSSライブラリを使わない。必要な処理は、HTMLファイルの中に自分で書く。
- **外部に通信しない。** 外部のAPI、アクセス解析、Webフォント（Google Fonts等）、外部URLの画像・アイコンを使わない。`fetch` や `XMLHttpRequest` で外部に接続しない。
- **ネットワークを切断した状態で、すべての機能が動く。** 確認は `docs/TESTING.md` のE1を参照する。改修範囲に応じて重点確認を行い、正式配布前の必要な実機確認は下記とRELEASE.mdに従う。
- HTML冒頭のContent Security Policy（`default-src 'none'`、`connect-src 'none'` など）を緩めない。これは、外部通信をブラウザ側でも禁止するための安全装置である。
- 外部ライブラリを使わないと実現が難しい機能（ZIPの作成など）は、自前で実装するか、機能の範囲を見直す。迷った場合は、実装の前にイシューで相談する。

## 必ず守る前提

1. **単一のHTMLファイルを維持する。** ファイルを分割しない。ビルド工程（npm、バンドラ等）を持ち込まない。
2. **閉域環境で動くこと**（上の「最重要ルール」）。フォントは端末にインストール済みのものを使う。
3. **図は純粋なSVGで描画する。** `buildSvg(mode)` の `mode === 'edit'` のときだけ編集用の表示（ボタン・選択枠・警告枠）を出し、**出力（PNG／SVG／画像コピー／印刷）には含めない。**
4. **現行本体はスキーマ7専用とする。** #94の管理者承認に基づき、旧形式を直接読み込む互換処理・旧構造・skip/legacySkipは廃止する。旧版の実務データが存在しないという前提は当時の開発判断であり、現行利用者のデータの不存在を仮定しない。正式版v1.0.0/v1.0.1のJSONは#94-Cの独立変換HTMLで救済する。旧自動保存のデータ・設定領域を変更せず、旧OFFを無条件にONへ戻さない。新版の厳格検証・入力上限・失敗時保護は維持する。
5. **実在の組織データをコミットしない。** サンプルは `samples/` の架空データだけを使う。
6. **見た目は `docs/DESIGN_GUIDE.md` に従う。** 色・文字の大きさ・余白を、その場の判断で増やさない。
7. 画面の文言・コメント・ドキュメントは日本語で書く。
8. 利用者の好み（操作画面の文字サイズ、編集パネル幅・開閉）はブラウザ内、検索・選択・ズーム・スクロール・16:9等は一時状態とし、保存JSON・履歴と分離する。検索の一時表示・強調や編集用UIは出力に混入させない。

## コードの地図（`org-transition-maker.html` の `<script>` 内）

| 区分 | 主な関数・定数 | 内容 |
|---|---|---|
| 図の寸法 | `DIAGRAM_SIZES`、`diagramWidths()`、`diagramMetrics()`、`applyDiagramDimensions()` | 保存設定から描画ごとに寸法を計算し、LYの標準値を変更しない。自動幅は全業務・詳細を対象とする。操作画面の文字サイズとは分離し、印刷用列幅に変更比率を反映する（#15） |
| 定数 | `APP_VERSION`、`SCHEMA_VERSION`、`COL`（色）、`LY`（寸法）、`ADD_H`、`FONT` | 版番号、データ形式の版、デザインの値（ADD_Hは追加ボタンの重ね表示用で計測に含めない） |
| データモデル | `schema7Blank()`、`schema7Node()`、`sampleState()`、`buildIndex()`、`schema7Scope()` | L1〜L4の組織は同じ `children` に下位組織とL5業務を持つ。L6詳細は業務の `details`。索引はID・側・レイヤー・実在親・経路を導出する。 |
| リンクの判定 | `linkScope()`（部内／他部）、`linkColor()`、`displayLinks()`、`deriveDecor()` | ハイライトは保存せず、リンクから毎回計算する。詳細非表示時は `displayLinks()` が描画用に親へ集約する（保存リンクは変更しない） |
| チェック | `schema7Analyze()`、`runChecks()`、`schema7SummaryRows()`、`schema7SummaryCounts()` | 品質チェック・遷移区分・サマリー・変更件数に共通の端点対応を使う。 |
| 部の背景 | `deptBackgroundRuns()`、`drawDeptBackgrounds()` | 実際の対応行から左右独立の連続区間を描画。空欄を塗らず、中央の矢印領域に延ばさない。行揃え・高さは変更しない（#42） |
| 付箋 | `addNote()`、`updateNote()`、`deleteNote()`、`pruneNotes()`、`layoutNotes()`、`panelNotes()`、`revealNote()` | 対象IDに紐付くメモ、履歴確定前の孤立除去、SVGの外周配置、一覧・出力設定、`noteLeaderAttrs()` による専用色の丸点（#39） |
| 状態・履歴 | `ui`、`setState()`、`commit()`、`undo()`、`redo()`、`persist()`、`schema7Validate()`、`parseSavedJson()` | 確定前に保存形式を検証し、履歴・自動保存・再描画をまとめて行う。自動保存キーは旧版と分離する。 |
| 組織対応・行揃え | `makeBands()`、`bandRows()`、`nearbyOrgUnit()` | 直接の組織対応を優先。対応のない改正後の下位組織に既存親の対応がある場合は、別親からの移管リンクだけで行を移さず、所属内挿入を使う（#41・#48）。部自体の対応がない部では移管による帯対応を部単位で評価し、直接対応と全業務移管による分割・統合を先に確定し、部自体の対応がない部で `optionalByDept` に分類された弱い一部移管の帯候補は、左右それぞれの部・実在祖先の連続区間数を悪化させない場合だけ採用する（#55・#111）。空欄行は分断と数えない。移管リンクの保存・描画は変えない |
| 描画 | `buildSvg()`、`layoutSide()`（内部に `place()`、`drawOrgBox()`、`drawTaskBox()`）、`renderDiagram()` | 矢印の合流・分岐は `buildSvgLayout()` の「遷移矢印」のブロック。折れ線は `allocateElbowLanes()`、`elbowRoutes()`、`elbowVisiblePaths()` で縦・横経路と非接続交点の切れ目を計算。描画と連続した当たり判定経路を区別する。跨ページ参照は `printReferences()` と `makePrintPagesAtGap()` で業務／係箱内の専用行を予約する（#47・#35）。edit／preview／exportを区別 | 
| 図の一時操作 | `buildConnectionIndex()`、`connectionFocus()`、`bindDiagramInteraction()`、`updateDiagramInteraction()`、`nearestArrowLinks()`、`addButtonVisible()` | 表示リンクの索引とイベント委譲による強調・追加ボタン。最近接の表示線で強調しクリックの当たり判定と分離。再描画時に初期化し保存や出力に含めない |
| 操作ガイド | `panelHome()`、`guideSec()`、`guideTopic()`、`guideMore()`、`normalizeGuideOpen()` | 8分類・手順・キー・注意。ガイドの開閉はブラウザ設定のみ、図・保存・履歴とは独立（#38） |
| パネル | `renderPanel()`、`panelHome()`、`panelNode()`、`panelTask()`、`panelLink()`、`panelMulti()`、`taskEditor()` | 右側の編集パネル |
| 編集操作 | `reorderItems()`、`moveIn()`、`addChild()`、`addSibling()`、`deleteNode()`、`removeTasks()`、`copyToRevised()` | |
| 部の折りたたみ | `ui.foldedDepts`、`foldDeptBands()`、`deptFoldCounts()`、`toggleDeptFold()` | 編集専用の一時状態。既存の対応行を保持し、部の最初の行を要約に置き換える。プレビュー・出力・保存・履歴に含めない |
| 自動整列 | `countOrderCrossings()`、`planOrderOptimization()`、`applyOrderOptimization()`、`setListOrder()` | 表示リンクの端点逆転数で候補を採点し、改正後の業務・係の同一リスト内順序だけを一括変更。計画時は状態・履歴を変更しない |
| ドラッグ・画面移動 | `dragSource()`、`dropPlan()`、`applyDrop()`、`objectDropAt()`、`panDrag`、`objectDrag`、`resetPan()` | 同じ親の並べ替え、既存移管への委譲、画面座標のヒット判定。ドラッグ・パンは一時状態 |
| 移す・つなぐ | `startLink()`、`startAddFrom()`、`performLink()`、`performMulti()`、`cleanupLeftovers()`、`selectTask()` | 複数選択（Ctrl／Shift）と統合を含む |
| 右クリック | `openCtx()`、`ctxForTask()`、`ctxForNode()`、`ctxForLink()`、`ctxForMulti()` | |
| 取り込み | `schema7ParseImport()`、`schema7PlanImport()`、`schema7PlanAutoMatch()`、`importTree()`、`AI_PROMPT` | 見出し必須の7列CSV/TSV。状態矛盾で全体を中止。予測と確定で同じ計画を使い、追加時の自動対応は今回作った要素が対象。 |
| 出力 | `toPngBlob()`、`exportPng()`、`copyPng()`、`exportSvg()`、`exportCsv()`、`doPrint()`、`saveJson()` | |

初回案内・新規作成・チュートリアル（#56）は `openProjectDialog()`、`createNewProject()`、`startTutorial()`、`refreshTutorialHighlights()` を参照する。既読はブラウザ設定、進行・強調は画面の一時状態。#62の再実行は `restartTutorial()`、目印・スクロールは `drawTutorialMarkers()`・`revealTutorialTarget()` を参照する。保存データ・履歴・SVG生成に混入させない。ツールバー（#57）の表示設定と編集パネル・付箋一覧の役割は区別する。

## 開発・検証環境（#68）

- 原則ChatGPTが設計・実装・検証・修正・PR作成・セルフレビューまで一貫して担当する。GitHub操作はプラグイン、自動実ブラウザ検証はGitHub Actionsを優先する。
- Codexへのコード作成・修正の委託は例外とし、ChatGPTが技術的制約、Windows固有環境、明確な効率上の利点等を理由に必要性を判断する。理由・範囲・完了条件を明示し、成果物のレビュー・品質確認はChatGPTが担当する。
- Codexによる実画面検証はChatGPTが必要性を評価して提案し、**管理者が実施可否を判断する**。一律のPR完了条件とはしない。ただし個別に承認した完了条件・必要な検証は省略しない。実施時はWindowsローカルHTTPサーバーとサイドバーブラウザ等の正式機能を基本とし、手順・制約は開発環境を参照する。レビュー・実機確認の範囲は下記のリスク分類に従う。マージ・正式公開承認は維持する。
- 開発専用のテスト依存・CIフォントは許容するが、アプリ本体・配布物へのnpm依存、ビルド、外部通信、CSP緩和は禁止のまま。詳細は [開発環境](docs/chatgpt-development-environment.md) を参照する。
- PR更新時のCIはドラフトでも対象パス変更時に実行し、古い同一PRのrunはキャンセルする。文書のみで対象外の場合はrun未発生を記録し、成功扱いしない。正式配布の最終main push CI/Pagesは必須（RELEASE.md）。変更に関連するテストに限定し、最終HEADの結果と成果物を確認してPRに記録する。

- 現行スキーマ7は#94承認済みの互換性廃止方針に従う。外部入力・出力・ブラウザ保存を変更する際は、[セキュリティ開発ガイド](https://github.com/rma-mylab/only-CGPT-manual/blob/main/docs/security-guide.md) と [開発環境](docs/chatgpt-development-environment.md) の検証範囲に従い、異常入力・状態保護・表示／出力・保存成否を重点確認する。未確認事項・未修正の問題の詳細は公開PRに載せない。

## 変更リスク別の開発・検証（#144）

本節は改定PRの管理者承認・mainへのマージ後に適用する。今後も開発・監査・検証・管理者承認ルールの改定は、改定前のルールで設計・レビュー・承認を行い、改定後のルールは管理者承認・mainへのマージ後に適用する。個別承認済みの仕様・検証条件は無断で変更しない。

| レベル | 判定基準 | 必要な確認 |
|---|---|---|
| 1：軽微 | 文言、説明、安全な余白など。機能・保存・警告・出力・権限に影響しないことを確認できる | セルフレビュー1回、関連テスト、管理者マージ承認。別セッション独立レビュー・ローカル実機検証は原則不要 |
| 2：通常 | 一般的なUI・描画・機能改善、不具合修正で重要な契約を変更しない | セルフレビュー1回、回帰テスト、重点独立レビュー、管理者マージ承認。独立設計レビュー・実機検証は必要時 |
| 3：重要 | 保存形式・データ保護・組織/業務対応・移管ロジック・セキュリティ・配布権限/経路・CI合否判定・開発/監査/検証/管理者承認ルールの変更・大規模変更等 | 独立設計レビュー（実装前）、重点セルフ確認、独立最終監査、必要な実機検証、管理者マージ承認 |

- 優先度（P1〜P3）と変更リスクは別。変更行数で判断しない。着手時に理由と検証範囲をPRに記録し、複数Issueは最も高いリスクを採用する。判断不能、重要な副作用、仕様逸脱が見つかった場合は上位へ格上げし、必要な設計レビュー・検証を追加する。独立レビューは実装担当とは異なるセッション等で、実差分・証跡から判断する。
- 管理者の開始承認（仕様・範囲・検証方針）と最終HEADのマージ承認を基本とする。その間の実装・修正・テスト・レビューは承認済み範囲で進める。仕様変更、重要な新規リスク、費用・権限追加、重要な未確認事項は途中協議し、承認まで該当作業を止める。正式配布準備・正式公開は別承認、RELEASE.mdの手順を維持する。
- 既存の低コスト自動テストを一律削減しない。未実施・対象外・失敗・証跡欠落を成功と扱わない。対象HEADが変われば影響範囲を再評価し、必要な検証・承認を更新する。
- ローカル実機検証はCIで代替不能かつ変更に直接必要なものを提案し、管理者が実施可否を判断する。実機とCIの差・前回証跡の対象版/環境・再利用根拠・未確認事項を記録する。具体的な判断例は [TESTING.md](docs/TESTING.md)。

## 作業の進め方

1. **原則として1つのイシューにつき、1つのブランチ・1つのプルリクエスト**で対応する。
   - 改修箇所が共通し、一体的に実装・テストする方が合理的な場合は、管理者の承認を得て複数の関連イシューを1つのブランチ・PRにまとめてよい。
   - イシュー自体は分けたままとし、完了条件を個別に確認する。無関係な改修を同じPRに混ぜない。
   - ブランチ名：`feat/番号-短い説明`（不具合は `fix/`、文書は `docs/`）
   - 複数イシューの場合は番号をハイフンで並べる（例：`feat/6-8-interaction`）。
   - 例：`feat/20-row-alignment`
2. 作業の前に、対象イシューすべての本文・最新コメント・承認済み仕様・完了条件、関連PR、最新mainを確認し、開始承認の範囲とリスクを特定する。
3. 改修対象と直接影響する項目を [TESTING.md](docs/TESTING.md) に従い重点確認する。架空データを使用し、全組合せ・無関係な実機確認を繰り返さない。既存の自動テストと必要な回帰確認は維持する。
4. 操作が変わる場合は、アプリ内の操作ガイド（`panelHome()` の `guideSec`）と `docs/USER_GUIDE.md` を更新し、操作マニュアルへの影響を確認する。READMEは主要機能・利用開始方法・掲載画像など紹介内容に影響する場合だけ更新する。細かな操作仕様・例外をREADMEへ追記しない。
5. PR本文はテンプレートを使い、対象Issue、目的・承認根拠、変更範囲/対象外、リスク、段階、最終HEAD・CI・成果物・未確認事項、次作業を簡潔に管理する。節目・中断時は最新情報を更新し、詳細はコメント・run・固定SHAにリンクする。各Issueの完了条件を個別確認し、完了するものだけ `Closes #番号`、後工程が残るものは `Refs #番号` とする。独立レビュー・管理者承認は対象HEADと範囲を明示し、古い承認を無断流用しない。
6. **`main` に直接コミットしない。マージはリポジトリの管理者（R.Matsu）が判断する。**

## 開発履歴・引き継ぎ

過去の開発順序・個別承認・旧ルールは [改定前AGENTS.md](https://github.com/rmatsuoka-jpn/org-transition-maker/blob/53c569fba6deeb25a71e41324c74c817c8016111/AGENTS.md)、各Issue・PR、#122・#132・#137、CHANGELOGに保持する。旧版の互換性・テスト件数・配布条件は当時の記録であり、現行ルールとして適用しない。個別開発計画は対象IssueとPRで管理する。全体管理Issueが設定されている場合は（今回の開発履歴は #148。終了後は新たな管理Issueが設定された場合のみ現行管理先として扱う）、着手・再開時に最新状態を参照し、重要知見・PR完了・計画変更等の節目に要約と証跡リンクを記録する。詳細仕様・検証・承認の正本は個別Issue・PRとし、全体管理Issueは個別PRで自動クローズしない。

新規セッションは [開発環境の引き継ぎ文](docs/chatgpt-development-environment.md#新しい開発セッションへの引継ぎ文) を使う。PRを再開するときはmain・PR HEAD・開始承認・未確認・次作業を取り直し、最新記録と矛盾する旧記録を現行状態としない。
