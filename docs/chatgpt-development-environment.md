# ChatGPT・GitHub Actions 開発環境（#68）

## 検証基準と履歴（#122）

v2.0.0の全10段階の機能PR完了時のmain `b724cc953c89bdb8660a27e3a8ba2264a9202c12` において、`node --test tests/*.test.cjs`（6ファイル）、`tests/release-assets.test.ps1`、CI専用依存の監査、オフラインfile://の実ブラウザ試験を実施する構成。workflowの自動起動対象は本体・独立JSON変換HTML・samples・tests・scripts/release.ps1・verify.yml。文書のみのPRではverifyを自動実行しない。Pagesはmain更新または手動実行で別に公開する。

最新のCI構成・実行条件は verify.yml を正とする。過去の初回4ファイルの試験、スキーマ6互換性は当時の記録。現行本体はスキーマ7専用、旧JSONは安全に拒否し、独立変換HTMLで変換する。旧自動保存を保護する。重要な検証ZIPは14日の期限内に別途保全し、HEAD・run・artifact・SHA-256を記録する。[棚卸し・証跡一覧](plans/issue-122-verification-baseline.md) を参照。マージ後のブランチ自動削除は管理者承認済みの運用方針だが、実設定と既存ブランチの削除は別に確認する。

## 方針
原則としてChatGPTが設計、実装、検証、修正、PR作成、セルフレビューを一貫して担当する。GitHubプラグインを使用し、直接のgit/npm通信が使えなくてもActionsで代替する。Codexへのコード作成・修正の委託は例外とし、技術的制約、Windows固有環境、明確な効率上の利点等に基づきChatGPTが判断する。理由・範囲・完了条件を示し、ChatGPTが成果物をレビューする。Codexによる実画面検証はChatGPTが必要性を提案し、管理者が実施可否を判断する。一律のPR完了条件とはしない。個別承認済みの完了条件は維持する。レビュー・実機再確認はAGENTS.mdの変更リスク分類とTESTING.mdに従い、変更に直接必要な実機項目を管理者と判断する。正式配布前の必要な確認はRELEASE.mdに従う。CI成功は実機の全項目成功ではない。

参照：[offline-qr-transfer 開発環境の実測記録](https://github.com/rma-mylab/offline-qr-transfer/blob/main/docs/chatgpt-development-environment.md)。アプリ本体へのnpm依存・ビルド・分割は導入しない。CIのみPlaywright CoreとOS日本語フォントを使用する。

## Codexによる実画面検証（2026-12-06 管理者承認）

管理者が実施を判断した場合に限り、次の方法を基本とする。通常の開発サーバーとして正式に利用可能な機能と権限を用い、拒否された操作の回避は行わない。

1. Windowsローカルセッションで別の検証用作業ツリーを用意し、指定HEAD・クリーン状態・配信用コピーのハッシュを照合する。既存作業を上書きしない。
2. 一時HTTPサーバーを127.0.0.1のみにバインドする。配信ディレクトリは対象HTMLと架空の検証データだけに限定し、認証情報・実務データ・リポジトリ全体を公開しない。必要な実行権限は正式な承認手順に従う。アプリのコード・CSP・依存関係を変更しない。
3. Codexのサイドバーブラウザを基本とし、正式Chrome拡張機能も利用可能。localhost上で画面を認識し、実操作、視認性、保存・出力を変更範囲に応じて確認する。CLI・Playwrightのみの結果はCodex実画面操作の代替としない。
4. ファイル選択・印刷等で利用者承認が必要ならその旨を通知し、未完了・制御中断を明記する。成功・失敗・未実施を区別し、画面・出力・ログ、HEADとブラウザ環境をPRに記録する。検証後は起動したサーバーを停止する。
5. HTTPでの結果はfile://の保存領域、クリップボード、OS固有の挙動を保証しない。閉域・単独HTMLの配布仕様、既存オフラインCI、正式配布前の必要な実機確認を維持する。
6. スクリーンショットは可能な範囲でブラウザの表示領域を広く取り、図全体の概要に加え、確認対象の箱・文字・線・編集パネルが判読できる倍率（アプリ内表示100〜125%程度を目安に調整）で撮影する。単なる画像の後処理による拡大で代替しない。比較前後は同じ倍率・表示範囲を基本とし、倍率・画面寸法を記録する。狭幅などの検証条件は維持し、必要に応じて詳細画像を追加する。原寸画像を保存する。画面変更を含むPRでは代表画像（全体・変更箇所の詳細、必要な場合のみ前後比較）をPR本文または検証コメントから参照可能にすることを推奨する。正式な添付機能が利用できない場合は管理者への原寸画像共有や取得可能なCI成果物へのリンクで補完し、未共有は記録する。画像添付のためだけにリポジトリへ画像をコミットしない。画面変更のないPRでは一律に求めない。

予備テストの実測報告は [PR #109](https://github.com/rmatsuoka-jpn/org-transition-maker/pull/109) を参照。Windows・Node.js一時サーバー・サイドバーブラウザで起動、クリック、課・係切替、名称変更、Undo、画面取得、JSON/CSV/PNG/SVGダウンロードを確認したとの管理者報告。JSON再読込は承認待ちによる中断、印刷プレビュー・ドラッグ・外部通信監視は未確認。ChatGPTによる当該成果物の独立確認は未実施。

その後の[重点実画面検証の部分報告（2026-12-06）](https://github.com/rmatsuoka-jpn/org-transition-maker/pull/109#issuecomment-7450452286)ではJSON再読込、L5/L6連動、全非表示防止、投影・元リンク操作、保存/CSV比較を確認。77→107%のアプリ内拡大で判読性改善との報告。画面画像はローカル保存のみで独立照合未実施。残項目の合格を意味しない。

## CIの実行条件と省コスト方針
- main向けPR（ドラフトを含む）、main更新、手動実行。開発ブランチのpushイベントは別途起動しない。アプリ・サンプル・テスト・検証workflowの変更時に自動実行。文書だけのPRは対象外。検証必要な最終HEADでCIが未実行なら手動実行等で確認する。pathsでスキップされるworkflowをそのまま必須チェックに設定しない。
- 同一PRの旧runをキャンセルする。mainの各対象コミットと手動実行は独立。15分のタイムアウト。標準ubuntu-latestを使用し、slim/ARM、キャッシュ追加、並列化は必要性・実測効果が出るまで保留。
- 参考：[GitHub Actionsのコスト改善事例](https://handat.hatenablog.com/entry/github-actions-cost-reduction)。公開標準ランナーであっても実行時間、待ち時間、無駄な実行を抑える。機能単位で変更をまとめてからpushし、失敗を隠さない。
- PRはhead SHAを明示checkoutし、HEAD一致を確認。mainはpush SHA。#68開始時のmainは40桁SHA-1（fda8f4c76c119441b9a79523a39c019719f4cb5a）。標準checkoutを維持し、形式不一致が実際に生じたときだけ参照先の手順を検討する。
- 権限はcontents: read、認証情報をcheckoutに残さない。Pages公開とは独立し、公開処理は変更しない。

## 開発・配布経路の保護（#96）

参考：[セキュリティ開発ガイド](https://github.com/rma-mylab/only-CGPT-manual/blob/main/docs/security-guide.md)。この公開リポジトリはmainへの変更をPR経由とし、管理者が最終HEADの検証結果を確認してマージする。Rulesetsはmainのみを対象とし、削除・非fast-forward更新を禁止、PR必須（必要承認数0、バイパスなし）を基本案とする。文書だけのPRではverifyが省略されるため必須ステータスチェックにはしない。設定の実施と確認は管理者が行い、適用結果をPRに記録する。

- workflowの直接の `uses:` は公式Actionリポジトリで確認した完全なコミットSHAに固定する。更新時も公式タグ・コミットを照合し、既存CIまたはPagesの動作を確認する。Action内部の依存まで完全に固定されることを意味しない。
- 検証CIはcontents: read、checkoutの認証情報を残さない。Pages公開はmainのみで、既存の公開権限を維持する。CI専用のnpm依存は既存verify内の `npm audit --prefix tests/browser --audit-level=high` で検査し、high以上や検査失敗を見逃さない。専用の新規workflowは設けない。アプリ本体に依存や通信を追加しない。
- 管理者はSettingsのAdvanced Security（表示名は環境による）でSecret Scanning、Push Protection、Dependency graph・Dependabot alerts、Private vulnerability reportingの利用可否と状態を確認する。アカウントの二要素認証は本人が確認する。利用不可・未実施は記録し、秘密情報や未修正の問題の詳細を公開Issueに書かない。非公開報告経路は有効化・確認できたものだけを案内する。
- Releaseの変更不可設定と配布候補・再取得物のSHA-256照合は [配布手順](RELEASE.md) に従う。今後の新規配布はHTML/PDFの2添付、通常ZIP廃止、承認済みマニュアル流用、Prepare照合統合と公開後自動照合。単一管理者の既存Issueで事前承認・候補証跡を保持し、通常の実行操作はPrepare/公開の2回を目標とする。v2.1.0で2添付・固定名導線・手動公開後照合は実証済み（#155）。自動照合成功・通常2操作は未達で#143に継続。設定変更は管理者承認、有料サービスや権限拡大は無断で導入しない。

## アプリのセキュリティ検証範囲（#97）

[セキュリティ開発ガイド](https://github.com/rma-mylab/only-CGPT-manual/blob/main/docs/security-guide.md)を参考に、単一HTML・閉域・認証なしの構成では、外部入力の妥当性、表示・出力時の安全性、作業データ・履歴の保護、自動保存・消去の成否、外部通信・CSPを重点とする。通常の実装・レビュー・既存CIに組み込み、変更のリスクに応じて検証範囲を見直す。専用CIや一律の全面監査は設けない。v1.0.x当時は正式配布済みスキーマ6の互換性を確認した。v2.0.0では本体の旧形式拒否、スキーマ7の往復、旧自動保存保護、独立変換HTMLを確認する。実務データを試験に使用しない。

入力上限はJSON 32 MiB、テキスト約800万UTF-16文字・約2万行、組織・業務・詳細・リンク・付箋合計10万件、個別文字列16,384 UTF-16文字とする。既存の数百行規模の確認データより十分余裕を持たせた異常入力対策であり、上限付近の描画性能を保証するものではない。正常データの実測に応じて見直す。CSVの表計算向けセル処理は共通化し、#88の可逆な再取り込み形式とは別途設計する。引用符内の改行は従来どおり複数行の入力として扱い、正常な行のみの取り込みには明示確認を設ける。v1.0.0で保持される削除済み組織のコピー元IDは互換性のため許容するが、リンク・付箋の参照は検証する。

## 実行方法
Node.js、npm、Chrome/Chromium、日本語フォントがある場合：
```sh
node --test tests/*.test.cjs
npm ci --prefix tests/browser --ignore-scripts --no-audit --no-fund
BROWSER_BIN="$(command -v google-chrome || command -v chromium)" node tests/browser/smoke.cjs
```
テスト専用のpackage.json・lockfileはtests/browser内に限定。初期lockは参照リポジトリでnpmが生成したPlaywright Core 1.56.1（依存なし）のエントリをそのまま転用し、npm ciで照合。更新時はnpmでlockを再生成し、ハッシュを推測しない。アプリのビルドは不要。

## CI証跡・軽量開発版（#145）

#162以降の新規 `verification-summary.json` はschemaVersion=2（旧正式版fixture整合と両版実変換の必須証跡を追加）とし、metadataのrepositoryId（1480648367）、ownerId（235097729）、serverUrl（https://github.com）、現行repo・イベント・PR番号・HEAD/run/attemptの一致が必須。旧summaryは歴史的資料として保存し、新規candidate判定には使用しない。
- Actionsの最終run completed/success、実HEAD、run ID・attempt、Job Summaryの両artifact IDを照合する。途中Summary・残存ZIP・報告生成成功だけでは合格ではない。欠落・未実施・キャンセルは非合格/未確認。
- 詳細 verification-HEAD-runID-attempt は従来の全証跡と集計JSONを保持。軽量 development-pr-番号-HEAD-runID-attempt（PR以外はevent名）はHTML・架空JSON・集計・SHA256SUMS.txt・案内のみ。PRの最終記録から軽量artifactを取得しZIP展開後、ハッシュを照合してHTMLを開く。正式配布とは別。ログイン・権限・14日保持期限は残る。
- 再実行は別attempt・別ID。古い証跡を上書きせず、期限切れ時は再実行を別証跡として扱う。詳細・元ログ・独立監査は省略しない。件数は関数テストと成功グループを区別する。既存のPASS集計契約を保ち、追加の診断はDETAIL等で区別する（#157の実績）。

## GitHubプラグインでの作業
1. 最新main・AGENTS.md・対象Issueを読む。ブランチを作る。
2. HEADとGit commit APIからtree SHAを取得。変更ファイルをcreate_tree（base_tree_shaとUTF-8 content）にまとめ、create_commit（親HEAD）→update_ref（expected_sha指定、forceなし）。競合・通信断時は再送前にHEADと内容を確認する。
3. PR作成後、CI対象変更なら対象head SHAのrun一覧、job一覧、ログ、artifact一覧を取得。対象外で未起動の場合はその理由を記録する。runのconclusionとcheckoutログのHEADを照合。
4. artifact ZIPを実取得し、展開・CRC、利用可能なAPI digest、内部ハッシュと対象HEADの同一性を必要範囲で確認。画面PNGと出力PNG/SVG、browser-result.jsonを確認し、代表画像はファイル名だけでなく対象fixture・実内容も照合する（#154の撮影順不備）。失敗なら修正・再検証。保存期限は14日。PRにrun URL・HEAD・目視結果・未実施を記録する。未取得や未実施を成功扱いしない。
5. 実在組織データ・認証情報をコード・ログ・artifactに含めない。mainへの直接コミット・自動マージは禁止。

生成バイナリの永続登録は#142で小型合成PNG（79 bytes）のみ実証済み。create_blob(base64)等で登録・再取得hash一致を確認したが、生成コンテナから実用サイズPDF/DOCXを直接転送する経路は未実証。CI生成artifactを優先し、必要な永続登録は従来の手動手段を維持する。詳細・採否は#142を正とする。

## 確認範囲
verify.ymlで指定するNode.js自動テスト（2026-12-09時点で7ファイル、#145のCI集計テストを含む）、配布資産非破壊・CI依存監査、オフラインfile://で初回案内・チュートリアル・内蔵見本、タイトル編集、移管リンク作成、Undo/Redo、JSON実ダウンロードと再読込、都市サンプル、プレビュー、PNG/SVG実出力、狭幅・例外・外部通信・CSP。スクリーンショットは目視で日本語グリフ・重なり・文字切れを確認する。図内部のすべての組合せ・実機Office/印刷までは保証しない。既存の重点確認方針を維持する。

## 初回の実測記録（2026-12-04 JST）
PR [#69](https://github.com/rmatsuoka-jpn/org-transition-maker/pull/69) の初回HEAD `623380c20f7a4c66432a7f603ff8a6b7a63edf82` を [run 47221354879](https://github.com/rmatsuoka-jpn/org-transition-maker/actions/runs/47221354879) で検証した。すべてのジョブ・ステップが成功。GitHubプラグインのtree/commit/ref更新、ドラフトPR作成、run・job・ログ・artifactの取得、ChatGPT環境でのZIP展開と画像確認を実施。Codexへの引継ぎは不要だった。

| 項目 | 実測 |
|---|---|
| checkout | actions/checkout@v6、SHA-1、期待HEAD一致 |
| Node.js / npm | Node.js v24.22.3、npm ci成功（1パッケージ、約1秒） |
| 関数テスト | 4本すべて成功、約2秒 |
| 日本語フォント | Noto Sans CJK JP、インストール・照合成功（約20秒） |
| ブラウザ | Chrome 158.0.8127.88、file://、offline:true |
| ブラウザ検証 | 7項目成功、約20秒、例外・外部通信・CSP違反各0件 |
| 成果物 | [artifact 15782990541](https://github.com/rmatsuoka-jpn/org-transition-maker/actions/runs/47221354879/artifacts/15782990541)、1,748,843 bytes、ZIP整合性正常、11ファイル |
| 目視・内容 | 画面6枚（1440×900と1024×768）と出力PNG（4065×2055）を確認、日本語グリフ・主要表示に明白な欠落なし。SVGはXMLとして解析可能、text要素105、代表業務名を確認。都市サンプルの画面外の範囲・狭幅時の図内部の横スクロールは許容、全図の重なりを網羅検証したわけではない |
| 実行時間 | checkoutから成果物アップロードまで約53秒（待ち行列時間を除く参考値） |

実行時にupload-artifactのNode.js 20非推奨警告とpunycode警告が出た。成功を妨げていないが、将来のActions更新時に対応する。フォント取得が比較的大きいが、現時点ではキャッシュ・並列化を追加する必要はない。PRの最終HEADの検証はPR本文・コメントとrunを参照（この記録は初回実測であり、自己参照のため最終HEADを文書内に固定しない）。

## 新しい開発セッションへの引継ぎ文

新規着手：
> GitHubプラグインを使い、AGENTS.md・対象Issue #XXX・最新main・全体管理Issue（設定時）を確認し、承認済み範囲内で設計・実装・検証を進め、ドラフトPRに記録してください。マージ・正式公開は別承認。

開発の再開：
> GitHubプラグインを使い、PR #XXXの開発を継続。AGENTS.md、対象Issue、PR最新進捗・HEAD・承認、全体管理Issue（設定時）を確認し、承認済み範囲内で次工程を実施してPRに記録してください。マージ・正式公開は別承認。

独立レビュー：
> GitHubプラグインを使い、実装担当とは別の立場でPR #XXXを独立レビュー。AGENTS.md・対象Issue・最新HEAD・承認範囲・実差分・必要な証跡・全体管理Issue（設定時）を確認し、指摘・未確認・判定をPRに記録してください。今回はレビューのみ。修正・マージ・公開は未承認。

中断復帰時はPR本文の最新段階とコメントを確認し、対象HEAD・承認者/範囲・CI実行/未実施・成果物・残事項から再開点を確定する。古いHEADの結果や不明な操作を成功扱いしない。上の短文を基本とし、対象PR・工程・固定HEADなど今回の識別に必要な情報だけ補足する。詳細な検証項目・承認記録はPR/Issueへの参照とし、毎回全文を転載しない。全体管理Issueが設定されている場合は着手・再開時に確認し、重要知見・PR完了・計画変更等の節目に要約と証跡リンクを記録する（今回の開発履歴は #148。終了後は新たな管理Issueが設定された場合のみ現行管理先として扱う）。詳細は個別Issue・PR・Actionsを正本とし、専用帳票を増やさない。
