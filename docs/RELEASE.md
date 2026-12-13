# リリース（配布）の手順

## 現行契約（#140・#141・#143）

今後の正式版はGitHub Releasesで `org-transition-maker.html`（必須）と `manual.pdf`（必要な利用者向け）の2添付を配布する。独自の通常配布ZIPを廃止する。GitHub自動Source code ZIP/TAR、CI artifact ZIP、アプリの部別画像ZIPは別。独立JSON変換HTMLは必要な利用者への管理者個別配布を継続する。過去公開タグ・Release・添付を変更・削除しない。Pagesはmain追従の体験版であり正式配布とは別。v2.1.0で2添付・原本流用・固定名導線・手動公開後照合を実証し、[管理者完了承認（#155）](https://github.com/rmatsuoka-jpn/org-transition-maker/issues/155#issuecomment-7543396396)済み。自動起動は確認したが初回失敗、自動照合成功・通常2操作は#143で次回実証する。

## 版番号の付け方

`メジャー.マイナー.パッチ`（例：`1.0.0`）の形にします。

| 変更の種類 | 上げる番号 | 例 |
|---|---|---|
| 不具合の修正だけ | パッチ | 1.0.0 → 1.0.1 |
| 機能の追加・改善 | マイナー | 1.0.0 → 1.1.0 |
| 保存データの互換性がなくなる、画面が大きく変わる | メジャー | 0.9.0 → 1.0.0 |

- 1.0.0未満は運用開始前の検証版とします。正式版1.0.0は #64 の総合確認、#78 のマニュアル承認、管理者の正式公開承認を経て公開します。
- v1.0.1は管理者承認済みの#96・#97・#90をまとめて公開する例外的なパッチ版です。以後は上記の版番号基準を適用します。
- `SCHEMA_VERSION` はアプリ版とは別に管理します。v1.0.0/v1.0.1はスキーマ6。v2.0.0は#94の管理者承認済みのスキーマ7専用とし、後方互換性廃止に伴うメジャー更新です。
- v2.0.0は[当時のAGENTS.md（固定SHA）](https://github.com/rmatsuoka-jpn/org-transition-maker/blob/53c569fba6deeb25a71e41324c74c817c8016111/AGENTS.md)記載の全10段階の機能PR（#94-Aから#118、追加修正#112を含む）、#122の総合検証・完了承認、利用者文書・リリース関連文書の確定、配布準備、独立最終監査の後、管理者の正式公開承認を経て正式公開済みです（#132、実施履歴）。Pagesはmain追従の体験版を継続し、正式配布版はReleasesで確認します。v1.0.1以前の公開済みタグ・添付を変更しません。
- #94-Cの独立したschema6→7変換HTMLはv1.0.xからv2.0.0への移行時に限り、必要な利用者に管理者が個別に配布します（2026-12-07管理者方針変更、#94・#130）。従来の第4添付方針に優先し、正式Release・通常ZIPへの添付と継続的な同梱は行いません。変換HTMLと既存検証はリポジトリに保持します。

## 1. 準備・マニュアル判断

- 管理者の正式配布準備開始承認を別途得る。対象版の総合確認・既存実機条件・未確認事項を確認。実IME・Office・実切断・LGWAN・印刷などの必要範囲は既存承認と変更リスクに従い、無関係な全項目を繰り返さない。CI成功で実機未確認を代用しない。
- 操作の大幅変更、従来手順が通用しない新機能ではマニュアルを改版。操作影響なし・軽微な場合は直前の承認済みWord/PDF原本をバイトそのまま流用し、版番号合わせだけの表紙・ファイル名変更や再生成・版面監査をしない。小さな補足はREADME/USER_GUIDE/CHANGELOG。重大誤記・安全性・適用性疑義は管理者と協議。原本のパス・実版・適用版・流用/改版理由・承認参照・Git blob/SHA-256を準備PRで独立確認する。
- 改版時のみ必要なWord/PDF生成・版面監査を行う。PrepareManualは従来どおりWindows/Word COMで実行可能。既存原本を変更しない。
```powershell
pwsh -NoProfile -File scripts/release.ps1 -Mode PrepareManual -FromVersion 1.0.1 -Version 1.0.2 -ChangeNotes docs/manual/v102-changes.md
```

既存原本を保持して新しいDOCX・PDFを生成します。版表記は表紙・ヘッダー・フッターのみ更新し、過去の変更記録を一律置換しません。変更点を追記し、保存済みDOCXを別のWordセッションでPDF変換します。確認済み原稿の変更とPDF生成の自動化であり、スクリーンショットやマニュアル本文の正しさを自動判断するものではありません。表紙・変更頁・歴史的な版表記・原本・PDFを確認し、READMEリンク・CHANGELOG・HTML版を整合させ、PRで承認してからマージします。4階層対応等の大きな変更は必要な本文・画像を修正し、手動で同版PDFを準備しても構いません。既存候補は上書きしません。旧版専用スクリプトは記録として維持します。


- 準備PRでHTMLのVersion/APP_VERSION/SCHEMA_VERSION・CHANGELOGの `## vx.y.z` 節・README・USER_GUIDE・マニュアルを整合。正式配布準備PRに限って `docs/release-plan.json` を置く。次回版は別決定であり、今回の開発PRで作らない。
- リリース計画の必須項目：version（アプリ版）、schema（整数）、manualPath（docs/manual/内の承認PDF原本）、manualVersion（実版）、manualSha256（64桁小文字）、flowContract（整数2）、managementIssue（配布管理Issue番号）、manualReason（改版/流用理由）、manualApproval（承認参照）。未知・重複キー、欠落、不正値、パス逸脱は拒否。計画識別子は承認SHA内のGit blob SHA。自己参照SHAは入れない。
- CHANGELOGから抽出されるRelease本文の文書リンクには、ドラフトの仮タグに依存しない既存コミットの絶対URLを使う。対象版の内容と一致することを確認し、公開前にリンク到達性を確認する。README等のリポジトリ内相対リンクはそのままでよい（#167）。
- 準備PRの独立最終確認・管理者マージ承認後、最終mainの完全SHA・同SHAの最新成功main push verify.yml/Pages run/attemptを確認。準備から公開後照合までは通常main、候補、タグ、設定を変更しない。

## 2. Prepare（通常の実行操作①）

- SettingsのRelease immutabilityが有効であることを確認。初回・変更時の記録を活用できるが有効性不明なら停止。管理者の明示的な準備承認を最終SHA/計画に拘束してAIが配布管理Issueに追記（下記）。承認の代理判断はしない。
- Actions「正式配布準備・照合」（release.yml）のRun workflow、main、mode=Prepare、approved_commit=承認済み完全SHAを指定。release_idは空欄。版・スキーマ・PDF・CI/Pages IDは自動取得。旧ZIP入力は不要。
- 入口で誤ref・承認欠落・既存tag・失敗/待ち/欠落run・計画不一致を拒否。draft一覧取得にはpush権限が必要なため、main手動のPrepare/VerifyDraft専用jobだけcontents:writeを付与。入口はdraft APIを呼ばず、専用jobで既存Release/tagを全件確認して作成前に再確認し、同一Release IDの2添付を実再取得・hash照合する。作成途中に失敗したdraftは自動修復・削除・上書き・再作成しない。必要時のみ同じSHAと既存Release IDでVerifyDraftを実行（job権限は書込可能だが処理は読み取り専用。欠落資産を補わない）。
- Actionsの最終conclusion=success、terminalのVERIFIED_DRAFT、実artifact ID/digestとmanifest・実ダウンロード・Pages両URLの照合を確認。途中Summaryや残存artifactだけで合格扱いしない。AIが配布管理Issueに事前候補manifest・run/attempt/artifact ID/digest・有効期限を記録し、独立配布監査で実artifactを再取得。最終HEADと候補の同一性、承認・実際の設定・既存実機条件を評価する。

## 3. 正式公開（通常の実行操作②）

- 独立配布監査A判定後、公開直前のmain・候補Release/asset ID、実ファイルhash、本文・タグ状態・immutable設定を再確認。必要ならVerifyDraft。候補変更は再照合・再承認。確認とクリックの間の競合窓は残り、concurrencyは他の手動/API操作をロックしない。
- 管理者の正式公開承認を別途得てAIが公開前に記録。管理者が対象IDのdraftのみGitHub画面で公開する。自動公開、既存資産編集・削除は禁止。
- release:publishedでVerifyPublishedが自動起動する。実Release/tag/commit・immutable=true、事前承認manifest、2添付・本文・実ダウンロード、Pagesを読み取り照合。旧正式Releaseは既知ID/tag/commit、pre-releaseは実API属性で対象外。NOT_APPLICABLEは照合成功ではない。
- 2添付の取得は用途別の固定宛先・認証を用いる。Release assetは application/octet-stream、承認artifact ZIPは application/vnd.github+json、Pagesは認証なし。HTTPSのみ、最終HTTP 200・終了コード0と実バイト照合を必須とし、安全な用途・ID・段階・status・exitのみを診断に残す。
- 2添付の公開後本文は元の承認bodyHashとのraw一致を基本とする。非draft・非prerelease・immutableのVerifyPublishedに限り、全改行がCRLFでCRLF→LFのみの変換後hashが承認値と一致する場合も許容する。前後raw hash一致を要求し、混在・孤立CR・文字差・前後変化は拒否する。release.jsonは生の本文、manifestは元の承認bodyHashを保持する。前後raw hash・承認hash・比較方式をログに残し、AIは独立照合する。公開前・旧3/4添付の厳格契約は変更しない。
- AIが自動runの存在、最終conclusion=success、VERIFIED_PUBLISHED、実artifactとhashを確認。未起動/失敗/取消/欠落は未確認として完了保留。同じ承認済み完全SHAとRelease IDを指定しmainからVerifyPublishedを手動実行できる（同一の検証契約、公開後はmainの実行SHAが承認SHAと異なってもよい）。本番イベント不発の理由・代替・管理者判断を記録し、自動化成功と混同しない。公開後不一致は原因調査・新しい版等を別判断。既存公開資産は変更しない。
- mainが進んだ場合、正式配布の照合は元の承認SHA、Pagesは現在mainの成功run/attemptと両URL実バイトで別判定する。deployment IDの同一性は保証しない。最新run失敗/待ち・途中進行・不一致は保留。承認時のpush CI/Pages証跡を手動runで代用しない。
- 最新版APIが対象Release ID/tagを返し、latest/downloadの両添付がHTTP 200かつ承認hash一致であることをAIが確認。初回新契約の公開成功まではREADMEのPDF導線をlatest Assetsと旧版明示リンクにし、存在しない固定名へリンクしない。初回照合後に通常文書PRへ統合可能な承認済み更新で固定名PDFリンクを有効化し、切替後にlatestと両実リンクを再確認する。不一致時は切替を止める。
- #141はv2.1.0の初回リンク実確認・管理者承認により完了。#143は次回承認済み正式公開で自動照合成功・実ダウンロード・immutable・同一性・通常操作回数/PC要否/例外を実証するまでopen。通常の実行操作2回（Prepare起動と公開ボタン）は目標、承認自体は省略しない。

## 4. 承認・候補記録の最小契約

単一管理者と明示指示を転記する委任AIを信頼主体とする。GitHub上の同一認証から本人承認とAI転記の会話真正性を独立証明するものではない。権限者自身の意図的改変への耐性は対象外。専用branch/hash chain/多重保存は設けない。管理者の判断とAIの記録は区別する。

配布管理Issueのコメント冒頭に `OTM-RELEASE-APPROVAL`、次行以降にJSONオブジェクト（コードフェンスなし）。共通項目は type、repo（rma-mylab/org-transition-maker）、issue、tag、commit（完全SHA）、planBlob（承認計画Git blob）、approvalText（管理者の明示指示原文）、approvalSource（administrator または ai-transcription）、recordedBy（rma-mylab）、approvalTime（ISO時刻）、scope。実API comment ID/author ID/created_at/updated_atを確認する。準備承認と公開承認は別記録。新規承認・取消は現行名を使用し、repository ID 1480648367 / owner ID 235097729を固定照合する。既知の#155/v2.1.0旧名承認は元記録を変更せず、固定対象の読取専用照合に限る。既公開v2.1.0の再照合は修正済みmainから元SHA・Release IDを指定する手動VerifyPublishedを別承認で実行する。旧タグ上のworkflow、過去run、公開済み資産は変更せず、次回正式版の自動照合実証（#143）と区別する。

| 種類（type） | 必須追加項目 |
|---|---|
| PREPARE_APPROVED | scope=prepare、immutableConfirmed=true（実設定確認済み） |
| PUBLISH_APPROVED | scope=publish、releaseId、prepareCommentId、runId、runAttempt、artifactId、artifactDigest（sha256:接頭辞付き）、artifactExpiresAt、auditCommentId、manifest（公開前実artifactのmanifest.jsonの完全値） |
| REVOKED | targetCommentId（取消対象）、共通の対象・承認原文・主体。訂正は取消後に新承認を追記 |

独立配布監査の記録は同じIssueに `OTM-RELEASE-AUDIT` 改行＋JSON（result=A、commit、releaseId、runId、runAttempt、artifactId、artifactDigest）。独立監査の評価内容は通常のレビュー記録を参照する。公開前の順序は準備承認→成功候補run→独立監査→公開承認→公開。欠落・矛盾・編集・取消・順序不明は停止。事後承認で遡及しない。artifact有効時は実archive/digest/manifestと実添付を再取得照合。期限切れ時は公開前に記録したmanifest・成功run/attempt・監査・承認済みGit blobを確認し、再取得不能を明記。不足時は保留。現Releaseのdigestを期待値にしない。コメントの削除等の完全検出は保証しない。

## 5. 権限と検証

- 既定の読み取り設定を維持。release.ymlはcontents/actions/issues読み取り、信頼済みmainの手動Prepare/VerifyDraft専用jobのみcontents:write（draft API読取に必要な限定例外、管理者承認済み）。CreateステップはPrepareのみ、Verifyは書込ゼロ、入口・公開後はread-only、終端は権限なし。固定SHA Action、persist-credentials=false、PAT/secret/外部サービスなし。追加権限/設定変更は別承認。タグ由来コードは自己検査より先に起動するため単一管理者・信頼済みrefと既存保護を前提とする。旧workflowの起動停止はマージ後運用開始前に確認し、起動可能なら停止して別協議する。
- verify.ymlの既存関数・旧3/4添付検証・ブラウザ・依存監査・集計・成果物を維持。新2添付・実Git blob・承認/候補・最新run・CLI入口・権限/終端等の代表異常系を非破壊fixtureで検証。試験目的で実Release/tagを作成しない。
- リリース失敗時は現資産変更禁止。hashは同一性を確認するものであり、公開元の真正性やアプリの安全性を単独で保証しない。
- 旧3/4添付のVerifyDraft/VerifyPublished・PrepareManualを保持。旧Prepareは停止し、旧v201 workflowは履歴のみ。過去版の照合では当時の入力を使用するが、既存資産は変更しない。
例（v1.0.1の既存ドラフトを読み取り専用で確認）：

```powershell
pwsh -NoProfile -File scripts/release.ps1 -Mode VerifyDraft -Version 1.0.1 -Commit e76b458b7f0dfb85d29935c0b6d38ccb85e707ee -SchemaVersion 6 -VerifyRunId 47458641715 -PagesRunId 47458641710 -ExpectedPdfSha256 d336f9378c136ada0b2d1ae1b9b0cf4efd4e7f4ff0e607918ef80bc47ac7dd65 -ExpectedZipSha256 c686e9b27f3c4b5dc0f81495b04d84b1ceb22899f8fe448797ee59673dc25a2f
```


## 6. 利用者への案内

HTMLをMicrosoft EdgeまたはGoogle Chromeで開く。所属団体の情報管理ルールに従い実務データは許可された環境で扱う。体験版では架空データのみ利用する。
再編集にはJSONが必要です。更新前にJSONを別途保管してください。v2.0.0本体は旧JSONを直接読み込めません。v1.0.0/v1.0.1のJSONが必要な場合は旧版で保存し、管理者から個別に入手した#94-Cの独立変換HTMLで新しいファイルに変換してから新版で再開します。旧原本・旧自動保存は上書きせず、変換不能時は中止します。新版のJSON往復・同梱見本・旧形式拒否を確認します。



独立変換HTMLは管理者が個別配布し、対象コミットの本体schema整合・旧原本保護・Git blob/SHA-256を確認する。既存の変換機能と旧3/4添付非破壊テストを維持する。

## 過去の記録（現行手順ではない）

### v2.1.0 初回2添付・限定復旧（#155、2026-12-09）

- 自動公開後照合は起動したが失敗。#157で限定修正し、元承認SHA・Release IDを維持した手動VerifyPublishedが成功。#158でREADME固定名PDF導線を切替。元失敗run・元承認証跡は保持し、公開資産は変更しなかった。[復旧実証](https://github.com/rmatsuoka-jpn/org-transition-maker/issues/155#issuecomment-7542739089)。
- AI環境ではlatest/downloadの直接HTTP取得がDNS制約で未確認。管理者が更新後READMEから取得した2ファイルのサイズ・実SHA-256を元承認値と照合し、[最終照合](https://github.com/rmatsuoka-jpn/org-transition-maker/issues/155#issuecomment-7543358966)・[完了承認](https://github.com/rmatsuoka-jpn/org-transition-maker/issues/155#issuecomment-7543396396)で代替証跡と残存リスクを個別に許容した。今後の直接HTTP・実バイト確認を一律免除するものではない。自動成功・通常2操作は未達、当初HTTP415発生先・CRLF変換主体は未確定。

以下のv2.0.0/v2.0.1の3添付・通常ZIP・手動3runは当時の契約。既存記録は保持し、新規配布には上記を適用する。#132・#137と当時のPR・Actionsが実施結果の正本。
### v2.0.1限定のマニュアル流用（#137）

2026-12-08の管理者承認により、操作手順・保存形式を変更しないv2.0.1では既存の承認済み `docs/manual/manual-v200.pdf` をバイト単位でそのまま使用する。Word/PDFの改版・新規生成は不要。README、USER_GUIDE、CHANGELOGに共用を明示し、配布物は本体HTML、`manual-v200.pdf`、`org-transition-maker-v2.0.1.zip` の3添付（ZIP内2点）とする。全照合モードで `-ManualPath docs/manual/manual-v200.pdf` を指定し、承認済みPDFのSHA-256・Git blob、ZIP内と個別添付の一致を確認する。表紙はv2.0.0のままであり、v2.0.1専用マニュアルとは表記しない。この例外はv2.0.1に限定し、以後の更新は別途判断する。独立監査・CI・配布照合・正式公開承認は省略しない。


## v2.0.0 配布前後チェックリスト（#122・#128・#130・#132）

2026-12-07に#122の総合検証完了承認と#132の正式配布準備開始承認を記録済み。#129（利用者文書）と#131（リリース関連文書・本体版番号）を独立確認し、管理者承認後に#129、#131の順にマージする。最終mainは版番号変更を含む#131のマージ後のSHAとし、それ以後のコミットで変えない。正式公開は別承認。

### 正式配布準備の開始条件

- [x] #122の実機結果（Windows/Office・実切断・印刷プレビュー/PDF等）、LGWAN結果、未確認事項、指摘の扱いを確認し、独立総合監査と管理者の完了承認を記録。
- [x] 別途、管理者の正式配布準備承認を得る（#132）。

### 準備PR・最終main

- [ ] #129と#131の文書の独立レビュー、実機結果との整合、変更履歴案の公開前注記を解消し、公開前の表現が抽出されたRelease本文全体に残っていないことを確認。CHANGELOGの見出しは `## v2.0.0` とする（スクリプトの抽出条件）。
- [ ] 本体の冒頭Version/APP_VERSIONを2.0.0、SCHEMA_VERSIONを7とし、README・USER_GUIDE・同版Word/PDF・リンク・画面を確定。PDF標準パスは `docs/manual/manual-v200.pdf`。暫定版をそのまま正式添付にしない。
- [ ] 本体と独立変換HTMLのschema7整合・旧原本保護、候補PDF全頁、公開済み旧資産非変更を確認。独立最終確認・管理者承認後に準備PRをマージ。
- [ ] 最終mainの完全SHA、成功したverify.ymlとpages.ymlのmain push run ID、承認済みPDFのSHA-256を記録。文書のみのPRではverifyのpaths条件によりrunが発生しない場合がある。release.ps1はworkflow_dispatchのrunを受け付けないため、正式版番号変更を含む最終準備PRのmain pushで両CIを成功させる。SHAが変わった場合は証跡を再照合し、過去runで代用しない。

### ドラフトRelease（正式配布準備承認後のみ）

- [ ] v2.0.0・schema7・上記SHA/run ID/PDF SHA-256、必要ならManualPathを指定してPrepare。`-IncludeJsonConverter` は指定しない。既存タグ・Releaseとの競合時は中止。PrepareManualは別工程。
- [ ] 本体HTML、manual-v200.pdf、org-transition-maker-v2.0.0.zipの3添付。ZIP内は本体とPDFのみ。Release本文とasset digest・Git blob・再取得内容の照合、ZIP SHA-256を保存。
- [ ] 同じ入力と承認候補ZIP SHA-256でVerifyDraft（`-IncludeJsonConverter` なし）。公開直前にmain/対象SHA・設定・候補を再確認。公開前にReleaseの変更不可設定を確認し、変更不可が利用できない場合は管理者判断。正式公開承認なしに公開しない。
- [ ] VerifyDraft完了後、準備PRマージ前の独立確認とは別に、最終main・成功したpush CI/Pages・ドラフトRelease本文・3添付とZIP内2点・各SHA-256・再取得照合結果を独立最終監査し、結果を記録する。

### 公開・事後確認

- [ ] 管理者の正式公開承認を記録し、対象ドラフトのみ公開。
- [ ] 同じ入力と承認済みZIP SHA-256（必須）でVerifyPublished（`-IncludeJsonConverter` なし）。実タグ・変更不可状態・3添付・ダウンロード内容・ZIP内2点・版・Pages表示を確認。
- [ ] #132と関連Issue/PRへ結果を記録。失敗は成功扱いせず、既存公開資産を上書き・削除しない。修正は管理者判断のもと新しい版を原則とする。
